/** 到櫃台、櫃台操作、寄出前條件 */
import { isValidTrackNo } from '@manxin/engine';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { draft, json, makeApp, type TestApp } from './helpers.ts';

let t: TestApp;
let me: string;
beforeAll(async () => {
  t = await makeApp('2026-10-14T10:00');
  me = await t.login('zhe@example.com');
});
afterAll(() => t.close());

describe('把信拿到櫃台：不用選地點、不用等', () => {
  it('GET /time 回伺服器時間', async () => {
    const r = json(await t.req('GET', '/time'));
    expect(r.tz).toBe('Asia/Taipei');
    expect(typeof r.now).toBe('number');
  });

  it('按了就到櫃台；信紙鎖住；再按一次不算錯；選地點的端點沒有了', async () => {
    const id = await draft(t, me);
    const r = await t.req('POST', `/letters/${id}/trip`, me, { box: 'red' });
    expect(r.statusCode).toBe(201);
    expect(json(r).trip.box).toBe('red');
    expect(json(r).trip.startAt).toBe(t.clock.now());
    expect(json(r).counter.missing).toEqual(['ADDRESS', 'INSERT', 'STAMP']);
    expect((await t.req('GET', `/letters/${id}/counter`, me)).statusCode).toBe(200);
    expect(json(await t.req('POST', `/letters/${id}/sheet/chars`, me, { text: '櫃台補一句' })).error.code).toBe('LETTER_LOCKED');
    const again = await t.req('POST', `/letters/${id}/trip`, me);
    expect(again.statusCode).toBe(201);
    expect(json(again).trip.id).toBe(json(r).trip.id);
    expect((await t.req('GET', '/places')).statusCode).toBe(404);
    expect((await t.req('POST', `/letters/${id}/trip/enter`, me)).statusCode).toBe(404);
    // 換郵筒
    expect(json(await t.req('POST', `/letters/${id}/trip/box`, me, { box: 'green' })).box).toBe('green');
  });

  it('沒拿到櫃台之前，櫃台操作 409', async () => {
    const id = await draft(t, me);
    expect((await t.req('POST', `/letters/${id}/counter/seal`, me)).statusCode).toBe(409);
    expect(json(await t.req('GET', `/letters/${id}/counter`, me)).error.code).toBe('NOT_AT_POST_OFFICE');
  });

  it('帶回書桌：可以繼續寫，櫃台做過的事留著', async () => {
    const id = await draft(t, me);
    await t.req('POST', `/letters/${id}/trip`, me);
    await t.req('POST', `/letters/${id}/counter/confirm-address`, me);
    expect((await t.req('POST', `/letters/${id}/trip/home`, me)).statusCode).toBe(204);
    expect((await t.req('POST', `/letters/${id}/sheet/chars`, me, { text: '回家再寫' })).statusCode).toBe(201);
    const c = json(await t.req('POST', `/letters/${id}/trip`, me)).counter;
    expect(c.addrOk).toBe(true);
  });
});

