/**
 * 新書桌（組員手繪，D-051～D-053）：
 * - 落子無悔：點信紙＝打字頭吸附到格子，退格沒有用；打的字、劃線、筆畫先留在瀏覽器（D-073），
 *   所以那顆鍵隨時可以切回可編輯，之前寫的全部變成可以改；謄寫或結束書寫時才寫進後端，之後就不能改
 * - 謄寫：舊的那張變成「參考」，新的一張可以換信紙
 * - 可編輯：先存在瀏覽器（後端還是空的），按「結束書寫」才一次寫進後端，然後帶去郵局
 * - 不用先登入（D-056）：沒登入就能寫，信照常存在後端（暫時帳號）；結束書寫要去郵局時才登入，信跟著帳號走
 */
import { expect, test, type Page } from '@playwright/test';

const API = 'http://127.0.0.1:3000';
/** 紙上的字：中文一格一個 .nd-c；連在一起的英數字畫成一串，每個字是 .nd-rc */
const INK = '.nd-paper :is(.nd-c, .nd-rc)';

type Sheet = { style: string; mode: string; chars: { c: string; p?: [number, number]; m: { t: string }[] }[]; strokes: { color: string; pts: number[][] }[] };
type Letter = { sheet: Sheet; refs: Sheet[]; attachments: unknown[] };

/** 沒登入直接進書桌：不會被帶去登入頁，拿到的是暫時帳號 */
async function openDeskAsGuest(page: Page) {
  await page.goto('/desk');
  await expect(page.locator('.nd-desk')).toBeVisible();
  expect(new URL(page.url()).pathname).toBe('/desk');
  const me = await (await page.request.get('/api/me')).json();
  expect(me.user.guest).toBe(true);
  // 暫時帳號只能寫信：郵局那邊的功能被後端擋下來
  expect((await page.request.get('/api/shipments')).status()).toBe(403);
}

/** 已經在登入頁：填信箱、從開發用信箱拿登入連結、按登入 */
async function loginHere(page: Page, email: string, landing: string) {
  await page.getByLabel('電子信箱').fill(email);
  await page.getByRole('button', { name: '寄登入信' }).click();
  await expect(page.getByText('登入連結已寄到')).toBeVisible();
  const r = await (await page.request.get(`${API}/dev/outbox?to=${encodeURIComponent(email)}`)).json();
  const token = r.mails.find((m: { meta: { kind: string } }) => m.meta.kind === 'login').meta.token;
  await page.goto('/login?token=' + token);
  await page.locator('#loginConfirm').click();
  await page.waitForURL('**' + landing);
}

/** 書桌上那封信（後端實際存的） */
async function current(page: Page): Promise<Letter> {
  const { letters } = (await (await page.request.get('/api/letters?status=drafting')).json()) as { letters: Letter[] };
  return letters.find((l) => l.sheet.chars.length || l.sheet.strokes.length || l.refs.length) ?? letters[0]!;
}
const textOf = (s: Sheet) => s.chars.map((c) => c.c).join('');
const mode = (page: Page) => page.locator('.nd-desk').getAttribute('data-mode');

/** 信紙內容區裡的一點（比例） */
async function paperPoint(page: Page, fx: number, fy: number): Promise<[number, number]> {
  const r = (await page.locator('.nd-paper-content').boundingBox())!;
  return [r.x + r.width * fx, r.y + r.height * fy];
}

