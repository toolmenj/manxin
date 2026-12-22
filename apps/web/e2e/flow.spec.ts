/**
 * 從頭走到尾：登入 → 書桌打字（退格、復原無效）→ 櫃台（不用選地點、不用等）
 * → 櫃台（選信封、裝信、填地址、貼郵票、蓋郵戳、投郵筒）→ 追蹤 → 快轉到送達
 * → 收件人開信（打開信封，自動收進抽屜）→ 寄件人看到已簽收。
 */
import { expect, test, type Page } from '@playwright/test';

const API = 'http://localhost:5173/api';

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('電子信箱').fill(email);
  await page.getByRole('button', { name: '寄登入信' }).click();
  await expect(page.getByText('登入連結已寄到')).toBeVisible();
  const r = await (await page.request.get(`${API}/dev/outbox?to=${encodeURIComponent(email)}`)).json();
  const token = r.mails.find((m: { meta: { kind: string } }) => m.meta.kind === 'login').meta.token;
  await page.goto('/login?token=' + token);
  // D-030：登入連結要按一下才登入（郵件掃描器打開連結不會把它用掉）
  await page.locator('#loginConfirm').click();
  await page.waitForURL('**/desk');
  // 登入後進的是新書桌；這支測試驗的是舊書桌的功能，搬到 /classic/desk 了
  await page.goto('/classic/desk');
}

async function fastForward(page: Page, label: string) {
  await page.locator('details.ff summary', { hasText: '快轉' }).click();
  await page.getByRole('button', { name: label, exact: true }).click();
  await expect(page.locator('#toast')).toContainText('模擬時間');
}

/** 等元素上的動畫跑完再量位置（第一次量信紙時用；摺完後的放大動畫中按下去也要能摺，見第二摺） */
async function settle(page: Page, sel: string) {
  await page.locator(sel).evaluate((e) => Promise.all(e.getAnimations().map((a) => a.finished.catch(() => undefined))));
}

/** 拖一段（滑鼠按下 → 分幾步移動 → 放開） */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }, steps = 12) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(to.x, to.y, { steps });
  await page.mouse.up();
}

/** 填寫視窗：填好寄件人、收件人，按「確認地址」→「地址沒錯」 */
async function fillAddress(page: Page, to: string, side?: '這面' | '另一面') {
  await expect(page.locator('.ct-dlg')).toBeVisible();
  for (const [k, v] of [['fromName', '阿哲'], ['fromAddr', '臺北市大安區'], ['toName', '小雯'], ['toEmail', to], ['toAddr', '臺南市東區']] as const)
    await page.locator(`input[data-k="${k}"]`).fill(v);
  await page.locator('#addrBtn').click();
  // 明信片：先選地址寫在哪一面，選完接著確認
  if (side) await page.locator('.ct-side-bubble').getByRole('button', { name: side, exact: true }).click();
  await page.locator('#addrYes').click();
}

/** 用 API 寫好一封信、拿到櫃台，再打開櫃台畫面 */
async function atCounter(page: Page, kind: 'letter' | 'postcard') {
  const L = await (await page.request.post(`${API}/letters`, { data: { kind } })).json();
  await page.request.post(`${API}/letters/${L.id}/sheet/chars`, { data: { text: '風景很好。' } });
  const r = await page.request.post(`${API}/letters/${L.id}/trip`);
  expect(r.ok()).toBe(true);
  await page.goto('/post');
  await expect(page.locator('.ct-stage')).toBeVisible();
  return L.id as string;
}

test.afterAll(async ({ request }) => {
  await request.post(`${API}/dev/clock`, { data: { reset: true } });
});

