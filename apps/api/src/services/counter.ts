/**
 * 櫃台：選信封／郵票／郵戳、確認地址、信封上的字、裝信、封口、貼郵票、蓋郵戳、投郵筒。
 */
import {
  envLocked,
  missing,
  MISSING_LABEL,
  splitChars,
  ENVS,
  PENS,
  STAMPS,
  POSTMARKS,
  type EnvelopeKind,
  type Pos,
  type Stroke,
  type MailboxColor,
} from '@manxin/engine';
import type { CounterDTO, EnvAddress, EnvBox, EnvelopeText, TripDTO } from '@manxin/shared';
import { and, asc, eq } from 'drizzle-orm';
import { ms, type Ctx } from '../context.ts';
import type { Db } from '../db/client.ts';
import { counters, envelopeOps, letters, trips } from '../db/schema.ts';
import { EMAIL_RE } from '../lib/crypto.ts';
import { fail } from '../lib/errors.ts';
import {
  activeTrip,
  currentSheet,
  EMPTY_ENV,
  getLetter,
  letterHas,
  ownAttachment,
  refSheets,
  stashRefs,
  tripDTO,
} from './letters.ts';

type CounterRow = typeof counters.$inferSelect;
type LetterRow = typeof letters.$inferSelect;

/* ---------- 到櫃台 ---------- */

/**
 * 把信拿到櫃台（D-076：不用選地點、不用等路程，按了就到）。
 * 已經在櫃台就回目前的狀態，不算錯（重複點、舊資料裡還在「路上」的也直接算到了）。
 */
export async function startTrip(
  ctx: Ctx,
  userId: string,
  letterId: string,
  body: { box?: MailboxColor } = {},
): Promise<{ trip: TripDTO; counter: CounterDTO }> {
  return ctx.db.transaction(async (tx) => {
    const L = await getLetter(tx, userId, letterId, true);
    if (L.status !== 'drafting') fail(409, 'LETTER_LOCKED', '這封信不在書桌上');
    const now = ctx.clock.now();
    let t = await activeTrip(tx, L.id);
    if (t && !t.enteredAt) {
      await tx.update(trips).set({ enteredAt: new Date(now) }).where(eq(trips.id, t.id));
      t = { ...t, enteredAt: new Date(now) };
    }
    if (!t) {
      // 桌邊的舊信紙（謄寫留下的）跟著收進抽屜，不用先處理
      await stashRefs(tx, L.id, new Date(now));
      if (!(await letterHas(tx, L.id))) fail(409, 'LETTER_EMPTY', '書桌上還沒有信');
      // place、mode 是以前「選地點、選交通方式」留下的欄位，現在固定填一個值
      [t] = await tx
        .insert(trips)
        .values({ userId, letterId: L.id, place: 'po', mode: 'walk', box: body.box ?? 'green', startAt: new Date(now), arriveAt: new Date(now), enteredAt: new Date(now) })
        .returning();
    }
    const c = await ensureCounter(tx, L, now);
    return { trip: tripDTO(t!), counter: await counterDTO(tx, c) };
  });
}

export async function getTrip(ctx: Ctx, userId: string, letterId: string): Promise<TripDTO | null> {
  const L = await getLetter(ctx.db, userId, letterId);
  const t = await activeTrip(ctx.db, L.id);
  return t ? tripDTO(t) : null;
}

/** 換郵筒：綠色普通、紅色限時（投進去之前都可以換） */
export async function setBox(ctx: Ctx, userId: string, letterId: string, box: MailboxColor): Promise<TripDTO> {
  return ctx.db.transaction(async (tx) => {
    const L = await getLetter(tx, userId, letterId, true);
    const t = (await activeTrip(tx, L.id)) ?? fail(409, 'NOT_AT_POST_OFFICE', '人不在櫃台');
    await tx.update(trips).set({ box }).where(eq(trips.id, t.id));
    return tripDTO({ ...t, box });
  });
}

/** 先帶著信回書桌：櫃台做過的事都留著 */
export async function goHome(ctx: Ctx, userId: string, letterId: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    const L = await getLetter(tx, userId, letterId, true);
    const t = (await activeTrip(tx, L.id)) ?? fail(409, 'NO_TRIP', '信不在櫃台');
    await tx.update(trips).set({ endedAt: ctx.clock.date(), endReason: 'home' }).where(eq(trips.id, t.id));
  });
}

/* ---------- 櫃台 ---------- */

