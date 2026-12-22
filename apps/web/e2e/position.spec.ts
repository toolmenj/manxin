/**
 * 自選書寫位置（2026-10-21）：點紙上的格子、方向鍵移動打字頭，字打在選的那一行；
 * 明信片整張都能寫，打字與手寫都一樣。移動不是刪改：退格照樣刪不掉字。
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

type Sheet = { chars: { c: string; p?: [number, number] }[]; strokes: { pts: number[][] }[]; cursor?: [number, number] | null };

async function serverSheet(page: Page): Promise<Sheet> {
  const r = await (await page.request.get(`${API}/letters?status=drafting`)).json();
  return r.letters[0].sheet;
}

const placed = (s: Sheet) => s.chars.filter((c) => c.p).map((c) => `${c.c}@${c.p![0]},${c.p![1]}`);

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => console.log('pageerror', e.message));
});

test('移到某一行寫字：點第 6 行、方向鍵往下，字落在選的位置；退格刪不掉', async ({ page }) => {
  await login(page, `pos-${Date.now().toString(36)}@example.com`);
  await expect(page.locator('#pw .paper')).toBeVisible();
  await page.locator('#styleSel').selectOption('lined');
  await expect(page.locator('#pw .paper[data-style="lined"]')).toBeVisible();

  const tl = page.locator('#pw .type-layer');
  const box = (await tl.boundingBox())!;
  const pwW = await page.locator('#pw').evaluate((e) => e.clientWidth);
  // 組員的橫線紙（圖寬 1698）：行距 61.97、內文寬 1394、一行 27 字（D-061）
  const lh = (61.97 / 1698) * pwW,
    cell = ((1394 / 1698) * pwW) / 27;

  // 點第 6 行（r=5）第 4 格（u=6）
  await page.mouse.click(box.x + cell * 3 + cell / 2, box.y + lh * 5 + lh / 2);
  await expect(page.locator('#pw .gl[data-r="5"] #caret')).toHaveCount(1);
  await page.keyboard.type('慢信');
  await expect(page.locator('#pw .gl[data-r="5"] .c')).toHaveCount(2);

  // 方向鍵往下一行，再打一個字；退格、Delete、Ctrl+Z 都沒用
  await page.keyboard.press('ArrowDown');
  await page.keyboard.type('A');
  for (const k of ['Backspace', 'Delete', 'Control+z']) await page.keyboard.press(k);
  await expect.poll(async () => placed(await serverSheet(page))).toEqual(['慢@5,6', '信@5,8', 'A@6,10']);

  // 畫面上：「慢」就在第 6 條橫線那一行
  const mb = (await page.locator('#pw .gl[data-r="5"] .c').first().boundingBox())!;
  expect(Math.abs(mb.y - (box.y + lh * 5))).toBeLessThan(lh / 2);
  expect(Math.abs(mb.x - (box.x + cell * 3))).toBeLessThan(cell / 2);

  // 點在已經有字的格子（「慢」）上：不疊打，打字頭跳到同一行下一個空格
  await page.mouse.click(mb.x + mb.width / 2, mb.y + mb.height / 2);
  await page.keyboard.type('！');
  await expect.poll(async () => placed(await serverSheet(page))).toEqual(['慢@5,6', '信@5,8', 'A@6,10', '！@5,10']);
  await expect(page.locator('#pw .type-layer .c')).toHaveCount(4);

  await page.locator('#pw .paper').screenshot({ path: 'test-results/position-lined.png' });
  // 重新整理：字還在原來的位置
  await page.reload();
  await expect(page.locator('#pw .gl[data-r="5"] .c')).toHaveCount(3);
  await expect(page.locator('#pw .gl[data-r="6"] .c')).toHaveCount(1);
});

test('明信片整張都能寫：右半邊點得到、寫到行尾自動換行、手寫也畫得過去，都不會跑出卡片', async ({ page }) => {
  await login(page, `pc-${Date.now().toString(36)}@example.com`);
  await expect(page.locator('#pw .paper')).toBeVisible();
  await page.locator('#kindSeg button[data-v="postcard"]').click();
  await expect(page.locator('#pw .paper[data-kind="postcard"]')).toBeVisible();
  const tb = (await page.locator('#pw .type-layer').boundingBox())!;
  const card = (await page.locator('#pw .paper').boundingBox())!;

  // 點第一行最後一格（在右半邊），一路打下去：到行尾就換到下一行
  await page.mouse.click(card.x + card.width * (0.05 + (0.9 * 34.3) / 36), tb.y + 5);
  await page.keyboard.type('從前慢');
  await expect.poll(async () => placed(await serverSheet(page))).toEqual(['從@0,34', '前@1,0', '慢@1,2']);
  const cs = await page.locator('#pw .type-layer .c').evaluateAll((es) => es.map((e) => e.getBoundingClientRect().toJSON() as DOMRect));
  expect(cs[0]!.x).toBeGreaterThan(card.x + card.width / 2);
  for (const r of cs) expect(r.right).toBeLessThanOrEqual(card.x + card.width + 1);

  // 手寫：從左畫到右半邊，整段都在
  await page.locator('#modeSeg button[data-v="hand"]').click();
  await expect(page.locator('#pw .paper.hand')).toBeVisible();
  const y = card.y + card.height * 0.7;
  await page.mouse.move(tb.x + 20, y);
  await page.mouse.down();
  await page.mouse.move(card.x + card.width * 0.85, y, { steps: 20 });
  await page.mouse.up();
  await expect.poll(async () => Math.max(0, ...(await serverSheet(page)).strokes.flatMap((s) => s.pts.map(([x]) => x!)))).toBeGreaterThan(0.7);
});
