/**
 * 帳號：email magic link（D-008 暫定）。
 * 登入連結的 token 只存雜湊、15 分鐘有效、只能用一次；session token 同樣只存雜湊，30 天有效。
 */
import type { UserDTO } from '@manxin/shared';
import { and, eq, gt, inArray, isNull, sql } from 'drizzle-orm';
import type { Ctx } from '../context.ts';
import type { Db } from '../db/client.ts';
import { attachments, fonts, letters, loginTokens, sessions, sheets, users } from '../db/schema.ts';
import { EMAIL_RE, normEmail, randomToken, sha256 } from '../lib/crypto.ts';
import { fail } from '../lib/errors.ts';
import { nextUnsentAsk } from '@manxin/engine';
import { randomUUID } from 'node:crypto';
import { enqueue, flushMail, GUEST_TTL_MS } from './jobs.ts';
import { activeTrip, letterHas } from './letters.ts';
import { magicLinkMail } from './mails.ts';

/** 登入與 session 的有效期限用真實時間，不受開發用「快轉」影響（否則快轉 30 天就被登出） */
const realNow = () => Date.now();

export const SESSION_COOKIE = 'mx_session';
export const MAGIC_TTL_MIN = 15;
export const SESSION_TTL_MS = 30 * 24 * 3600_000;

const setFromEmail = (email: string) => sql`jsonb_set(${letters.env}, '{fromEmail}', to_jsonb(${email}::text))`;
const noFromEmail = sql`coalesce(${letters.env}->>'fromEmail', '') = ''`;

/**
 * 還沒登入就先寫信（D-056）：開一個暫時帳號，登入狀態跟一般帳號一樣放在 cookie。
 * email 欄位填 guest:<id>（不是信箱，不會寄信給它）；只能寫信，去郵局之後的事都要先登入。
 */
export async function startGuest(ctx: Ctx): Promise<{ user: UserDTO; sessionToken: string; expiresAt: number }> {
  const now = realNow();
  return ctx.db.transaction(async (tx) => {
    const id = randomUUID();
    const email = `guest:${id}`;
    await tx.insert(users).values({ id, email, guest: true, createdAt: new Date(now) });
    const sessionToken = randomToken();
    const expiresAt = now + GUEST_TTL_MS;
    await tx.insert(sessions).values({ idHash: sha256(sessionToken), userId: id, expiresAt: new Date(expiresAt), createdAt: new Date(now) });
    return { user: { id, email, guest: true }, sessionToken, expiresAt };
  });
}

/**
 * 暫時帳號登入的信箱已經有帳號：把暫時帳號寫的東西搬過去，再刪掉暫時帳號。
 * 剛寫的信留在書桌上；原帳號書桌上本來那封有內容的收進抽屜（帶出門的動不了，那就改把剛寫的收進抽屜）。
 */
async function mergeGuest(ctx: Ctx, tx: Db, guestId: string, userId: string, email: string): Promise<void> {
  const now = ctx.clock.now();
  const shelveIt = async (id: string) => {
    await tx.update(letters).set({ status: 'shelved', shelvedAt: new Date(now), askedAt: null }).where(eq(letters.id, id));
    await enqueue(tx, { kind: 'unsent_ask', uniqueKey: `unsent_ask:${id}:${now}:1`, refId: id, runAt: nextUnsentAsk(now, null), payload: { shelvedAt: now, n: 1 }, now });
  };
  // 暫時帳號裡沒寫東西的信不用搬
  const mine = await tx.select().from(letters).where(eq(letters.userId, guestId)).for('update');
  const keep: typeof mine = [];
  for (const L of mine) if (await letterHas(tx, L.id)) keep.push(L);
  const drop = mine.filter((L) => !keep.includes(L)).map((L) => L.id);
  if (drop.length) await tx.delete(letters).where(inArray(letters.id, drop));

  if (keep.some((L) => L.status === 'drafting')) {
    const theirs = await tx
      .select()
      .from(letters)
      .where(and(eq(letters.userId, userId), eq(letters.status, 'drafting')))
      .for('update');
    let stuck = false;
    for (const L of theirs) {
      if (await activeTrip(tx, L.id)) stuck = true;
      else if (await letterHas(tx, L.id)) await shelveIt(L.id);
      else await tx.delete(letters).where(eq(letters.id, L.id));
    }
    if (stuck) for (const L of keep) if (L.status === 'drafting') await shelveIt(L.id);
  }
  // 寄件人信箱：暫時帳號寫的時候是空的，補上
  await tx.update(letters).set({ env: setFromEmail(email) }).where(and(eq(letters.userId, guestId), noFromEmail));
  await tx.update(letters).set({ userId }).where(eq(letters.userId, guestId));
  await tx.update(sheets).set({ userId }).where(eq(sheets.userId, guestId));
  await tx.update(attachments).set({ userId }).where(eq(attachments.userId, guestId));
  await tx.update(fonts).set({ userId }).where(eq(fonts.userId, guestId));
  // 原本那個瀏覽器（還拿著暫時帳號的 cookie）也跟著變成登入狀態
  await tx
    .update(sessions)
    .set({ userId, expiresAt: new Date(realNow() + SESSION_TTL_MS) })
    .where(eq(sessions.userId, guestId));
  await tx.delete(users).where(eq(users.id, guestId));
}

