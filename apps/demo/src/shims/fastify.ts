/**
 * 在瀏覽器裡代替 Fastify：只做慢信後端用到的部分（路由、分層 hook、schema 檢查、cookie、上傳檔案）。
 * 後端的 app.ts 與 routes/ 完全不改，直接跑在這上面。
 */
import Ajv, { type ValidateFunction } from 'ajv';
import { Buffer } from 'buffer';

type Any = any; // 對應 Fastify 的泛型介面，這裡不重寫型別
type Hook = (...a: Any[]) => Any;
interface Scope { prefix: string; hooks: Record<string, Hook[]> }
interface RouteDef { method: string; re: RegExp; keys: string[]; opts: Any; handler: Hook; scope: Scope; app: Any; check: Record<string, ValidateFunction> }

// 設定比照 Fastify 預設（轉型、補預設值），加上 app.ts 指定的 removeAdditional: false
const ajv = new Ajv({ coerceTypes: 'array', useDefaults: true, removeAdditional: false, allErrors: false, strict: false });

export interface Jar { get(): Record<string, string>; set(k: string, v: string | null): void }
export interface InjectInit { method: string; url: string; body?: unknown; headers?: Record<string, string> }
export interface InjectResult { status: number; headers: Record<string, string>; body: string | Uint8Array | null }

class Reply {
  statusCode = 200; sent = false; payload: Any = undefined; headers: Record<string, string> = {};
  constructor(private jar: Jar) {}
  status(c: number) { this.statusCode = c; return this; }
  code(c: number) { return this.status(c); }
  header(k: string, v: Any) { this.headers[k.toLowerCase()] = String(v); return this; }
  getHeader(k: string) { return this.headers[k.toLowerCase()]; }
  hasHeader(k: string) { return k.toLowerCase() in this.headers; }
  type(t: string) { return this.header('content-type', t); }
  setCookie(k: string, v: string) { this.jar.set(k, v); return this; }
  clearCookie(k: string) { this.jar.set(k, null); return this; }
  send(p?: Any) { this.sent = true; this.payload = p; return this; }
}

const log = {
  info() {}, debug() {}, trace() {},
  warn: (...a: Any[]) => console.warn('[慢信]', ...a), error: (...a: Any[]) => console.error('[慢信]', ...a), fatal: (...a: Any[]) => console.error('[慢信]', ...a),
  child() { return log; },
};