describe('櫃台', () => {
  let id: string;
  const P = (path: string, body?: unknown) => t.req('POST', `/letters/${id}/counter/${path}`, me, body);

  beforeAll(async () => {
    id = await draft(t, me);
    await t.req('PATCH', `/letters/${id}`, me, { env: { toEmail: 'not-an-email' } });
    await t.req('POST', `/letters/${id}/trip`, me);
  });

  it('什麼都沒做就投郵筒：422，列出缺什麼', async () => {
    const r = await t.req('POST', `/letters/${id}/post`, me);
    expect(r.statusCode).toBe(422);
    expect(json(r).error.code).toBe('NOT_READY');
    expect(json(r).error.details.missing).toEqual(['ADDRESS', 'INSERT', 'STAMP']);
  });

  it('信箱格式不對不能確認地址；改好再確認；之後改信箱要重新確認', async () => {
    expect(json(await P('confirm-address')).error.code).toBe('INVALID_EMAIL');
    await t.req('PATCH', `/letters/${id}`, me, { env: { toEmail: 'wen@example.org' } });
    expect(json(await P('confirm-address')).addrOk).toBe(true);
    await t.req('PATCH', `/letters/${id}`, me, { env: { toEmail: 'wen2@example.org' } });
    expect(json(await t.req('GET', `/letters/${id}/counter`, me)).addrOk).toBe(false);
    await t.req('PATCH', `/letters/${id}`, me, { env: { toEmail: 'wen@example.org' } });
    expect(json(await P('confirm-address')).addrOk).toBe(true);
  });

  it('信封上的字只能追加，寫了就不能換信封', async () => {
    expect((await t.req('PATCH', `/letters/${id}/counter`, me, { env: 'kraft' })).statusCode).toBe(200);
    const r = await P('envelope-text', { zone: 'to', text: '小雯 收' });
    expect(r.statusCode).toBe(201);
    expect(json(r).etxt.to.c.join('')).toBe('小雯 收');
    expect(json(r).envLocked).toBe(true);
    const lock = await t.req('PATCH', `/letters/${id}/counter`, me, { env: 'wax' });
    expect(lock.statusCode).toBe(409);
    expect(json(lock).error.code).toBe('ENVELOPE_LOCKED');
    expect((await t.req('DELETE', `/letters/${id}/counter/envelope-text`, me)).statusCode).toBe(404);
  });

  it('信封上打字那一塊的位置：追加一筆、只認最後一筆；不在信封裡、缺欄位都擋掉；同時給字和位置也擋掉', async () => {
    const a = await P('envelope-text', { zone: 'to', box: { x: 20, y: 55, w: 40 } });
    expect(a.statusCode).toBe(201);
    expect(json(a).etxt.to.b).toEqual({ x: 20, y: 55, w: 40 });
    expect(json(a).etxt.from.b).toBeUndefined();
    // 再追加一筆：以最後一筆為準；字與筆畫不受影響
    const b = json(await P('envelope-text', { zone: 'to', box: { x: 10.123, y: 60, w: 33.3333 } }));
    expect(b.etxt.to.b).toEqual({ x: 10.12, y: 60, w: 33.33 });
    expect(b.etxt.to.c.join('')).toBe('小雯 收');
    // 同一個 opId 重送不重複寫
    const oid = '11111111-1111-4111-8111-111111111111';
    await P('envelope-text', { zone: 'from', box: { x: 5, y: 5, w: 30 }, opId: oid });
    await P('envelope-text', { zone: 'from', box: { x: 50, y: 50, w: 30 }, opId: oid });
    expect(json(await t.req('GET', `/letters/${id}/counter`, me)).etxt.from.b).toEqual({ x: 5, y: 5, w: 30 });
    // 不在信封裡
    for (const box of [{ x: -1, y: 10, w: 30 }, { x: 80, y: 10, w: 30 }, { x: 10, y: 120, w: 30 }, { x: 10, y: 10, w: 3 }]) {
      const r = await P('envelope-text', { zone: 'to', box });
      expect(r.statusCode).toBe(422);
      expect(json(r).error.code).toBe('INVALID_OP');
    }
    expect((await P('envelope-text', { zone: 'to', box: { x: 10, y: 10 } })).statusCode).toBe(400);
    expect((await P('envelope-text', { zone: 'to', text: '字', box: { x: 10, y: 10, w: 30 } })).statusCode).toBe(400);
    expect(json(await t.req('GET', `/letters/${id}/counter`, me)).etxt.to.b).toEqual({ x: 10.12, y: 60, w: 33.33 });
  });

  it('放進信封（不用自己摺）；封口；郵票貼一次就鎖定', async () => {
    expect(json(await P('seal')).error.code).toBe('INVALID_STATE');
    expect(json(await P('insert')).inserted).toBe(true);
    expect(json(await P('insert')).error.code).toBe('ALREADY_DONE');
    expect((await P('folds', { edge: 'r', at: 0.5 })).statusCode).toBe(404);
    expect(json(await P('seal')).sealed).toBe(true);
    expect((await t.req('PATCH', `/letters/${id}/counter`, me, { stamp: 'bird' })).statusCode).toBe(200);
    expect(json(await P('stamp', { x: 1.5, y: 0.2, r: 0 })).error.code).toBe('INVALID_OP');
    expect(json(await P('stamp', { x: 0.86, y: 0.22, r: 3 })).stampPos).toEqual({ x: 0.86, y: 0.22, r: 3 });
    expect(json(await P('stamp', { x: 0.5, y: 0.5, r: 0 })).error.code).toBe('ALREADY_DONE');
    expect(json(await t.req('PATCH', `/letters/${id}/counter`, me, { stamp: 'plum' })).error.code).toBe('STAMP_LOCKED');
    const pm = json(await P('postmark', { x: 0.77, y: 0.3, r: -10 }));
    expect(pm.pmAt).toBe(t.clock.now());
    expect(json(await P('postmark', { x: 0.7, y: 0.3, r: 0 })).error.code).toBe('ALREADY_DONE');
  });

  it('條件都齊了：投郵筒，建立寄件、單號有效、計畫由伺服器算、信變唯讀', async () => {
    const r = await t.req('POST', `/letters/${id}/post`, me);
    expect(r.statusCode).toBe(201);
    const s = json(r);
    expect(isValidTrackNo(s.no)).toBe(true);
    expect(s.no).toMatch(/^RR\d{9}SS$/);
    expect(s.state).toBe('transit');
    expect(s.deliverAt).toBeNull(); // 送達前不透露確切時間
    expect(s.calc).toBeNull(); // 計算明細也一樣，送達後才給
    expect(s.stops[0]).toBe('臺北大安區 社區郵局');
    expect(json(await t.req('GET', `/letters/${id}`, me)).status).toBe('sent');
    expect((await t.req('POST', `/letters/${id}/post`, me)).statusCode).toBe(409);
    const tr = json(await t.req('GET', `/track/${s.no}`));
    expect(tr.state).toBe('transit');
    expect(JSON.stringify(tr)).not.toContain('wen@example.org');
    expect((await t.req('GET', `/track/RR000000000SS`)).statusCode).toBe(404);
  });
});

