/**
 * 收信（收件人用開信連結，不需要登入）與收藏。
 * 開信即簽收。D-076：沒有開信刀／手撕／倒出／攤開、毛邊、紙纖維、撕毀拼回了，打開就看得到信。
 */
import {
  collect,
  enter,
  openEnvelope,
  pryAttachment,
  pryStamp,
  pryWax,
  status,
  type EnvelopeKind,
  type RecvResult,
  type RecvState,
} from '@manxin/engine';
import type { CollectionDTO, EnvAddress, ReceiveDTO } from '@manxin/shared';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Ctx } from '../context.ts';
import type { Db } from '../db/client.ts';
import { attachments, collectionItems, shipments } from '../db/schema.ts';
import { normEmail, sha256 } from '../lib/crypto.ts';
import { fail } from '../lib/errors.ts';
import { customFontId, fontById, recvFontUrl } from './fonts.ts';
import { attachmentDTO, currentSheet, sheetDTO } from './letters.ts';
import { blockSender, reportShipment, type ReportReason } from './abuse.ts';
import { editsOf, statusInput, type Pkg, type ShipmentRow } from './shipments.ts';

async function byToken(db: Db, token: string, lock = false): Promise<ShipmentRow> {
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) fail(404, 'INVALID_TOKEN', '這個開信連結不存在或已失效');
  const q = db.select().from(shipments).where(eq(shipments.recipientTokenHash, sha256(token)));
  const rows = lock ? await q.for('update') : await q;
  const s = rows[0];
  if (!s) {
    // 退信或改寄後連結會被清空
    fail(404, 'INVALID_TOKEN', '這個開信連結不存在或已失效');
  }
  return s!;
}

async function receiveDTO(ctx: Ctx, db: Db, s: ShipmentRow, token: string): Promise<ReceiveDTO> {
  const recv = s.recv as RecvState;
  const env = s.env as EnvAddress;
  const pkg = s.pkg as Pkg;
  let letter: ReceiveDTO['letter'] = null;
  let atts: ReceiveDTO['attachments'] = null;
  if (recv.opened) {
    const rows = await db
      .select()
      .from(attachments)
      .where(and(eq(attachments.letterId, s.letterId), eq(attachments.purpose, 'attachment'), isNull(attachments.takenOutAt)));
    const taken = new Set(recv.attsTaken ?? []);
    atts = rows.filter((a) => !taken.has(a.id)).map((a) => attachmentDTO(a, `/r/${token}/attachments/${a.id}`));
    const sh = await currentSheet(db, s.letterId);
    const L = (await db.query.letters.findFirst({ where: (l, { eq }) => eq(l.id, s.letterId) }))!;
    const sd = await sheetDTO(db, sh);
    const fid = customFontId(sd.font);
    letter = {
      sheet: { ...sd, fontUrl: fid ? recvFontUrl(token, fid) : null },
      attachments: atts,
      frontAttachmentId: L.frontAttachmentId,
    };
  }
  // D-028：信封上的字用寄出時信紙的字型（快照在 pkg.efont）；自訂字型附上用開信連結讀檔的網址
  const efont = pkg.efont || 'kai';
  const efid = customFontId(efont);
  // 舊的寄出快照沒有 cardSide（明信片地址寫在同一面）：補成 null
  const pk = { ...pkg, cardSide: pkg.cardSide ?? null, efont, efontUrl: efid ? recvFontUrl(token, efid) : null };
  // 只回現在用得到的欄位（舊資料裡的 method、torn、pieces… 不外流）
  const rv: RecvState = { entered: !!recv.entered, opened: !!recv.opened, collected: !!recv.collected, stampTaken: !!recv.stampTaken, waxTaken: !!recv.waxTaken, attsTaken: recv.attsTaken ?? [] };
  return { no: s.no, fromName: env.fromName, office: s.office, sentAt: s.sentAt.getTime(), pkg: pk, recv: rv, letter, attachments: atts };
}

/** 收件人目前看得到這封信嗎：送達（或重新投遞）後、未退回 */
function assertOpenable(ctx: Ctx, s: ShipmentRow, edits: Awaited<ReturnType<typeof editsOf>>) {
  const st = status(statusInput(s, edits), ctx.clock.now());
  if (st.state === 'returned' || s.returnedAt) fail(410, 'GONE', '這封信已經退回寄件人了');
  if (st.state === 'transit' || st.state === 'rerouting') fail(404, 'INVALID_TOKEN', '這個開信連結不存在或已失效');
  return st;
}

export async function getReceive(ctx: Ctx, token: string): Promise<ReceiveDTO> {
  const s = await byToken(ctx.db, token);
  assertOpenable(ctx, s, await editsOf(ctx.db, s.id));
  return receiveDTO(ctx, ctx.db, s, token);
}