async function ensureCounter(db: Db, L: LetterRow, now: number): Promise<CounterRow> {
  const rows = await db.select().from(counters).where(eq(counters.letterId, L.id));
  if (rows[0]) return rows[0];
  const sh = await currentSheet(db, L.id);
  const pc = sh.kind === 'postcard';
  const [c] = await db
    .insert(counters)
    .values({
      letterId: L.id,
      env: pc ? 'card' : 'post',
      stamp: 'plum',
      pm: 'date',
      folds: [],
      pack: null,
      rot: false,
      inserted: pc,
      sealed: pc,
      addrOk: false,
      emode: sh.mode,
      cardSide: null,
      updatedAt: new Date(now),
    })
    .returning();
  return c!;
}

export async function resetAddrOk(db: Db, letterId: string, now: Date): Promise<void> {
  await db.update(counters).set({ addrOk: false, updatedAt: now }).where(eq(counters.letterId, letterId));
}

async function envelopeText(db: Db, letterId: string): Promise<{ from: EnvelopeText; to: EnvelopeText }> {
  const ops = await db.select().from(envelopeOps).where(eq(envelopeOps.letterId, letterId)).orderBy(asc(envelopeOps.seq));
  const out: { from: EnvelopeText; to: EnvelopeText } = { from: { c: [], s: [] }, to: { c: [], s: [] } };
  for (const o of ops) {
    const z = out[o.zone as 'from' | 'to'];
    const op = o.op as { kind: 'chars'; text: string } | { kind: 'stroke'; stroke: Stroke } | { kind: 'box'; box: EnvBox };
    if (op.kind === 'chars') z.c.push(...splitChars(op.text));
    else if (op.kind === 'box') (z as EnvelopeText).b = op.box; // 位置只看最後一次
    else z.s.push(op.stroke);
  }
  return out;
}

const written = (e: { from: EnvelopeText; to: EnvelopeText }) =>
  e.from.c.length + e.from.s.length + e.to.c.length + e.to.s.length > 0;

export async function counterDTO(db: Db, c: CounterRow): Promise<CounterDTO> {
  const etxt = await envelopeText(db, c.letterId);
  const like = {
    env: c.env as EnvelopeKind,
    inserted: c.inserted,
    sealed: c.sealed,
    addrOk: c.addrOk,
    stampPos: (c.stampPos as Pos | null) ?? null,
    envelopeWritten: written(etxt),
  };
  return {
    letterId: c.letterId,
    env: like.env,
    envLocked: envLocked(like),
    stamp: c.stamp as CounterDTO['stamp'],
    stampAttachmentId: c.stampAttachmentId,
    pm: c.pm as CounterDTO['pm'],
    pmAttachmentId: c.pmAttachmentId,
    skinAttachmentId: c.skinAttachmentId,
    stampPos: like.stampPos,
    pmPos: (c.pmPos as Pos | null) ?? null,
    pmAt: ms(c.pmAt),
    inserted: c.inserted,
    sealed: c.sealed,
    addrOk: c.addrOk,
    etxt,
    emode: c.emode as CounterDTO['emode'],
    cardSide: like.env === 'card' ? ((c.cardSide as CounterDTO['cardSide']) ?? null) : null,
    missing: missing(like),
  };
}

/** 櫃台操作的共同前提：人在郵局裡、信還沒寄出 */
async function atCounter(ctx: Ctx, db: Db, userId: string, letterId: string): Promise<{ L: LetterRow; c: CounterRow }> {
  const L = await getLetter(db, userId, letterId, true);
  if (L.status !== 'drafting') fail(409, 'LETTER_LOCKED', L.status === 'sent' ? '信已經寄出' : '這封信不在書桌上');
  const t = await activeTrip(db, L.id);
  if (!t) fail(409, 'NOT_AT_POST_OFFICE', '人不在櫃台');
  const rows = await db.select().from(counters).where(eq(counters.letterId, L.id)).for('update');
  return { L, c: rows[0] ?? (await ensureCounter(db, L, ctx.clock.now())) };
}

export async function getCounter(ctx: Ctx, userId: string, letterId: string): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    return counterDTO(tx, c);
  });
}

async function save(ctx: Ctx, db: Db, c: CounterRow, patch: Partial<CounterRow>): Promise<CounterDTO> {
  const next = { ...c, ...patch, updatedAt: ctx.clock.date() };
  await db.update(counters).set({ ...patch, updatedAt: next.updatedAt }).where(eq(counters.letterId, c.letterId));
  return counterDTO(db, next);
}

export interface CounterPatch {
  env?: EnvelopeKind;
  skinAttachmentId?: string;
  stamp?: string;
  stampAttachmentId?: string | null;
  pm?: string;
  pmAttachmentId?: string | null;
  emode?: 'type' | 'hand';
  cardSide?: 'front' | 'back';
}