// 同一個流程跑兩次：一般，以及系統設定「減少動態效果」（動畫全部跳過，流程與資料要一樣）
for (const reduced of [false, true]) {
test.describe(reduced ? '減少動態效果' : '一般', () => {
test.use({ reducedMotion: reduced ? 'reduce' : 'no-preference' });
test('寫信 → 郵局 → 寄出 → 快轉 → 收信開信', async ({ page }) => {
  page.on('pageerror', (e) => console.log('pageerror', e.message));
  page.on('response', async (r) => { if (r.status() >= 400 && r.url().includes('/api/') && !r.url().endsWith('/me')) console.log('HTTP', r.status(), r.url(), await r.text().catch(() => '')); });
  page.on('console', (m) => { if (m.type() === 'error') console.log('console', m.text()); });
  // 每次用新的帳號，測試可以重跑（後端沿用同一個 PGlite 也不互相干擾）
  const stamp = Date.now().toString(36);
  const bad: string[] = [];
  page.on('response', (r) => { if (r.status() === 400) bad.push(r.url()); });
  const me = `e2e-${stamp}@example.com`;
  const to = `r-${stamp}@example.org`;
  await login(page, me);

  /* ---------- 書桌：打字只追加，退格與復原沒有用 ---------- */
  await expect(page.locator('#pw .paper')).toBeVisible();
  const typed = 'Slow mail.';
  const before = await page.locator('#pw .type-layer .c').count();
  await page.locator('#pw .paper').click();
  await page.keyboard.type(typed);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Control+z');
  // 空白也是一個字
  await expect(page.locator('#pw .type-layer .c')).toHaveCount(before + typed.length);
  await expect
    .poll(async () => {
      const r = await (await page.request.get(`${API}/letters?status=drafting`)).json();
      return r.letters.map((l: { sheet: { chars: { c: string }[] } }) => l.sheet.chars.map((c) => c.c).join('')).join('|');
    })
    .toContain(typed);

  /* ---------- 郵局：寫完直接到櫃台（沒有選地點、交通方式、倒數了） ---------- */
  await page.getByRole('button', { name: '裝進信封 →' }).click();
  await page.waitForURL('**/post');
  await expect(page.locator('.nd-counter')).toBeVisible();
  await expect(page.locator('.place')).toHaveCount(0);
  await expect(page.locator('#cd')).toHaveCount(0);

  /* ---------- 櫃台：選信封 → 看信 → 裝進信封 → 填地址 → 貼郵票、蓋郵戳 → 拖進郵筒 ---------- */
  const stage = page.locator('.ct-stage');
  await expect(stage).toHaveAttribute('data-step', 'choose');
  // 信封一定要自己選：還沒選就按對鉤，停在原地
  await page.locator('[data-pick="env:kraft"]').click();
  await expect(stage).toHaveAttribute('data-step', 'read');
  await expect(page.locator('.ct-read')).toContainText('Slow');
  await page.locator('.ct-ok').click(); // 裝進信封
  await expect(stage).toHaveAttribute('data-step', 'addr', { timeout: 30_000 });
  // 點信封：打開填寄件人、收件人的視窗
  await page.locator('#ctEnv').click();
  await fillAddress(page, to);
  await expect(stage).toHaveAttribute('data-step', 'post');
  await expect(page.locator('.ct-dlg')).toHaveCount(0); // 確認完視窗自己收起來

  // 直接從收納架上把六分郵票拖到信封右上角
  // 封口動畫還沒播完（不到一秒）時郵票先不給貼，跟人一樣再拖一次
  await expect(async () => {
    const env = (await page.locator('#ctEnv .envf').boundingBox())!;
    const st = (await page.locator('[data-pick="stamp:s6"]').boundingBox())!;
    await drag(page, { x: st.x + st.width / 2, y: st.y + st.height / 2 }, { x: env.x + env.width * 0.85, y: env.y + env.height * 0.3 });
    await expect(page.locator('#ctEnv .ev-stamp')).toBeVisible({ timeout: 1500 });
  }).toPass();
  // 郵戳沒蓋：按對鉤會補蓋
  await page.locator('.ct-ok').click();
  await expect(page.locator('#ctEnv .ev-pm')).toBeVisible();
  // 對照後端：放進去了、封好了；信封、郵票是剛才選的；摺信的資料不再回傳
  const drafting = (await (await page.request.get('/api/letters?status=drafting')).json()).letters as { id: string }[];
  const ct = await (await page.request.get('/api/letters/' + drafting[0]!.id + '/counter')).json();
  expect(['folds' in ct, ct.inserted, ct.sealed, ct.env, ct.stamp, !!ct.pmPos]).toEqual([false, true, true, 'kraft', 's6', true]);

  // 投郵筒：真人常抓著信封邊緣、把手指放到郵筒身上（不一定對準投信口），這樣也要投得進去
  const box = (await page.locator('#ctBox .pbx').boundingBox())!;
  const ev = (await page.locator('#ctEnv').boundingBox())!;
  await drag(page, { x: ev.x + 24, y: ev.y + ev.height / 2 }, { x: box.x + box.width / 2, y: box.y + box.height * 0.7 }, 20);
  await expect(page.locator('.scene')).toHaveCount(0);
  await page.waitForURL(/\/track\/RR\d{9}SS/, { timeout: 30_000 });
  const no = page.url().split('/').pop()!;
  await expect(page.locator('.detail .chip').first()).toHaveText('運送中');

  /* ---------- 快轉到送達 ---------- */
  for (let i = 0; i < 4; i++) {
    await fastForward(page, '+7 天');
    const s = await (await page.request.get(`${API}/shipments/${no}`)).json();
    if (s.state === 'waiting') break;
  }
  await page.reload();
  await expect(page.locator('.detail .chip').first()).toHaveText('已送達・未簽收');
  await expect(page.locator('.calc')).toContainText('基礎時間');

  /* ---------- 收件人：開信 ---------- */
  await page.locator('#signBtn').click();
  await page.waitForURL(/\/r\//);
  await expect(page.locator('.rv-head')).toContainText('阿哲寄來的信');
  // D-030：打開連結不算簽收，要按「收下」
  await page.locator('#rvTake').click();
  await expect(page.locator('#rvFlip')).toHaveCount(0); // 信封不翻面
  // 沒有開信刀、手撕、倒出來、攤開了：按「打開信封」就看得到信
  await expect(page.locator('#rvTool')).toHaveCount(0);
  await page.getByRole('button', { name: '打開信封' }).click();
  await expect(page.locator('#rvLetter .type-layer')).toContainText(typed);
  // 摺痕只用組員畫的底圖，沒有程式算的摺痕線
  await expect(page.locator('#rvLetter .crease-art')).toHaveCount(1);
  await expect(page.locator('#rvLetter .crease-h')).toHaveCount(0);
  // 打開信封，信就自動收進抽屜，沒有「收進抽屜」「去抽屜」按鈕
  await expect(page.getByRole('button', { name: '收進抽屜' })).toHaveCount(0);
  await expect(page.locator('#rvDrawer')).toHaveCount(0);
  const recv = `${API}/r/${page.url().split('/r/')[1]}`;
  await expect.poll(async () => (await (await page.request.get(recv)).json()).recv.collected).toBe(true);
  await page.goto('/drawer');
  await expect(page.locator('.nd-drawer-loading')).toHaveCount(0);
  await page.screenshot({ path: 'test-results/drawer.png' });
  await page.goBack();

  expect(bad).toEqual([]); // 換頁途中不會拿下一頁的網址去查信

  // 寄件人的追蹤頁：已簽收
  await page.goto('/track/' + no);
  await expect(page.locator('.detail .chip').first()).toHaveText('已簽收');
});
});
}

test('硫酸紙信封：不貼郵票，壓了火漆才投得進去', async ({ page }) => {
  const stamp = Date.now().toString(36);
  await login(page, `wax-${stamp}@example.com`);
  await atCounter(page, 'letter');
  const stage = page.locator('.ct-stage');
  await page.locator('[data-pick="env:wax"]').click();
  await page.locator('.ct-ok').click();
  await expect(stage).toHaveAttribute('data-step', 'addr', { timeout: 30_000 });
  await page.locator('#ctEnv').click();
  await fillAddress(page, `rw-${stamp}@example.org`);
  await expect(stage).toHaveAttribute('data-step', 'post');
  await expect(page.locator('[data-pick^="stamp:"]')).toHaveCount(0);
  await page.locator('.ct-ok').click(); // 壓火漆
  await expect(page.locator('#ctEnv .ev-waxseal')).toBeVisible({ timeout: 30_000 });
  await page.screenshot({ path: 'test-results/counter-wax.png' });
  await expect(page.locator('.ct-ok')).toHaveAttribute('aria-label', '投進郵筒');
  await page.locator('.ct-ok').click();
  await page.waitForURL(/\/track\/RR\d{9}SS/, { timeout: 30_000 });
});

for (const [side, want] of [['這面', 'front'], ['另一面', 'back']] as const)
  test(`明信片：地址寫在${side}，寄得出去`, async ({ page }) => {
    const stamp = Date.now().toString(36);
    await login(page, `card-${want}-${stamp}@example.com`);
    const id = await atCounter(page, 'postcard');
    const stage = page.locator('.ct-stage');
    await expect(stage).toHaveAttribute('data-step', 'addr');
    // 像人一樣點在卡片中央
    await expect(page.locator('#ctEnv .cf-frame')).toBeVisible();
    const card = (await page.locator('#ctEnv .cf-frame').boundingBox())!;
    await page.mouse.click(card.x + card.width / 2, card.y + card.height / 2);
    await fillAddress(page, `rc-${stamp}@example.org`, side);
    await expect(stage).toHaveAttribute('data-step', 'post');
    expect((await (await page.request.get(`${API}/letters/${id}/counter`)).json()).cardSide).toBe(want);
    await page.locator('.ct-ok').click(); // 貼郵票、蓋郵戳
    await expect(page.locator('#ctEnv .ev-pm')).toBeVisible();
    await page.screenshot({ path: `test-results/counter-card-${want}.png` });
    await expect(page.locator('.ct-ok')).toHaveAttribute('aria-label', '投進郵筒');
    await page.locator('.ct-ok').click();
    await page.waitForURL(/\/track\/RR\d{9}SS/, { timeout: 30_000 });
  });