test('新書桌：沒登入先寫 → 落子無悔 → 謄寫 → 可編輯 → 結束書寫 → 登入 → 郵局', async ({ page }) => {
  const email = `nd-${Date.now().toString(36)}@example.com`;
  await openDeskAsGuest(page);
  // 新畫面自己鋪滿，沒有舊的頁首；組員的圖都載得到
  await expect(page.locator('header.top')).toHaveCount(0);
  expect(await page.locator('.nd img').evaluateAll((ns) => (ns as HTMLImageElement[]).filter((n) => n.complete && !n.naturalWidth).length)).toBe(0);

  /* ---- 鍵盤、落子無悔 ---- */
  await page.locator('.nd-keyboard-choice').click();
  expect(await mode(page)).toBe('');
  await page.locator('.nd-keyboard-mode-hit').click(); // 第一下：紅（落子無悔）
  expect(await mode(page)).toBe('permanent');
  await page.mouse.click(...(await paperPoint(page, 0.3, 0.2)));
  await page.keyboard.type('落子無悔abc');
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+z');
  // 退格、復原都沒有用：七個字都還在紙上；這時還留在瀏覽器，後端是空的
  await expect(page.locator(INK)).toHaveCount(7);
  expect(textOf((await current(page)).sheet)).toBe('');

  // 那顆鍵隨時可以切：切到可編輯，剛才落子無悔打的字變成可以改的文字塊
  await page.locator('.nd-keyboard-mode-hit').click();
  expect(await mode(page)).toBe('editable');
  await expect(page.locator('.nd-type-block')).toHaveValue('落子無悔abc');
  await expect(page.locator(INK)).toHaveCount(0);
  // 再切回落子無悔：字落回原來的格子，重新整理也還在
  await page.locator('.nd-keyboard-mode-hit').click();
  expect(await mode(page)).toBe('permanent');
  await expect(page.locator(INK)).toHaveCount(7);
  await page.reload();
  await expect(page.locator(INK)).toHaveCount(7);
  expect(textOf((await current(page)).sheet)).toBe('');

  /* ---- 劃線塗改：記成單橫線，字還在 ---- */
  await page.locator('.nd-strike').click();
  const a = (await page.locator('.nd-c').nth(0).boundingBox())!;
  const c = (await page.locator('.nd-c').nth(1).boundingBox())!;
  await page.mouse.move(a.x + 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + c.width - 2, c.y + c.height / 2, { steps: 5 });
  await page.mouse.up();
  await page.locator('.nd-strike').click();

  /* ---- 手寫、落子無悔 ---- */
  const k = (await page.locator('.nd-hover-only').boundingBox())!;
  await page.mouse.click(k.x + k.width / 2, k.y + k.height / 2);
  await expect(page.locator('.nd-switch-keyboard')).toBeVisible();
  await expect(page.locator('.nd-eraser')).toHaveCount(0); // 落子無悔沒有橡皮擦
  const [px, py] = await paperPoint(page, 0.3, 0.7);
  await page.mouse.move(px, py);
  await page.mouse.down();
  await page.mouse.move(px + 150, py + 20, { steps: 8 });
  await page.mouse.up();
  expect((await current(page)).sheet.strokes.length).toBe(0); // 筆畫也還沒送後端

  /* ---- 謄寫：舊的變參考，新的是空白 ---- */
  await page.locator('.nd-add').click();
  await page.locator('.nd-confirm').click();
  await expect(page.locator('.nd-reference-layer :is(.nd-c, .nd-rc)')).toHaveCount(7);
  let L = await current(page);
  // 謄寫的時候才一次寫進後端：字、落點、劃線、筆畫都在
  expect(textOf(L.refs[0]!)).toBe('落子無悔abc');
  const first = L.refs[0]!.chars[0]!.p!;
  expect(first[0]).toBeGreaterThanOrEqual(0);
  expect(first[1]).toBeGreaterThan(4); // 字落在點的那一格（不是從紙的左上角開始）
  expect(L.refs[0]!.chars.slice(0, 3).map((x) => x.m.map((m) => m.t).join('')).join(',')).toBe('s1,s1,');
  expect(L.refs[0]!.strokes.length).toBe(1);
  expect(L.sheet.chars.length + L.sheet.strokes.length).toBe(0);
  await page.locator('.nd-reference-close').click();

  /* ---- 換信紙（空白才能換）：橫 → 豎 ---- */
  await page.locator('.nd-paper').hover();
  await page.locator('.nd-more').click({ force: true });
  await page.locator('.nd-more-choices .nd-object').first().click();
  await expect.poll(async () => (await current(page)).sheet.style).toBe('bahang');
  await page.keyboard.press('Escape');

  /* ---- 鍵盤、可編輯：只存在瀏覽器 ---- */
  await page.locator('.nd-switch-keyboard').click();
  await page.locator('.nd-keyboard-mode-hit').click();
  await page.locator('.nd-keyboard-mode-hit').click(); // 紅 → 綠
  expect(await mode(page)).toBe('editable');
  await page.mouse.click(...(await paperPoint(page, 0.6, 0.3)));
  await page.keyboard.type('可以改的草稿XY');
  await page.keyboard.press('Backspace'); // 可編輯：退格有用
  const del = (await page.locator('.nd-keyboard-delete').boundingBox())!;
  await page.mouse.click(del.x + del.width / 2, del.y + del.height / 2); // 螢幕上的 Delete 也有用
  await expect(page.locator('.nd-type-block')).toHaveValue('可以改的草稿');
  expect(textOf((await current(page)).sheet)).toBe(''); // 後端還是空的

  /* ---- 結束書寫：一次寫進後端，帶去郵局 ---- */
  await page.locator('.nd-finish').click();
  await page.locator('.nd-confirm').click();
  // 暫時帳號：這時才要登入。信已經在後端了
  await page.waitForURL('**/login**');
  expect(new URL(page.url()).searchParams.get('next')).toBe('/post');
  await expect(page.getByText('剛寫的信會保留')).toBeVisible();
  L = await current(page);
  expect(textOf(L.sheet)).toBe('可以改的草稿');
  expect(L.sheet.chars.every((x) => !!x.p)).toBe(true);

  /* ---- 登入：信接到這個信箱的帳號上，直接到郵局 ---- */
  await loginHere(page, email, '/post');
  const me = await (await page.request.get('/api/me')).json();
  expect(me.user.email).toBe(email);
  expect(me.user.guest).toBeUndefined();
  L = await current(page);
  expect(textOf(L.sheet)).toBe('可以改的草稿');
  // 謄寫前的那張也跟著過來；到了櫃台就由後端收進抽屜（D-076）
  await expect.poll(async () => (await page.request.get('/api/tomb')).text()).toContain('落');
  expect((await page.request.get('/api/shipments')).status()).toBe(200);
  await expect(page.locator('#v-post')).not.toContainText('先登入');

  // 回書桌：已經是落子無悔，字還在
  await page.goto('/desk');
  await expect(page.locator(INK)).toHaveCount(6);
  // 結束書寫之後就寫定了：切不回可編輯
  await page.locator('.nd-keyboard-mode-hit').click();
  await expect(page.locator('.nd-bubble')).toContainText('這張寫完了，不能再改');
  expect(await mode(page)).toBe('permanent');
});

