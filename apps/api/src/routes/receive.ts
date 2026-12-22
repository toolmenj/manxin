/** 收信：收件人用開信連結（不需要登入） */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { randomToken } from '../lib/crypto.ts';
import { REPORT_REASONS } from '../services/abuse.ts';
import { blockFromLetter, getReceive, receiveAction, recipientAttachment, recipientFont, reportFromLetter, type Actor, type RecvAction } from '../services/receive.ts';
import { sendUserFile } from '../services/storage.ts';
import { byIp, limit, MIN } from '../lib/rateLimit.ts';
import { enm, obj, str } from './schemas.ts';

const tokenParam = obj({ token: str({ pattern: '^[A-Za-z0-9_-]{20,100}$' }) }, ['token']);
type TP = { Params: { token: string } };

/** 這台瀏覽器的識別（D-029）。沒有就發一個，存一年 */
export const BROWSER_COOKIE = 'mx_rb';
function actor(req: FastifyRequest, reply: FastifyReply): Actor {
  let id = req.cookies[BROWSER_COOKIE];
  if (!id || !/^[A-Za-z0-9_-]{20,100}$/.test(id)) {
    id = randomToken();
    reply.setCookie(BROWSER_COOKIE, id, { path: '/', httpOnly: true, sameSite: 'lax', secure: req.server.ctx.cfg.isProd, maxAge: 365 * 86400 });
  }
  return { browserId: id, email: req.user?.email ?? null };
}

export async function receiveRoutes(app: FastifyInstance) {
  const ctx = app.ctx;
  // 開信連結不用登入：限制同一個 IP 的次數，避免猜連結或洗收信動作
  app.addHook('preHandler', limit([{ name: 'recv-ip', max: ctx.cfg.ipLimit.recvPer10Min, windowMs: 10 * MIN, key: byIp }]));

  app.get<TP>('/r/:token', { schema: { params: tokenParam } }, async (req) => getReceive(ctx, req.params.token));

  /** 收下、打開（開信即簽收）、撬郵票、撬火漆、收進抽屜 */
  const simple = ['enter', 'open', 'pry-stamp', 'pry-wax', 'collect'] as const;
  for (const type of simple) {
    app.post<TP>(`/r/:token/${type}`, { schema: { params: tokenParam } }, async (req, reply) =>
      receiveAction(ctx, req.params.token, { type } as RecvAction, actor(req, reply)),
    );
  }

  /** 把信上別著的附件取下來收藏 */
  app.post<TP & { Body: { attId: string } }>(
    '/r/:token/pry-attachment',
    { schema: { params: tokenParam, body: obj({ attId: str({ pattern: '^[0-9a-fA-F-]{36}$' }) }, ['attId']) } },
    async (req, reply) => receiveAction(ctx, req.params.token, { type: 'pry-attachment', attId: req.body.attId }, actor(req, reply)),
  );

  app.get<TP & { Params: { attId: string } }>(
    '/r/:token/attachments/:attId',
    { schema: { params: obj({ token: str({ pattern: '^[A-Za-z0-9_-]{20,100}$' }), attId: str({ pattern: '^[0-9a-fA-F-]{36}$' }) }, ['token', 'attId']) } },
    async (req, reply) => {
      const a = await recipientAttachment(ctx, req.params.token, req.params.attId);
      return sendUserFile(reply, a.mime, await ctx.storage.read(a.path, ctx.db), 'private, max-age=3600');
    },
  );

  /** 字型檔（給 FontFace 用）：信封與信紙用到的自訂字型 */
  app.get<TP & { Params: { fontId: string } }>(
    '/r/:token/fonts/:fontId',
    { schema: { params: obj({ token: str({ pattern: '^[A-Za-z0-9_-]{20,100}$' }), fontId: str({ pattern: '^[0-9a-fA-F-]{36}$' }) }, ['token', 'fontId']) } },
    async (req, reply) => {
      const f = await recipientFont(ctx, req.params.token, req.params.fontId);
      return sendUserFile(reply, f.mime, await ctx.storage.read(f.path, ctx.db), 'private, max-age=86400');
    },
  );

  /** 不再收這個人的信（收件人本人） */
  app.post<TP>('/r/:token/block', { schema: { params: tokenParam } }, async (req, reply) => blockFromLetter(ctx, req.params.token, actor(req, reply)));

  /** 檢舉這封信（收件人本人）；block=true 同時封鎖 */
  app.post<TP & { Body: { reason: (typeof REPORT_REASONS)[number]; note?: string; block?: boolean } }>(
    '/r/:token/report',
    { schema: { params: tokenParam, body: obj({ reason: enm(...REPORT_REASONS), note: str({ maxLength: 500 }), block: { type: 'boolean' } }, ['reason']) } },
    async (req, reply) => reportFromLetter(ctx, req.params.token, actor(req, reply), req.body),
  );
}