/** guestUserId：要求登入信的人現在是暫時帳號的話帶進來，登入時把它寫的信接上 */
export async function requestMagicLink(ctx: Ctx, rawEmail: string, guestUserId: string | null = null): Promise<void> {
  const email = normEmail(rawEmail);
  if (!EMAIL_RE.test(email)) fail(422, 'INVALID_EMAIL', '信箱格式不對');
  const token = randomToken();
  const now = realNow();
  await ctx.db.transaction(async (tx) => {
    await tx.insert(loginTokens).values({
      tokenHash: sha256(token),
      email,
      guestUserId,
      expiresAt: new Date(now + MAGIC_TTL_MIN * 60_000),
      createdAt: new Date(now),
    });
    const m = magicLinkMail({ link: `${ctx.cfg.appUrl}/login?token=${token}`, minutes: MAGIC_TTL_MIN });
    // token 只放開發用本機信箱的 meta（測試與本機信箱頁要用）；正式環境的 outbox 不存 meta（review M12）
    await ctx.mailer.send({ to: email, ...m, idempotencyKey: `login:${sha256(token)}`, meta: { kind: 'login', token } }, tx, now);
  });
  // 交易成功後馬上寄出（登入信要快）；寄信失敗不影響回應，worker 之後會重試。頻率限制在路由層（routes/auth.ts）
  await flushMail(ctx);
}

/** 用登入連結換 session。回傳 session token（放進 cookie） */
export async function verifyMagicLink(ctx: Ctx, token: string): Promise<{ user: UserDTO; sessionToken: string; expiresAt: number }> {
  const now = realNow();
  return ctx.db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(loginTokens)
      .where(and(eq(loginTokens.tokenHash, sha256(token)), isNull(loginTokens.usedAt), gt(loginTokens.expiresAt, new Date(now))))
      .for('update');
    const lt = rows[0] ?? fail(401, 'INVALID_TOKEN', '登入連結失效了（15 分鐘內有效，限用一次）。重新寄一封');
    await tx.update(loginTokens).set({ usedAt: new Date(now) }).where(eq(loginTokens.tokenHash, lt.tokenHash));
    // 暫時帳號（D-056）：要求這封登入信的暫時帳號還在的話，把它接到這個信箱上
    const g = lt.guestUserId
      ? (
          await tx
            .select()
            .from(users)
            .where(and(eq(users.id, lt.guestUserId), eq(users.guest, true)))
            .for('update')
        )[0]
      : undefined;
    const had = (await tx.select().from(users).where(eq(users.email, lt.email)))[0];
    if (g && !had) {
      // 這個信箱沒註冊過：暫時帳號補上信箱，直接變成正式帳號
      await tx.update(users).set({ email: lt.email, guest: false, createdAt: new Date(now) }).where(eq(users.id, g.id));
      await tx.update(letters).set({ env: setFromEmail(lt.email) }).where(and(eq(letters.userId, g.id), noFromEmail));
      await tx
        .update(sessions)
        .set({ expiresAt: new Date(now + SESSION_TTL_MS) })
        .where(eq(sessions.userId, g.id));
    } else if (g && had) {
      await mergeGuest(ctx, tx, g.id, had.id, lt.email);
    } else {
      await tx.insert(users).values({ email: lt.email, createdAt: new Date(now) }).onConflictDoNothing({ target: users.email });
    }
    const u = (await tx.select().from(users).where(eq(users.email, lt.email)))[0]!;
    const sessionToken = randomToken();
    const expiresAt = now + SESSION_TTL_MS;
    await tx.insert(sessions).values({ idHash: sha256(sessionToken), userId: u.id, expiresAt: new Date(expiresAt), createdAt: new Date(now) });
    return { user: { id: u.id, email: u.email }, sessionToken, expiresAt };
  });
}

export async function userBySession(ctx: Ctx, sessionToken: string | undefined): Promise<UserDTO | null> {
  if (!sessionToken) return null;
  const rows = await ctx.db
    .select({ id: users.id, email: users.email, guest: users.guest })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(and(eq(sessions.idHash, sha256(sessionToken)), gt(sessions.expiresAt, new Date(realNow()))));
  const u = rows[0];
  return u ? (u.guest ? u : { id: u.id, email: u.email }) : null;
}

export async function logout(ctx: Ctx, sessionToken: string | undefined): Promise<void> {
  if (sessionToken) await ctx.db.delete(sessions).where(eq(sessions.idHash, sha256(sessionToken)));
}
