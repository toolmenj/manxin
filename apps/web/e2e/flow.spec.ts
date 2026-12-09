/**
 * 從頭走到尾：登入 → 書桌打字（退格、復原無效）→ 郵局櫃台（不用選地點、不用等）
 * → 櫃台（確認地址、摺信、裝信、封口、貼郵票、投郵筒）→ 追蹤 → 快轉到送達
 * → 收件人開信（翻面、打開信封、收進抽屜）→ 寄件人看到已簽收。
 */
import { expect, test, type Page } from '@playwright/test';

const API = 'http://localhost:5173/api';

async function login(page: Page, email: string) {
  await page.goto('/login');
  await page.getByLabel('電子信箱').fill(email);
  await page.getByRole('button', { name: '寄登入信' }).click();
  await expect(page.getByText('登入信寄到')).toBeVisible();
  const r = await (await page.request.get(`${API}/dev/outbox?to=${encodeURIComponent(email)}`)).json();
  const token = r.mails.find((m: { meta: { kind: string } }) => m.meta.kind === 'login').meta.token;
  await page.goto('/login?token=' + token);
  // D-030：登入連結要按一下才登入（郵件掃描器打開連結不會把它用掉）
  await page.getByRole('button', { name: '登入如今也慢' }).click();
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
  await expect(page.locator('.ct-head')).toContainText('櫃台');
  await expect(page.locator('.place')).toHaveCount(0);
  await expect(page.locator('#cd')).toHaveCount(0);

  /* ---------- 櫃台 ---------- */
  // 手繪版桌上只有圖：沒填資料之前，後面的步驟都不能做（點信紙想裝信，會先跳出填寫視窗）
  await page.locator('[data-pick="paper"]').click();
  await expect(page.locator('#toast')).toContainText('先填好寄件人和收件人');
  await expect(page.locator('.ct-dlg')).toBeVisible();
  await page.locator('.ct-dlg-x').click();
  await expect(page.locator('.ct-dlg')).toHaveCount(0);
  // 點信封：打開填寄件人、收件人的視窗
  await page.locator('#ctEnv').click();
  await page.locator('input[data-k="fromName"]').fill('阿哲');
  await page.locator('input[data-k="fromAddr"]').fill('臺北市大安區');
  await page.locator('input[data-k="toName"]').fill('小雯');
  await page.locator('input[data-k="toEmail"]').fill(to);
  await page.locator('input[data-k="toAddr"]').fill('臺南市東區');
  await page.getByRole('button', { name: '確認地址' }).click();
  await page.getByRole('button', { name: '地址沒錯' }).click();
  await expect(page.locator('#steps li').first()).toHaveClass(/ok/);
  await expect(page.locator('.ct-dlg')).toHaveCount(0); // 確認完視窗自己收起來

  // 三個步驟：確認地址（做完了）→ 裝進信封 → 拖進郵筒
  await expect(page.locator('#steps li')).toHaveText(['✓ 確認地址', '2 裝進信封', '3 拖進郵筒']);

  // 信封、郵票、郵戳章：點一下換下一種
  await page.evaluate(() => scrollTo(0, 0));
  // 手繪版只有組員畫的兩種信封、五張郵票；一進櫃台是牛皮紙信封和五分郵票
  await expect(page.locator('#envName')).toContainText('牛皮紙信封');
  // 換信封：點收納架上畫的那一種
  for (const [pick, name] of [['env:wax', '半透明信封'], ['env:kraft', '牛皮紙信封']] as const) {
    await page.locator(`[data-pick="${pick}"]`).click();
    await expect(page.locator('#envName')).toContainText(name);
  }
  await expect(page.locator('#trayInfo')).toContainText('郵票：五分');
  // 郵票：點收納架上的那一張就是選它；郵戳章收在櫃子裡，點一下換一種
  await page.locator('[data-pick="stamp:s6"]').click();
  await expect(page.locator('#trayInfo')).toContainText('郵票：六分');
  await expect(page.locator('#trayInfo')).toContainText('郵戳：圓形日戳');
  await page.locator('#shelfPm').click();
  await expect(page.locator('#trayInfo')).toContainText('郵戳：波浪機戳');
  await expect(page.getByText('郵票貼好了。')).toHaveCount(0); // 點一下只是選，沒有貼上去

  // 裝進信封：按一下，放進去、封口（不用自己摺）
  await page.locator('[data-pick="paper"]').click(); // 點收納架上的信紙＝裝進信封
  // 中間的提示（放進去了 → 封好了）一閃就換下一句，不逐句等；等按鈕變成「裝好、封好了」，再對照後端
  await expect(page.locator('#steps li').nth(1)).toHaveClass(/ok/, { timeout: 30_000 });
  await expect(page.getByRole('button', { name: '裝好、封好了' })).toBeDisabled({ timeout: 30_000 });
  // 對照後端：放進去了、封好了；信封、郵票、郵戳是剛才點選的；摺信的資料不再回傳
  const drafting = (await (await page.request.get('/api/letters?status=drafting')).json()).letters as { id: string }[];
  const ct = await (await page.request.get('/api/letters/' + drafting[0]!.id + '/counter')).json();
  expect(['folds' in ct, ct.inserted, ct.sealed, ct.env, ct.stamp, ct.pm]).toEqual([false, true, true, 'kraft', 's6', 'wave']);

  // 貼郵票：拖到信封右上角（等封口翻面的動畫停下來，信封和郵票都在畫面裡）
  await page.evaluate(() => scrollTo(0, 0));
  await expect.poll(async () => (await page.locator('#ctEnv .envf').boundingBox())?.width ?? 0).toBeGreaterThan(200);
  const env = (await page.locator('#ctEnv .envf').boundingBox())!;
  // 直接從收納架上把那張郵票拖到信封上
  const st = (await page.locator('[data-pick="stamp:s6"]').boundingBox())!;
  await drag(page, { x: st.x + st.width / 2, y: st.y + st.height / 2 }, { x: env.x + env.width * 0.85, y: env.y + env.height * 0.3 });
  await expect(page.getByText('郵票貼好了。')).toBeVisible();

  // 投郵筒：把信封拖進投遞口
  await page.evaluate(() => scrollTo(0, 0));
  // 真人常抓著信封邊緣、把手指放到郵筒身上（不一定對準投信口）：這樣也要投得進去
  const box = (await page.locator('#ctBox .pbx').boundingBox())!;
  const ev = (await page.locator('#ctEnv').boundingBox())!;
  await drag(page, { x: ev.x + 24, y: ev.y + ev.height / 2 }, { x: box.x + box.width / 2, y: box.y + box.height * 0.7 }, 20);
  // 信順著黑色投信口滑進去就寄出了；手繪版沒有「郵差來收信」那一段程式畫的過場，直接到追蹤頁
  await expect(page.locator('.scene')).toHaveCount(0);
  await page.waitForURL(/\/track\/RR\d{9}TW/, { timeout: 30_000 });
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
  await page.getByRole('button', { name: '到收件人的信箱看看' }).click();
  await page.waitForURL(/\/r\//);
  await expect(page.locator('.rv-head')).toContainText('阿哲寄來的信');
  // D-030：打開連結不算簽收，要按「收下」
  await page.getByRole('button', { name: '收下這封信' }).click();
  await page.getByRole('button', { name: '翻到背面' }).click();
  await expect(page.locator('#rvEnv .envb')).toBeVisible();
  // 沒有開信刀、手撕、倒出來、攤開了：按「打開信封」就看得到信
  await expect(page.locator('#rvTool')).toHaveCount(0);
  await page.getByRole('button', { name: '打開信封' }).click();
  await expect(page.locator('#rvLetter .type-layer')).toContainText(typed);
  // 摺痕只用組員畫的底圖，沒有程式算的摺痕線
  await expect(page.locator('#rvLetter .crease-art')).toHaveCount(1);
  await expect(page.locator('#rvLetter .crease-h')).toHaveCount(0);
  await page.getByRole('button', { name: '收進抽屜' }).click();
  await expect(page.locator('#toast')).toContainText('收進');

  // 寄件人的追蹤頁：已簽收
  await page.goto('/track/' + no);
  await expect(page.locator('.detail .chip').first()).toHaveText('已簽收');
});
});
}
