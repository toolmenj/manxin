/** 在瀏覽器裡啟動慢信的後端：PGlite 資料庫（存在 IndexedDB）＋ apps/api 原本的程式 */
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { buildApp } from '../../api/src/app.ts';
import { Clock } from '../../api/src/clock.ts';
import { loadConfig } from '../../api/src/config.ts';
import * as schema from '../../api/src/db/schema.ts';
import { seed } from '../../api/src/db/seed.ts';
import { DbStorage } from '../../api/src/services/storage.ts';
import type { InjectInit, InjectResult, Jar } from './shims/fastify.ts';

export const DB = 'manxin-demo', K = { jar: 'mx-demo-jar', clock: 'mx-demo-clock' };
export const PEOPLE = [{ email: 'zhe@example.com', name: '阿哲', role: '寄件人' }, { email: 'wen@example.org', name: '小雯', role: '收件人' }];
const migrations = Object.entries(import.meta.glob('../../api/drizzle/*.sql', { query: '?raw', import: 'default', eager: true }) as Record<string, string>).sort(([a], [b]) => (a < b ? -1 : 1));

const jar: Jar = {
  get: () => JSON.parse(localStorage.getItem(K.jar) ?? '{}') as Record<string, string>,
  set: (k, v) => { const o = jar.get(); if (v === null) delete o[k]; else o[k] = v; localStorage.setItem(K.jar, JSON.stringify(o)); },
};
/** 快轉的量要跟著資料一起留著，不然重新整理後時間會倒退 */
class SavedClock extends Clock {
  override setOffset(ms: number) { super.setOffset(ms); localStorage.setItem(K.clock, String(ms)); }
}

export interface Backend { handle(i: InjectInit): Promise<InjectResult>; loginAs(email: string): Promise<void>; me(): Promise<string | null> }

export async function startBackend(): Promise<Backend> {
  const pg = await PGlite.create('idb://' + DB);
  await pg.exec('CREATE TABLE IF NOT EXISTS demo_migrations (name text PRIMARY KEY)');
  const done = new Set((await pg.query<{ name: string }>('SELECT name FROM demo_migrations')).rows.map((r) => r.name));
  for (const [file, sql] of migrations) {
    const name = file.split('/').pop()!;
    if (done.has(name)) continue;
    await pg.transaction(async (tx) => { await tx.exec(sql); await tx.query('INSERT INTO demo_migrations VALUES ($1)', [name]); });
  }
  const db = drizzle(pg, { schema }) as never;
  const offset = Number(localStorage.getItem(K.clock)) || 0;
  const cfg = loadConfig(
    { NODE_ENV: 'development', APP_URL: location.origin, API_PREFIX: '/api', STORAGE: 'db', RATE_LIMIT: 'false', SEND_LIMIT_PER_DAY: '200', SEND_LIMIT_PER_RECIPIENT: '200', DEV_CLOCK_OFFSET_MS: String(offset), WORKER_INTERVAL_MS: '3000', CONTACT_EMAIL: 'demo@example.com' } as never,
  );
  await seed(db, cfg);
  const app = await buildApp({ cfg, db, clock: new SavedClock(true, offset), storage: new DbStorage(), startWorker: true });
  const handle = (i: InjectInit): Promise<InjectResult> => app.handle(i, jar);
  const json = async (method: string, url: string, body?: unknown) => { const r = await handle({ method, url: '/api' + url, body }); return { status: r.status, data: r.body ? JSON.parse(r.body as string) : null }; };
  return {
    handle,
    async me() { const r = await json('GET', '/me'); return r.status === 200 ? r.data.user.email : null; },
    // 走正式的登入流程：要一封登入信，從信箱拿出連結裡的 token
    async loginAs(email) {
      await json('POST', '/auth/logout');
      await json('POST', '/auth/magic-link', { email });
      const { data } = await json('GET', '/dev/outbox?limit=20&to=' + encodeURIComponent(email));
      const token = (data.mails as { text: string }[]).map((m) => /[?&]token=([A-Za-z0-9_-]+)/.exec(m.text)?.[1]).find(Boolean);
      const r = await json('POST', '/auth/verify', { token });
      if (r.status !== 200) throw new Error('展示帳號登入失敗：' + JSON.stringify(r.data));
    },
  };
}