describe('明信片', () => {
  it('不用信封、不用摺，地址與郵票好了就能寄', async () => {
    const r = await t.req('POST', '/letters', me, {
      kind: 'postcard',
      env: { fromEmail: 'zhe@example.com', toEmail: 'wen@example.org' },
    });
    const id = json(r).id;
    await t.req('POST', `/letters/${id}/sheet/chars`, me, { text: '風景很好。' });
    const c = json(await t.req('POST', `/letters/${id}/trip`, me, { box: 'red' })).counter;
    expect(c.env).toBe('card');
    expect(c.missing).toEqual(['ADDRESS', 'STAMP']);
    expect(json(await t.req('POST', `/letters/${id}/counter/insert`, me)).error.code).toBe('INVALID_OP');
    expect(json(await t.req('PATCH', `/letters/${id}/counter`, me, { env: 'post' })).error.code).toBe('INVALID_OP');
    await t.req('POST', `/letters/${id}/counter/confirm-address`, me);
    await t.req('POST', `/letters/${id}/counter/stamp`, me, { x: 0.9, y: 0.1, r: 0 });
    const s = json(await t.req('POST', `/letters/${id}/post`, me));
    expect(s.box).toBe('red');
  });

  it('地址寫在哪一面：預設還沒選；可以選這面或另一面，選了照樣寄得出去；信封類不能選', async () => {
    const env = { fromEmail: 'zhe@example.com', toEmail: 'wen@example.org' };
    const id = json(await t.req('POST', '/letters', me, { kind: 'postcard', env })).id;
    await t.req('POST', `/letters/${id}/sheet/chars`, me, { text: '風景很好。' });
    expect(json(await t.req('POST', `/letters/${id}/trip`, me, { box: 'red' })).counter.cardSide).toBeNull();
    expect(json(await t.req('PATCH', `/letters/${id}/counter`, me, { cardSide: 'oops' })).error.code).toBe('BAD_REQUEST');
    expect(json(await t.req('PATCH', `/letters/${id}/counter`, me, { cardSide: 'back' })).cardSide).toBe('back');
    expect(json(await t.req('GET', `/letters/${id}/counter`, me)).cardSide).toBe('back');
    await t.req('POST', `/letters/${id}/counter/confirm-address`, me);
    await t.req('POST', `/letters/${id}/counter/stamp`, me, { x: 0.9, y: 0.1, r: 0 });
    expect((await t.req('POST', `/letters/${id}/post`, me)).statusCode).toBe(201);

    const id2 = json(await t.req('POST', '/letters', me, { kind: 'letter', env })).id;
    await t.req('POST', `/letters/${id2}/sheet/chars`, me, { text: '你好。' });
    await t.req('POST', `/letters/${id2}/trip`, me, { box: 'green' });
    expect(json(await t.req('PATCH', `/letters/${id2}/counter`, me, { cardSide: 'back' })).error.code).toBe('INVALID_OP');
  });
});