export type RecvAction = { type: 'enter' } | { type: 'open' } | { type: 'pry-stamp' } | { type: 'pry-wax' } | { type: 'collect' } | { type: 'pry-attachment'; attId: string };

const RECV_MESSAGES: Record<string, string> = {
  ALREADY_OPENED: '信已經打開了',
  NOT_OPENED: '信還沒打開',
  ALREADY_COLLECTED: '已經收進抽屜了',
  NO_STAMP: '信封上沒有郵票',
  ALREADY_TAKEN: '已經撬下來了',
  NO_WAX: '這個信封沒有火漆',
  NOT_ENTERED: '先點開連結',
  NO_ATTACHMENT: '信上沒有這個附件',
};

/** 誰在操作：這台瀏覽器的識別（cookie）與登入的信箱 */
export interface Actor {
  browserId: string;
  email: string | null;
}

/**
 * D-029：第一次在開信連結上動手的瀏覽器會被記下來。之後拆信、撬郵票等動作，
 * 只有那台瀏覽器或用收件信箱登入的人可以做；連結被轉寄出去，別人只能看、不能動（review M9）。
 */
function assertActor(s: ShipmentRow, who: Actor): Partial<ShipmentRow> {
  const h = sha256(`recv-browser:${who.browserId}`);
  if (!s.recvBindHash) return { recvBindHash: h };
  if (s.recvBindHash === h) return {};
  if (who.email && s.recipientEmail && normEmail(who.email) === s.recipientEmail) return {};
  return fail(403, 'FORBIDDEN', '這封信已經在另一個瀏覽器打開了。回到那台裝置，或用收件信箱登入後，從「收信」打開。', { reason: 'OTHER_BROWSER' });
}

export async function receiveAction(ctx: Ctx, token: string, a: RecvAction, who: Actor): Promise<ReceiveDTO> {
  return ctx.db.transaction(async (tx) => {
    const s = await byToken(tx, token, true);
    const st = assertOpenable(ctx, s, await editsOf(tx, s.id));
    const bind = assertActor(s, who);
    const pkg = s.pkg as Pkg;
    const env = pkg.env as EnvelopeKind;
    const r0 = s.recv as RecvState;
    const now = ctx.clock.now();
    let r: RecvResult;
    switch (a.type) {
      case 'enter':
        r = enter(r0, env);
        break;
      case 'open':
        if (env === 'card') fail(422, 'INVALID_STATE', '明信片不用打開');
        r = openEnvelope(r0);
        break;
      case 'pry-stamp':
        r = pryStamp(r0, !!pkg.stampPos);
        break;
      case 'pry-wax':
        r = pryWax(r0, env);
        break;
      case 'collect':
        r = collect(r0);
        break;
      case 'pry-attachment': {
        const rows = await tx
          .select({ id: attachments.id })
          .from(attachments)
          .where(and(eq(attachments.letterId, s.letterId), eq(attachments.purpose, 'attachment'), isNull(attachments.takenOutAt)));
        r = pryAttachment(r0, a.attId, rows.map((x) => x.id));
        break;
      }
    }
    if (!r.ok) fail(409, 'INVALID_STATE', RECV_MESSAGES[r.code] ?? r.code, { reason: r.code });
    const patch: Partial<ShipmentRow> = { recv: r.state, ...bind };
    if (r.signs && !s.signedAt) patch.signedAt = new Date(now);
    await tx.update(shipments).set(patch).where(eq(shipments.id, s.id));
    // 收藏屬於收件信箱
    const email = normEmail(st.curEmail);
    const item = (kind: string) =>
      tx.insert(collectionItems).values({ recipientEmail: email, shipmentId: s.id, kind, at: new Date(now) }).onConflictDoNothing();
    if (a.type === 'collect') await item('letter');
    if (a.type === 'pry-stamp') await item('stamp');
    if (a.type === 'pry-wax') await item('wax');
    if (a.type === 'pry-attachment') await item('att:' + a.attId);
    return receiveDTO(ctx, tx, { ...s, ...patch }, token);
  });
}