/** 選信封、郵票、郵戳、信封書寫模式 */
export async function patchCounter(ctx: Ctx, userId: string, letterId: string, body: CounterPatch): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    const cur = await counterDTO(tx, c);
    const patch: Partial<CounterRow> = {};
    if (body.env !== undefined || body.skinAttachmentId !== undefined) {
      if (cur.envLocked) fail(409, 'ENVELOPE_LOCKED', '信放進去、貼了郵票或寫了字之後，就不能換信封');
      const env = body.env ?? (body.skinAttachmentId ? 'custom' : cur.env);
      if (!(env in ENVS)) fail(400, 'BAD_REQUEST', '沒有這種信封');
      if ((env === 'card') !== (cur.env === 'card')) fail(422, 'INVALID_OP', '明信片不用信封；信紙一定要信封');
      if (body.skinAttachmentId) {
        const a = await ownAttachment(tx, userId, body.skinAttachmentId);
        if (a.purpose !== 'skin') fail(422, 'INVALID_OP', '這個檔案不是信封圖');
        patch.skinAttachmentId = a.id;
      }
      if (env === 'custom' && !(patch.skinAttachmentId ?? c.skinAttachmentId)) {
        fail(422, 'INVALID_OP', '自己上傳的信封要先上傳信封圖');
      }
      patch.env = env;
    }
    if (body.stamp !== undefined || body.stampAttachmentId !== undefined) {
      if (cur.stampPos) fail(409, 'STAMP_LOCKED', '郵票已經貼上去了');
      if (body.stamp !== undefined) {
        if (!(body.stamp in STAMPS)) fail(400, 'BAD_REQUEST', '沒有這種郵票');
        patch.stamp = body.stamp;
        patch.stampAttachmentId = null;
      }
      if (body.stampAttachmentId) {
        const a = await ownAttachment(tx, userId, body.stampAttachmentId);
        if (a.purpose !== 'stamp') fail(422, 'INVALID_OP', '這個檔案不是郵票');
        patch.stampAttachmentId = a.id;
      } else if (body.stampAttachmentId === null) patch.stampAttachmentId = null;
    }
    if (body.pm !== undefined || body.pmAttachmentId !== undefined) {
      if (cur.pmPos) fail(409, 'POSTMARK_LOCKED', '郵戳已經蓋下去了');
      if (body.pm !== undefined) {
        if (!(body.pm in POSTMARKS)) fail(400, 'BAD_REQUEST', '沒有這種郵戳');
        patch.pm = body.pm;
        patch.pmAttachmentId = null;
      }
      if (body.pmAttachmentId) {
        const a = await ownAttachment(tx, userId, body.pmAttachmentId);
        if (a.purpose !== 'postmark') fail(422, 'INVALID_OP', '這個檔案不是郵戳');
        patch.pmAttachmentId = a.id;
      } else if (body.pmAttachmentId === null) patch.pmAttachmentId = null;
    }
    if (body.emode !== undefined) patch.emode = body.emode;
    if (body.cardSide !== undefined) {
      if (cur.env !== 'card') fail(422, 'INVALID_OP', '只有明信片可以選地址寫在哪一面');
      patch.cardSide = body.cardSide;
    }
    return save(ctx, tx, c, patch);
  });
}

/** 確認地址：寄件人與收件人的信箱都要有效 */
export async function confirmAddress(ctx: Ctx, userId: string, letterId: string): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { L, c } = await atCounter(ctx, tx, userId, letterId);
    const env = { ...EMPTY_ENV, ...(L.env as Partial<EnvAddress>) };
    const bad = [!EMAIL_RE.test(env.fromEmail) && 'fromEmail', !EMAIL_RE.test(env.toEmail) && 'toEmail'].filter(Boolean);
    if (bad.length) fail(422, 'INVALID_EMAIL', '寄件人和收件人的信箱都要填，格式像 name@example.com', { fields: bad });
    return save(ctx, tx, c, { addrOk: true });
  });
}

/**
 * 信封上的字：只追加（資料庫不能改、不能刪）。
 * 除了字與筆畫，還能追加「位置」：打字的那一塊被移動、調寬之後，寄出前寫一筆，只認最後一筆。
 * 信封階段沒有落子無悔：位置可以一直改，寫字也是寄出前才一次寫進來（改字在畫面上改，不靠後端）。
 */
