// 從頭走一遍展示版：開站 → 寫字 → 郵局 → 投郵筒 → 快轉 → 換成小雯拆信 → 重新整理資料還在 → 重新開始。
// 先 npm run build，再把 dist 放在任一靜態主機。用法：node tools/e2e.mjs <網址> [截圖資料夾] [寬x高]
import { chromium, expect as base } from '@playwright/test';
const expect = base.configure({ timeout: 30_000 }); // 線上第一次要下載約 12 MB
const [, , U, shots, size = '1280x900'] = process.argv, [width, height] = size.split('x').map(Number), b = await chromium.launch(), c = await b.newContext({ viewport: { width, height }, locale: 'zh-TW' }), p = await c.newPage();
const bad = []; p.on('pageerror', (e) => bad.push('pageerror ' + e.message)); p.on('response', (r) => r.status() >= 400 && !r.url().includes('.wav') && bad.push(r.status() + ' ' + decodeURI(r.url())));
let n = 0; const ok = async (t) => { console.log('✓', t); if (shots) await p.screenshot({ path: `${shots}/e${n++}.png` }); };
const ready = () => p.waitForSelector('.demo-bar', { timeout: 60_000 });
const to = (h) => p.evaluate((x) => { location.hash = '#' + x; }, h);
const drag = async (a, z, s = 14) => { await p.mouse.move(...a); await p.mouse.down(); await p.mouse.move(...z, { steps: s }); await p.mouse.up(); };
const as = async (name) => { await p.click('.demo-bar > button'); await Promise.all([p.waitForNavigation(), p.click(`#demo-menu button:has-text("換成${name}")`)]); await ready(); };

const t0 = Date.now(); await p.goto(U); await ready(); await ok(`開站 ${Date.now() - t0} ms`);
await to('/desk'); await expect(p.locator('.nd-desk')).toBeVisible();
await p.locator('.nd-keyboard-choice').click(); await p.locator('.nd-keyboard-mode-hit').click();
const r = await p.locator('.nd-paper-content').boundingBox(); await p.mouse.click(r.x + r.width * 0.3, r.y + r.height * 0.6);
const ink = p.locator('.nd-paper :is(.nd-c, .nd-rc)'), had = await ink.count(); await p.keyboard.type('展示版測試'); await p.keyboard.press('Backspace');
await expect(ink).toHaveCount(had + 5); await ok('書桌打字，退格刪不掉');
await p.locator('.nd-finish').click(); // 有些情況會先跳確認
if (await p.locator('.nd-confirm').isVisible().catch(() => false)) await p.locator('.nd-confirm').click();
const st = p.locator('.ct-stage'); await expect(st).toHaveAttribute('data-step', 'choose', { timeout: 20_000 });
await p.locator('[data-pick="env:kraft"]').click(); await expect(st).toHaveAttribute('data-step', 'read'); await expect(p.locator('.ct-read')).toContainText('展示版');
await p.locator('.ct-ok').click(); await expect(st).toHaveAttribute('data-step', 'addr', { timeout: 30_000 });
await p.locator('#ctEnv').click(); await expect(p.locator('.ct-dlg')).toBeVisible(); await ok('郵局選信封、裝信、填地址');
await p.locator('#addrBtn').click(); await p.locator('#addrYes').click(); await expect(st).toHaveAttribute('data-step', 'post');
await expect(async () => { const e = await p.locator('#ctEnv .envf').boundingBox(), s = await p.locator('[data-pick="stamp:s6"]').boundingBox(); await drag([s.x + s.width / 2, s.y + s.height / 2], [e.x + e.width * 0.85, e.y + e.height * 0.3]); await expect(p.locator('#ctEnv .ev-stamp')).toBeVisible({ timeout: 1500 }); }).toPass({ timeout: 30_000 });
await p.locator('.ct-ok').click(); await expect(p.locator('#ctEnv .ev-pm')).toBeVisible(); await ok('貼郵票、蓋郵戳');
const x = await p.locator('#ctBox .pbx').boundingBox(), e = await p.locator('#ctEnv').boundingBox(); await drag([e.x + 24, e.y + e.height / 2], [x.x + x.width / 2, x.y + x.height * 0.7], 20);
await p.waitForURL(/#\/track\/RR\d{9}SS/, { timeout: 30_000 }); await ok('投進郵筒，拿到單號'); const no = p.url().split('/').pop();
await p.locator('details.ff summary').click(); await p.getByRole('button', { name: '+1 天', exact: true }).click(); await expect(p.locator('.detail .chip').first()).toHaveText('已送達・未簽收', { timeout: 20_000 });
await p.reload(); await ready(); await expect(p.locator('.detail .chip').first()).toHaveText('已送達・未簽收'); await ok('快轉到送達，重新整理後還在');
await as('小雯'); await expect(p.locator('main')).toContainText('阿哲', { timeout: 15_000 }); await ok('換成小雯，信箱有信');
await to('/mailbox'); await p.locator('.mail', { hasText: 'wen@example.org' }).locator('a[href*="/r/"]').first().click(); await p.waitForURL(/#\/r\//); await p.waitForTimeout(2500); await ok('從通知信點開連結');
if (bad.length) { console.log('✗ 有錯誤\n' + bad.join('\n')); process.exitCode = 1; }
globalThis.no = no;
await p.click('.demo-bar > button'); p.once('dialog', (d) => d.accept()); await Promise.all([p.waitForNavigation(), p.click('#demo-menu button:has-text("重新開始")')]); await ready();
await to('/track'); await p.waitForTimeout(1500); await expect(p.locator('body')).not.toContainText(no); await ok('重新開始後，剛才那封不見了');
await b.close();
