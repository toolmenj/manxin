/**
 * 組員第三輪前端（2026-12-22）：地址框可以移動與調寬度、信封上哪裡都能手寫、收信不翻面、
 * 附件別在信上可以取下、明信片另一面純白、單號 SS、公曆、黑體選得了、沒有紙紋。
 */
import { expect, test, type Browser, type Page } from '@playwright/test';

const API = 'http://localhost:5173/api';
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

async function mail(page: Page, to: string, kind: string) {
  const r = await (await page.request.get(`${API}/dev/outbox?to=${encodeURIComponent(to)}`)).json();
  return r.mails.find((m: { meta: { kind: string } }) => m.meta.kind === kind) as { text?: string; body?: string; meta: { token: string } } | undefined;
}
async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('電子信箱').fill(email);
  await page.getByRole('button', { name: '寄登入信' }).click();
  await expect(page.getByText('登入連結已寄到')).toBeVisible();
  await page.goto('/login?token=' + (await mail(page, email, 'login'))!.meta.token);
  await page.locator('#loginConfirm').click();
  await page.waitForURL('**/desk');
}
async function drag(page: Page, a: [number, number], b: [number, number]) {
  await page.mouse.move(...a);
  await page.mouse.down();
  await page.mouse.move(...b, { steps: 8 });
  await page.mouse.up();
}
const mid = async (page: Page, sel: string): Promise<[number, number]> => {
  const b = (await page.locator(sel).boundingBox())!;
  return [b.x + b.width / 2, b.y + b.height / 2];
};
/** 用 API 把信準備到櫃台 */
async function prepare(page: Page, kind: 'letter' | 'postcard', to: string, withAtt = false) {
  const env = { fromName: '阿哲', fromAddr: '臺北市大安區', toName: '小雯', toEmail: to, toAddr: '臺南市東區' };
  const L = await (await page.request.post(`${API}/letters`, { data: { kind, env } })).json();
  await page.request.post(`${API}/letters/${L.id}/sheet/chars`, { data: { text: '風景很好。' } });
  if (withAtt) expect((await page.request.post(`${API}/letters/${L.id}/attachments?purpose=attachment`, { multipart: { file: { name: 'a.png', mimeType: 'image/png', buffer: PNG } } })).ok()).toBe(true);
  expect((await page.request.post(`${API}/letters/${L.id}/trip`)).ok()).toBe(true);
  return L.id as string;
}
async function post(page: Page, id: string, step: [string, unknown?][]) {
  for (const [u, data] of step) {
    const r = await page.request.post(`${API}/letters/${id}/${u}`, { data });
    expect(r.ok(), `${u} ${r.status()}`).toBe(true);
  }
}
/** 快轉到送達，用收件人自己的瀏覽器打開 */
async function receive(page: Page, browser: Browser, to: string) {
  for (let i = 0; i < 6 && !(await mail(page, to, 'deliver')); i++) await page.request.post(`${API}/dev/clock`, { data: { advanceMs: 7 * 86400_000 } });
  const m = (await mail(page, to, 'deliver'))!;
  const rp = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await rp.goto('/r/' + m.meta.token);
  await rp.locator('#rvTake').click();
  return { rp, m };
}

test.afterAll(async ({ request }) => {
  await request.post(`${API}/dev/clock`, { data: { reset: true } });
});