export async function appendEnvelope(
  ctx: Ctx,
  userId: string,
  letterId: string,
  body: { zone: 'from' | 'to'; text?: string; stroke?: Stroke; box?: EnvBox; opId?: string },
): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    // 同一個 opId 已經寫過（連點、回應遺失後重送）：不再寫一次，回目前的樣子（review 低）
    const opId = body.opId?.toLowerCase();
    if (opId) {
      const done = await tx
        .select({ seq: envelopeOps.seq })
        .from(envelopeOps)
        .where(and(eq(envelopeOps.letterId, c.letterId), eq(envelopeOps.opId, opId)));
      if (done.length) return counterDTO(tx, c);
    }
    let op;
    const given = [body.text, body.stroke, body.box].filter((v) => v !== undefined).length;
    if (given !== 1) fail(400, 'BAD_REQUEST', 'text、stroke、box 要剛好給一個');
    if (body.box !== undefined) {
      const { x, y, w } = body.box;
      // 位置在信封裡面：左上角落在信封內，寬度至少 8%、右邊不超出信封
      if (![x, y, w].every(Number.isFinite) || x < 0 || y < 0 || y > 98 || w < 8 || x + w > 100.01) fail(422, 'INVALID_OP', '位置不在信封裡');
      op = { kind: 'box', box: { x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100, w: Math.round(w * 100) / 100 } };
    } else if (body.text !== undefined && body.stroke === undefined) {
      const n = splitChars(body.text).length;
      if (n === 0 || n > 200) fail(422, 'INVALID_OP', '信封上一次寫 1～200 個字');
      op = { kind: 'chars', text: body.text };
    } else if (body.stroke !== undefined && body.text === undefined) {
      const s = body.stroke;
      const okPts =
        Array.isArray(s.pts) && s.pts.length >= 1 && s.pts.length <= 5000 && s.pts.every((p) => p.length === 3 && p.every(Number.isFinite));
      if (!PENS.includes(s.pen) || !/^#[0-9A-Fa-f]{6}$/.test(s.color) || !okPts) fail(422, 'INVALID_OP', '筆畫資料不正確');
      op = { kind: 'stroke', stroke: { pen: s.pen, color: s.color, pts: s.pts.map((p) => p.map((v) => Math.round(v * 1e4) / 1e4)) } };
    } else fail(400, 'BAD_REQUEST', 'text、stroke、box 要剛好給一個');
    const cnt = await tx.select({ seq: envelopeOps.seq }).from(envelopeOps).where(eq(envelopeOps.letterId, c.letterId));
    await tx.insert(envelopeOps).values({ letterId: c.letterId, seq: cnt.length, zone: body.zone, op, opId: opId ?? null, createdAt: ctx.clock.date() });
    return counterDTO(tx, c);
  });
}

/** 放進信封：系統摺好放進去（D-076：不用自己摺，也沒有塞不進去） */
export async function insertLetter(ctx: Ctx, userId: string, letterId: string): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    if (c.env === 'card') fail(422, 'INVALID_OP', '明信片不用信封');
    if (c.inserted) fail(409, 'ALREADY_DONE', '已經裝進去了');
    return save(ctx, tx, c, { inserted: true });
  });
}

export async function seal(ctx: Ctx, userId: string, letterId: string): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    if (!c.inserted) fail(409, 'INVALID_STATE', '信還沒裝進信封');
    if (c.sealed) fail(409, 'ALREADY_DONE', '已經封好了');
    return save(ctx, tx, c, { sealed: true });
  });
}

const validPos = (p: Pos) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1 && Math.abs(p.r) <= 180;

/** 貼郵票：一次，不能改 */
export async function placeStamp(ctx: Ctx, userId: string, letterId: string, pos: Pos): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    if (c.stampPos) fail(409, 'ALREADY_DONE', '郵票已經貼上去了，撕不下來');
    if (!validPos(pos)) fail(422, 'INVALID_OP', '郵票要貼在信封上');
    return save(ctx, tx, c, { stampPos: { x: pos.x, y: pos.y, r: pos.r } });
  });
}

/** 蓋郵戳：一次，不能改（可不蓋） */
export async function placePostmark(ctx: Ctx, userId: string, letterId: string, pos: Pos): Promise<CounterDTO> {
  return ctx.db.transaction(async (tx) => {
    const { c } = await atCounter(ctx, tx, userId, letterId);
    if (c.pmPos) fail(409, 'ALREADY_DONE', '郵戳已經蓋下去了');
    if (!validPos(pos)) fail(422, 'INVALID_OP', '郵戳要蓋在信封上');
    return save(ctx, tx, c, { pmPos: { x: pos.x, y: pos.y, r: pos.r }, pmAt: ctx.clock.date() });
  });
}

/** 寄出前條件（給投郵筒用） */
export async function readyToPost(ctx: Ctx, db: Db, userId: string, letterId: string) {
  const { L, c } = await atCounter(ctx, db, userId, letterId);
  const dto = await counterDTO(db, c);
  if ((await refSheets(db, L.id)).length) fail(409, 'REFS_PENDING', '桌邊還有舊信紙沒處理');
  if (dto.missing.length) {
    fail(422, 'NOT_READY', `還不能寄：${dto.missing.map((m) => MISSING_LABEL[m]).join('、')}。`, { missing: dto.missing });
  }
  const t = (await activeTrip(db, L.id))!;
  return { L, c, dto, trip: t };
}