test('網路慢的時候換來換去再完成：手寫的筆畫不會不見', async ({ page }) => {
  // 切換書寫方式的請求後端已經收到，但回應晚 2.5 秒才到瀏覽器
  await page.route('**/api/letters/*/sheet', async (r) => {
    if (r.request().method() !== 'PATCH') return r.continue();
    const res = await r.fetch();
    await new Promise((ok) => setTimeout(ok, 2500));
    await r.fulfill({ response: res });
  });
  const patched: string[] = [];
  const rejected: string[] = [];
  page.on('request', (q) => q.method() === 'PATCH' && patched.push(q.postData() ?? ''));
  page.on('response', (r) => r.status() === 422 && rejected.push(r.url()));
  const pen = async () => {
    const k = (await page.locator('.nd-hover-only').boundingBox())!;
    await page.mouse.click(k.x + k.width / 2, k.y + k.height / 2);
  };

  await openDeskAsGuest(page);
  await page.locator('.nd-keyboard-choice').click();
  await page.locator('.nd-keyboard-mode-hit').click();
  const toHand = page.waitForResponse((r) => r.request().method() === 'PATCH');
  await pen();
  for (const y of [0.3, 0.4]) {
    const [x0, y0] = await paperPoint(page, 0.3, y);
    await page.mouse.move(x0, y0);
    await page.mouse.down();
    await page.mouse.move(x0 + 120, y0 + 8, { steps: 8 });
    await page.mouse.up();
  }
  await toHand;
  // 換回鍵盤（後端切成打字，回應還在路上）→ 馬上又拿筆 → 馬上完成
  await page.locator('.nd-switch-keyboard').click();
  await page.locator('.nd-keyboard-mode-hit').click();
  await expect.poll(() => patched.at(-1)).toContain('type');
  await pen();
  await page.locator('.nd-finish').click();
  await page.waitForURL('**/login**', { timeout: 20000 });
  expect((await current(page)).sheet.strokes.length).toBe(2);
  expect(rejected).toEqual([]);
});

test('換模式還在儲存時按完成：存好之後自動接著完成，不用再按一次', async ({ page }) => {
  await page.route('**/api/letters/*/sheet', async (r) => {
    if (r.request().method() !== 'PATCH') return r.continue();
    const res = await r.fetch();
    await new Promise((ok) => setTimeout(ok, 1500));
    await r.fulfill({ response: res });
  });
  await openDeskAsGuest(page);
  // 筆會一直輕輕晃，一般的 click 等不到它停
  await page.locator('.nd-pen-edit').dispatchEvent('click');
  await expect.poll(() => mode(page)).toBe('editable');
  const [x0, y0] = await paperPoint(page, 0.3, 0.3);
  await page.mouse.move(x0, y0);
  await page.mouse.down();
  await page.mouse.move(x0 + 120, y0 + 8, { steps: 8 });
  await page.mouse.up();
  await page.locator('.nd-pen-lock').dispatchEvent('click'); // 草稿開始存
  await expect(page.locator('.nd-busy')).toBeVisible();
  await page.locator('.nd-finish').click(); // 只按這一次
  await page.waitForURL('**/login**', { timeout: 20000 });
  expect((await current(page)).sheet.strokes.length).toBe(1);
});