for (const kind of ['kraft', 'wax'] as const)
  test(`${kind === 'kraft' ? '牛皮紙' : '硫酸紙'}：地址框移動、調寬度，收件人看到同一個位置；附件取下收藏`, async ({ page, browser }) => {
    const s = `${kind}-${Date.now().toString(36)}`;
    const to = `r-${s}@example.org`;
    await login(page, `a-${s}@example.com`);
    const id = await prepare(page, 'letter', to, true);
    await page.request.patch(`${API}/letters/${id}/counter`, { data: { env: kind } });
    await post(page, id, [['counter/confirm-address'], ['counter/insert'], ['counter/seal'], ...(kind === 'kraft' ? [['counter/stamp', { x: 0.87, y: 0.24, r: 3 }] as [string, unknown]] : [])]);
    await page.goto('/post');
    await page.waitForTimeout(1500);

    await page.mouse.click(...(await mid(page, '#ctEnv .ez[data-z="to"] .ez-t')));
    const box = page.locator('.ct-ebox-to');
    await expect(box).toBeVisible();
    const b0 = (await box.boundingBox())!;
    const [tx, ty] = await mid(page, '.ct-ebox-to .ct-eh-t');
    await drag(page, [tx, ty], [tx - 50, ty - 30]);
    await expect(page.locator('.ct-ebox-to textarea')).toBeFocused(); // 拖完還能接著打字
    const [rx, ry] = await mid(page, '.ct-ebox-to .ct-eh-r');
    await drag(page, [rx, ry], [rx - 60, ry]);
    await expect(page.locator('.dragghost')).toHaveCount(0);
    const b1 = (await box.boundingBox())!;
    expect(Math.abs(b1.x - (b0.x - 50))).toBeLessThan(4);
    expect(b1.width).toBeLessThan(b0.width - 40);
    await page.screenshot({ path: `test-results/r3-box-${kind}.png` });
    const [ex, ey] = await page.locator('#ctEnv').boundingBox().then((b) => [b!.x - 40, b!.y + 20]);
    await page.mouse.click(ex!, ey!); // 點框外
    await expect(box).toHaveCount(0);
    const placed = await page.locator('#ctEnv .envf').evaluate((e) => {
      const r = e.getBoundingClientRect(), t = e.querySelector('.ez[data-z="to"] .ez-t')!.getBoundingClientRect();
      return [(t.left - r.left) / r.width, (t.top - r.top) / r.height];
    });

    // 郵戳（牛皮紙）補好後投進郵筒
    for (let i = 0; i < 3 && page.url().endsWith('/post'); i++) {
      await page.locator('.ct-ok').click();
      await page.waitForTimeout(3000);
    }
    await page.waitForURL(/\/track\/RR\d{9}SS/, { timeout: 30_000 });
    await page.screenshot({ path: `test-results/r3-track-${kind}.png` });

    const { rp, m } = await receive(page, browser, to);
    expect(JSON.stringify(m)).toMatch(/20\d\d\/\d\d\/\d\d \d\d:\d\d（UTC\+08:00）/);
    expect(JSON.stringify(m)).not.toContain('民國');
    await expect(rp.locator('#rvEnv .envf')).toBeVisible();
    await expect(rp.locator('#rvFlip, #rvEnv .envb')).toHaveCount(0); // 不翻面
    await rp.waitForTimeout(1500);
    const seen = await rp.locator('#rvEnv .envf').evaluate((e) => {
      const r = e.getBoundingClientRect(), t = e.querySelector('.ez[data-z="to"] .ez-t')!.getBoundingClientRect();
      return [(t.left - r.left) / r.width, (t.top - r.top) / r.height];
    });
    expect(Math.abs(seen[0]! - placed[0]!)).toBeLessThan(0.02);
    expect(Math.abs(seen[1]! - placed[1]!)).toBeLessThan(0.03);
    await rp.screenshot({ path: `test-results/r3-recv-${kind}.png` });
    if (kind === 'wax') {
      await expect(rp.locator('#rvEnv .ev-waxseal')).toBeVisible();
      await expect(rp.locator('.nd-receive')).not.toContainText('郵票');
      expect(await rp.locator('#rvEnv .envf').evaluate((e) => getComputedStyle(e, '::before').backgroundImage)).toContain(encodeURI('信封-透V线.png'));
    }
    await rp.locator('#rvOpen').click();
    const att = rp.locator('#rvOut .att');
    await expect(att).toBeVisible();
    await rp.waitForTimeout(1500);
    const [aw, lw] = [(await att.boundingBox())!.width, (await rp.locator('#rvLetter').boundingBox())!.width];
    expect(aw / lw).toBeGreaterThan(0.5);
    expect(aw / lw).toBeLessThan(0.65);
    await rp.screenshot({ path: `test-results/r3-open-${kind}.png` });
    await att.click();
    await expect(att).toHaveCount(0);
    // 收件人登入後，抽屜裡有信也有附件
    await login(rp, to);
    const col = await (await rp.request.get(`${API}/collection`)).json();
    expect([col.letters.length, col.photos.length]).toEqual([1, 1]);
    await rp.context().close();
  });

