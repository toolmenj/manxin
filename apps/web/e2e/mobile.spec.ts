/**
 * 直拿的手機：只用手指，從郵局選信封一路做到投進郵筒（D-079）。
 * 用 CDP 送真的觸控事件：滑鼠模擬測不出「拖到一半被瀏覽器當成捲動」。
 */
import { devices, expect, test, type Locator, type Page } from '@playwright/test';

const API = 'http://localhost:5173/api';
type Pt = { x: number; y: number };

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('電子信箱').fill(email);
  await page.getByRole('button', { name: '寄登入信' }).click();
  await expect(page.getByText('登入連結已寄到')).toBeVisible();
  const r = await (await page.request.get(`${API}/dev/outbox?to=${encodeURIComponent(email)}`)).json();
  await page.goto('/login?token=' + r.mails.find((m: { meta: { kind: string } }) => m.meta.kind === 'login').meta.token);
  await page.locator('#loginConfirm').click();
  await page.waitForURL('**/desk');
}

async function swipe(page: Page, a: Pt, b: Pt) {
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', p?: Pt) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  await send('touchStart', a);
  for (let i = 1; i <= 12; i++) await send('touchMove', { x: a.x + ((b.x - a.x) * i) / 12, y: a.y + ((b.y - a.y) * i) / 12 });
  // 停一下再放開：不然瀏覽器當成甩出去，下一次點按會被拿去「停住滑動」，不算點
  for (let i = 0; i < 4; i++) {
    await page.waitForTimeout(60);
    await send('touchMove', { x: b.x, y: b.y + (i % 2) });
  }
  await send('touchEnd');
  await cdp.detach();
}
const at = async (l: Locator, fx = 0.5, fy = 0.5): Promise<Pt> => {
  const b = (await l.boundingBox())!;
  return { x: b.x + b.width * fx, y: b.y + b.height * fy };
};

