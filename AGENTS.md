# 給 AI 助手（Codex 等）的說明

這個專案的規則寫在 [CLAUDE.md](CLAUDE.md)，請先讀完再動手；這裡只補上最常用到的事。

## 一定要遵守

- 文件、註解、commit 訊息、跟人溝通一律用**繁體中文**；程式碼識別字用英文。
- 「落子無悔」是產品核心：書寫區不能加復原、刪除文字、橡皮擦、複製貼上（例外見 CLAUDE.md 的 D-073）。
- 時間相關的邏輯（發車、上下班、假日、送達、提醒、退信）只放後端，前端只顯示結果。
- 產品與技術取捨由產品負責人決定；不確定就先問，不要自己拍板。決定寫進 [docs/decisions.md](docs/decisions.md)。
- 不要直接改 `launch` 分支：**開一個新分支、推上去、開 Pull Request**，由負責人看過再合併。
- 不要提交密碼、金鑰、個人信箱；不要動 `deploy/` 底下的部署設定。

## 在自己電腦上開起來

需要 Node.js 24 以上，不需要 Docker、不需要另外裝資料庫。

```bash
npm install
npm run dev:all:pglite   # 前端 http://localhost:5173 ，後端 http://localhost:3000
```

登入信不會真的寄出，開 http://localhost:3000/dev/outbox 看登入連結。

改完之後跑：

```bash
npm run typecheck
npm test
```

## 美術（手繪版）改哪裡

- 圖檔放在 `apps/web/public/newart/`。
- **位置表**：`apps/web/src/newdesk/assets.json`。每張圖一筆 `{x, y, w, h}`，單位是整個畫面 **2717 × 1698** 的座標（跟原始畫布一樣）。圖要先裁成有畫的範圍再放進來，位置填裁切後左上角在原畫布上的座標。
- 各頁的程式與樣式：
  - 封面：`apps/web/src/newdesk/Cover.tsx`
  - 書桌：`apps/web/src/newdesk/Desk.tsx`、`desk.css`
  - 櫃台（裝信、貼郵票、郵筒）：`apps/web/src/pages/Counter.tsx`，樣式在 `apps/web/src/styles/skin-slow.css` 最後一段
  - 抽屜：`apps/web/src/newdesk/Drawer.tsx`
  - 收信：`apps/web/src/pages/Receive.tsx`
- 櫃台桌面上可以點的信封、郵票位置寫在 `Counter.tsx` 的 `STAGE_PICKS`，是從背景圖上量的；背景圖換了要重量。
- 圖示大小用 CSS 變數 `--nd-u`（原始座標 1 個單位在螢幕上的長度），不要寫死像素。

## 上線

正式版跑在負責人的電腦上，合併之後由負責人重新打包部署；自己這邊不用、也不能部署。