export default function Fastify(): Any {
  const routes: RouteDef[] = [], closers: Hook[] = [], reqDecor: Record<string, Any> = {};
  let onError: Hook = (e) => { throw e; }, notFound: Hook = async (_q, r) => r.status(404).send({ error: { code: 'NOT_FOUND', message: '沒有這個路徑' } });

  const make = (parent: Any, scope: Scope): Any => {
    const app: Any = Object.create(parent);
    app.register = async (plugin: Any, o: Any = {}) => {
      if (plugin?.global) return plugin(app, o); // cookie、multipart：本檔已內建
      const child = make(app, { prefix: scope.prefix + (o.prefix ?? ''), hooks: Object.fromEntries(Object.entries(scope.hooks).map(([k, v]) => [k, [...v]])) });
      await plugin(child, o);
    };
    app.addHook = (name: string, fn: Hook) => { if (name === 'onClose') closers.push(fn); else (scope.hooks[name] ??= []).push(fn); return app; };
    for (const m of ['get', 'post', 'put', 'patch', 'delete'])
      app[m] = (url: string, a: Any, b?: Hook) => {
        const opts = b ? a : {}, keys: string[] = [];
        const src = (scope.prefix + url).replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/:([A-Za-z]+)/g, (_x, k: string) => (keys.push(k), '([^/]+?)'));
        const check: Record<string, ValidateFunction> = {};
        for (const k of ['params', 'querystring', 'body']) if (opts.schema?.[k]) check[k] = ajv.compile(opts.schema[k]);
        routes.push({ method: m.toUpperCase(), re: new RegExp('^' + src + '$'), keys, opts, handler: b ?? a, scope, app, check });
        return app;
      };
    return app;
  };

  const base: Any = {
    log,
    decorate(this: Any, k: string, v: Any) { base[k] = v; },
    decorateRequest(k: string, v: Any) { reqDecor[k] = v; },
    removeContentTypeParser() {},
    setErrorHandler(f: Hook) { onError = f; },
    setNotFoundHandler(f: Hook) { notFound = f; },
    async close() { for (const f of closers) await f(); },
  };
  const rootScope: Scope = { prefix: '', hooks: {} };
  const root = make(base, rootScope);

  root.handle = async (init: InjectInit, jar: Jar): Promise<InjectResult> => {
    const u = new URL(init.url, 'http://x'), reply = new Reply(jar), form = init.body instanceof FormData ? init.body : null;
    // 靜態路由優先於帶參數的（和 Fastify 的 find-my-way 相同）
    const found = routes.filter((r) => r.method === init.method && r.re.test(u.pathname)).sort((a, b) => a.keys.length - b.keys.length)[0];
    const m = found?.re.exec(u.pathname);
    const req: Any = {
      ...reqDecor, method: init.method, url: init.url, ip: '127.0.0.1', log, server: found?.app ?? root, headers: init.headers ?? {}, cookies: jar.get(),
      params: Object.fromEntries((found?.keys ?? []).map((k, i) => [k, decodeURIComponent(m![i + 1]!)])),
      query: Object.fromEntries(u.searchParams), body: form ? undefined : init.body,
      isMultipart: () => !!form,
      file: async (o?: Any) => {
        const f = form && [...form.values()].find((v): v is File => v instanceof File);
        if (!f) return undefined;
        const max = o?.limits?.fileSize ?? root.ctx.cfg.uploadMaxBytes;
        return {
          filename: f.name, mimetype: f.type, file: { truncated: f.size > max },
          toBuffer: async () => {
            if (f.size > max) throw Object.assign(new Error('檔案太大'), { statusCode: 413, code: 'FST_REQ_FILE_TOO_LARGE' });
            return Buffer.from(await f.arrayBuffer());
          },
        };
      },
    };
    const run = async (fns: Hook[]) => { for (const f of fns) { const r = await f(req, reply); if (reply.sent || r === reply) return true; } return false; };
    const scope = found?.scope ?? rootScope;
    try {
      if (!(await run(scope.hooks.onRequest ?? []))) {
        if (!found) { const r = await notFound(req, reply); if (!reply.sent) reply.send(r); }
        else {
          for (const [k, f] of Object.entries(found.check)) {
            const holder = { v: req[k === 'querystring' ? 'query' : k] ?? (k === 'body' ? null : {}) };
            if (!f(holder.v)) throw Object.assign(new Error(`${k}${ajv.errorsText(f.errors, { dataVar: '' })}`), { validation: f.errors, statusCode: 400 });
          }
          const own = found.opts.preHandler;
          if (!(await run([...(scope.hooks.preHandler ?? []), ...(own ? (Array.isArray(own) ? own : [own]) : [])]))) {
            const r = await found.handler(req, reply);
            if (!reply.sent) reply.send(r);
          }
        }
      }
    } catch (e) {
      reply.sent = false;
      const r = await onError(e, req, reply);
      if (!reply.sent) reply.send(r);
    }
    for (const f of scope.hooks.onSend ?? []) await f(req, reply, reply.payload);
    const p = reply.payload;
    if (p === undefined || p === null || reply.statusCode === 204) return { status: reply.statusCode, headers: reply.headers, body: null };
    if (typeof p === 'string' || p instanceof Uint8Array) return { status: reply.statusCode, headers: reply.headers, body: p };
    reply.headers['content-type'] ??= 'application/json; charset=utf-8';
    return { status: reply.statusCode, headers: reply.headers, body: JSON.stringify(p) };
  };
  return root;
}