for (const [width, height] of [
  [390, 844],
  [360, 640],
  [430, 932],
] as const) {
  for (const kind of ['letter', 'postcard'] as const) {
    test(`直拿手機 ${width}×${height}：用手指寄出${kind === 'letter' ? '信' : '明信片'}`, async ({ browser }) => {
      const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width, height } });
      const page = await ctx.newPage();
      const shot = (n: string) => page.screenshot({ path: `test-results/mobile-post-${width}-${kind}-${n}.png` });
      await login(page, `mp-${width}-${kind}-${Date.now().toString(36)}@example.com`);
      const env = { fromName: '阿哲', fromAddr: '臺北市大安區', toName: '小雯', toEmail: 'wen-mobile@example.org', toAddr: '臺南市東區' };
      const L = await (await page.request.post(`${API}/letters`, { data: { kind, env } })).json();
      await page.request.post(`${API}/letters/${L.id}/sheet/chars`, { data: { text: '風景很好。' } });
      expect((await page.request.post(`${API}/letters/${L.id}/trip`)).ok()).toBe(true);
      await page.goto('/post');

      const stage = page.locator('.ct-stage'), ok = page.locator('.ct-ok'), envf = page.locator('#ctEnv .envf'), pbx = page.locator('#ctBox .pbx');
      await expect(ok).toBeInViewport({ ratio: 1 });
      expect((await ok.boundingBox())!.width).toBeGreaterThanOrEqual(44);
      await expect(page.locator('#ctBox .slit')).toBeInViewport();
      await page.waitForTimeout(600);
      await shot('1');
      if (kind === 'letter') {
        await page.locator('[data-pick="env:kraft"]').tap();
        await expect(stage).toHaveAttribute('data-step', 'read');
        await page.waitForTimeout(600);
        await shot('2');
        await ok.tap();
        await expect(stage).toHaveAttribute('data-step', 'addr', { timeout: 30_000 });
      }
      await page.waitForTimeout(600);
      await shot('3');
      if (kind === 'letter') {
        await page.locator('#ctEnv').tap();
        await page.locator('#addrBtn').tap();
        await page.locator('#addrYes').tap();
        await expect(stage).toHaveAttribute('data-step', 'post');
        await expect(async () => {
          await swipe(page, await at(page.locator('[data-pick="stamp:s6"]')), await at(envf, 0.85, 0.3));
          await expect(page.locator('#ctEnv .ev-stamp')).toBeVisible({ timeout: 1500 });
        }).toPass({ timeout: 30_000 });
        await swipe(page, await at(page.locator('#shelfPm')), await at(envf, 0.7, 0.2));
        await expect(page.locator('#ctEnv .ev-pm')).toBeVisible();
        await page.waitForTimeout(800);
        await shot('4');
        // 抓著信封下緣動一下，不可以寄出去
        const low = await at(envf, 0.7, 0.95);
        await swipe(page, low, { x: low.x, y: low.y + 8 });
        await page.waitForTimeout(1200);
        expect(page.url()).toMatch(/\/post$/);
        await swipe(page, await at(envf, 0.2, 0.5), await at(pbx, 0.5, 0.45));
      }
      if (kind === 'postcard') {
        await page.locator('#ctEnv .cf-frame').tap({ force: true });
        await page.locator('#addrBtn').tap();
        await page.locator('.ct-side-bubble').getByRole('button', { name: '這面', exact: true }).tap();
        await page.locator('#addrYes').tap();
        await expect(stage).toHaveAttribute('data-step', 'post');
        await ok.tap(); // 貼郵票、蓋郵戳
        await expect(page.locator('#ctEnv .ev-pm')).toBeVisible();
        await page.waitForTimeout(800);
        await shot('4');
        await expect(ok).toHaveAttribute('aria-label', '投進郵筒');
        await ok.tap();
      }
      await page.waitForURL(/\/track\/RR\d{9}SS/, { timeout: 30_000 });
      if (kind === 'letter') {
        // 追蹤頁看自己寄出的信：信紙要放得夠大，叉要按得到
        await page.waitForTimeout(1500);
        await page.locator('#viewL').tap();
        await page.waitForTimeout(1500);
        await shot('5');
        expect((await page.locator('.nd-sent .ct-read').boundingBox())!.width).toBeGreaterThan(width * 0.85);
        await page.waitForTimeout(600);
        await shot('5');
        await page.locator('.nd-sent .ct-back').tap();
        await expect(page.locator('.nd-sent')).toHaveCount(0);
      }
      await ctx.close();
    });
  }
}

for (const [name, width, height] of [
  ['直拿', 390, 844],
  ['小手機橫拿', 568, 280],
] as const) {
  test(`${name} ${width}×${height}：半透明信封用按鈕寄得出去`, async ({ browser }) => {
    const ctx = await browser.newContext({ ...devices['Pixel 7'], viewport: { width, height } });
    const page = await ctx.newPage();
    await login(page, `mw-${width}-${Date.now().toString(36)}@example.com`);
    const env = { fromName: '阿哲', fromAddr: '臺北市大安區', toName: '小雯', toEmail: 'wen-mobile@example.org', toAddr: '臺南市東區' };
    const L = await (await page.request.post(`${API}/letters`, { data: { env } })).json();
    await page.request.post(`${API}/letters/${L.id}/sheet/chars`, { data: { text: '風景很好。' } });
    expect((await page.request.post(`${API}/letters/${L.id}/trip`)).ok()).toBe(true);
    await page.goto('/post');
    const stage = page.locator('.ct-stage'), ok = page.locator('.ct-ok');
    await page.locator('[data-pick="env:wax"]').tap();
    await ok.tap();
    await expect(stage).toHaveAttribute('data-step', 'addr', { timeout: 30_000 });
    await page.locator('#ctEnv').tap();
    await page.locator('#addrBtn').tap();
    await page.locator('#addrYes').tap();
    await expect(stage).toHaveAttribute('data-step', 'post');
    await ok.tap(); // 壓火漆
    await expect(ok).toHaveAttribute('aria-label', '投進郵筒');
    await page.screenshot({ path: `test-results/mobile-wax-${width}.png` });
    await ok.tap();
    await page.waitForURL(/\/track\/RR\d{9}SS/, { timeout: 30_000 });
    await ctx.close();
  });
}