export async function recipientAttachment(ctx: Ctx, token: string, attId: string) {
  const s = await byToken(ctx.db, token);
  assertOpenable(ctx, s, await editsOf(ctx.db, s.id));
  const rows = await ctx.db
    .select()
    .from(attachments)
    .where(and(eq(attachments.id, attId), eq(attachments.letterId, s.letterId)));
  const a = rows[0];
  if (!a || !['attachment', 'front', 'bg', 'scan', 'stamp', 'postmark', 'skin'].includes(a.purpose)) fail(404, 'NOT_FOUND', '找不到這個檔案');
  // 寄件人出門前「拿出來」的附件不在信封裡，收件人讀不到（review 低）
  if (a!.takenOutAt) fail(404, 'NOT_FOUND', '找不到這個檔案');
  // 信封外面看得到的（上傳的郵票、郵戳、信封圖）一開始就能看；信封裡的東西要打開之後
  if (!['stamp', 'postmark', 'skin'].includes(a!.purpose) && !(s.recv as RecvState).opened) fail(409, 'INVALID_STATE', '附件還在信封裡');
  return a!;
}

/**
 * 收件人讀字型檔：只限這封信用到的字型（信封的 efont 一開始就看得到；信紙的字型要打開之後）。
 * 字型屬於寄件人，不看 letterId。
 */
export async function recipientFont(ctx: Ctx, token: string, fontId: string) {
  const s = await byToken(ctx.db, token);
  assertOpenable(ctx, s, await editsOf(ctx.db, s.id));
  const pkg = s.pkg as Pkg;
  let ok = customFontId(pkg.efont) === fontId;
  if (!ok && (s.recv as RecvState).opened) ok = customFontId((await currentSheet(ctx.db, s.letterId)).font) === fontId;
  const f = ok ? await fontById(ctx.db, fontId) : null;
  if (!f || f.userId !== s.userId) fail(404, 'NOT_FOUND', '找不到這個字型');
  return f!;
}

export async function getCollection(ctx: Ctx, email: string): Promise<CollectionDTO> {
  const items = await ctx.db
    .select()
    .from(collectionItems)
    .where(eq(collectionItems.recipientEmail, normEmail(email)))
    .orderBy(desc(collectionItems.at));
  const ids = [...new Set(items.map((i) => i.shipmentId))];
  const ships = ids.length ? await ctx.db.select().from(shipments).where(inArray(shipments.id, ids)) : [];
  const byId = new Map(ships.map((s) => [s.id, s]));
  const out: CollectionDTO = { letters: [], stamps: [], waxes: [], photos: [] };
  for (const i of items) {
    const s = byId.get(i.shipmentId);
    if (!s) continue;
    const fromName = (s.env as EnvAddress).fromName;
    const at = i.at.getTime();
    if (i.kind === 'letter') out.letters.push({ no: s.no, fromName, at });
    else if (i.kind === 'stamp') {
      const pkg = s.pkg as Pkg;
      out.stamps.push({ no: s.no, stamp: pkg.stamp, stampAttachmentId: pkg.stampAttachmentId, fromName, at });
    } else if (i.kind.startsWith('att:')) out.photos.push({ no: s.no, attachmentId: i.kind.slice(4), fromName, at });
    else out.waxes.push({ no: s.no, fromName, at });
  }
  return out;
}

/** 收件人本人才能封鎖、檢舉：第一次動手的那台瀏覽器，或用收件信箱登入的人（D-029） */
async function asRecipient(ctx: Ctx, db: Db, token: string, who: Actor) {
  const s = await byToken(db, token, true);
  assertOpenable(ctx, s, await editsOf(db, s.id));
  const h = sha256(`recv-browser:${who.browserId}`);
  const byLogin = !!who.email && !!s.recipientEmail && normEmail(who.email) === s.recipientEmail;
  if (!byLogin && s.recvBindHash !== h) {
    fail(403, 'FORBIDDEN', '只有收件人本人可以這樣做。用收件信箱登入，或回到第一次打開這封信的裝置。', { reason: 'OTHER_BROWSER' });
  }
  if (!s.recipientEmail) fail(409, 'INVALID_STATE', '這封信還沒送到');
  return s;
}

/** 不再收這個人的信 */
export async function blockFromLetter(ctx: Ctx, token: string, who: Actor): Promise<{ ok: true }> {
  return ctx.db.transaction(async (tx) => {
    const s = await asRecipient(ctx, tx, token, who);
    await blockSender(tx, s, s.recipientEmail!, ctx.clock.now());
    return { ok: true as const };
  });
}

export async function reportFromLetter(
  ctx: Ctx,
  token: string,
  who: Actor,
  body: { reason: ReportReason; note?: string; block?: boolean },
): Promise<{ ok: true }> {
  return ctx.db.transaction(async (tx) => {
    const s = await asRecipient(ctx, tx, token, who);
    const now = ctx.clock.now();
    await reportShipment(tx, s, s.recipientEmail!, body.reason, body.note ?? '', now);
    if (body.block) await blockSender(tx, s, s.recipientEmail!, now);
    return { ok: true as const };
  });
}