test('信封手寫：四角與中間都寫得上，連續三筆不會不見', async ({ page }) => {
  const s = Date.now().toString(36);
  await login(page, `h-${s}@example.com`);
  const id = await prepare(page, 'letter', `rh-${s}@example.org`);
  await page.request.patch(`${API}/letters/${id}/counter`, { data: { env: 'kraft', emode: 'hand' } });
  await post(page, id, [['counter/confirm-address'], ['counter/insert'], ['counter/seal']]);
  await page.goto('/post');
  await page.waitForTimeout(1500);
  // 正式站一來一回約 1 秒：回覆會在寫下一筆的途中才到
  await page.route('**/counter/envelope-text', async (r) => {
    const res = await r.fetch();
    await new Promise((ok) => setTimeout(ok, 400));
    await r.fulfill({ response: res });
  });
  const e = (await page.locator('#ctEnv .envf').boundingBox())!;
  const at = [[0.08, 0.12], [0.6, 0.12], [0.08, 0.88], [0.8, 0.88], [0.5, 0.5], [0.52, 0.55], [0.54, 0.6]];
  for (const [x, y] of at) await drag(page, [e.x + e.width * x!, e.y + e.height * y!], [e.x + e.width * x! + 30, e.y + e.height * y! + 4]);
  await expect
    .poll(async () => {
      const c = await (await page.request.get(`${API}/letters/${id}/counter`)).json();
      return c.etxt.from.s.length + c.etxt.to.s.length;
    })
    .toBe(at.length);
  await page.screenshot({ path: 'test-results/r3-hand.png' });
});

test('明信片翻面：字寫在地址面時，另一面是純白，沒有分隔線與郵票框', async ({ page, browser }) => {
  const s = Date.now().toString(36);
  const to = `rp-${s}@example.org`;
  await login(page, `p-${s}@example.com`);
  const id = await prepare(page, 'postcard', to);
  await page.request.patch(`${API}/letters/${id}/counter`, { data: { cardSide: 'front' } });
  await post(page, id, [['counter/confirm-address'], ['counter/stamp', { x: 0.87, y: 0.24, r: 3 }], ['post']]);
  const { rp } = await receive(page, browser, to);
  await rp.locator('#rvCard').click();
  await expect(rp.locator('.cf-white').first()).toBeAttached();
  await rp.waitForTimeout(800);
  await rp.screenshot({ path: 'test-results/r3-card-1.png' });
  await rp.locator('.modal, [role="dialog"]').getByRole('button', { name: '翻面' }).click();
  await rp.waitForTimeout(1500);
  await rp.screenshot({ path: 'test-results/r3-card-2.png' });
  await rp.context().close();
});

test('黑體、楷體、宋體都選得了；沒有紙紋與暗角', async ({ page }) => {
  await login(page, `f-${Date.now().toString(36)}@example.com`);
  await page.locator('.nd-keyboard-choice').click();
  for (const [name, id] of [['黑體', 'hei'], ['楷體', 'kai'], ['宋體', 'ming']] as const) {
    await page.locator('.nd-keyboard-wrap').getByRole('button', { name: '字型' }).click();
    const ok = page.waitForResponse((r) => r.request().method() === 'PATCH');
    await page.getByRole('button', { name, exact: true }).click();
    const r = await ok;
    expect([r.status(), (await r.json()).font]).toEqual([200, id]);
    await page.keyboard.press('Escape');
  }
  for (const u of ['/track', '/inbox', '/account']) {
    await page.goto(u);
    expect(await page.evaluate(() => ['::before', '::after'].map((x) => getComputedStyle(document.body, x).display))).toEqual(['none', 'none']);
  }
});
