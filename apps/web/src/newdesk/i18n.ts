/**
 * 新封面與新書桌的四種語言（簡中、繁中、英、日）。語言記在這個瀏覽器（localStorage 的 slow-lang）。
 * 舊頁面（櫃台、追蹤、收信清單、帳號、抽屜…）的文案用 T('繁體原文') 查 phrases.ts，沒有翻譯的就照原文（繁體）顯示。
 */
import { createElement, Fragment, useSyncExternalStore, type ReactNode } from 'react';
import { PHRASES } from './phrases.ts';

export type Lang = 'zh-CN' | 'zh-TW' | 'en' | 'ja';
export const LANGS: [Lang, string][] = [
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['en', 'English'],
  ['ja', '日本語'],
];
const ORDER: Lang[] = ['zh-CN', 'zh-TW', 'en', 'ja'];

const rows: Record<string, [string, string, string, string]> = {
  finish: ['写完', '寫完', 'Done', '書き終える'],
  more: ['更多', '更多', 'More', 'その他'],
  font: ['字体', '字型', 'Font', '書体'],
  color: ['颜色', '顏色', 'Color', '色'],
  song: ['宋体', '宋體', 'Songti', '明朝体'],
  hei: ['黑体', '黑體', 'Heiti', 'ゴシック体'],
  kai: ['楷体', '楷體', 'Kaiti', '楷書体'],
  reference: ['参考', '參考', 'Reference', '参照'],
  fullscreen: ['全屏', '全螢幕', 'Full screen', '全画面'],
  exitFullscreen: ['退出全屏', '退出全螢幕', 'Exit full screen', '全画面を終了'],
  customPaper: ['自定义纸张', '自訂紙張', 'Custom paper', '用紙をアップロード'],
  fontError: ['无法读取这个字体文件', '無法讀取這個字型檔案', 'Cannot read this font file', 'このフォントファイルを読み込めません'],
  replaceConfirm: ['换新纸重写？这张会移到「参考」。', '換新紙重寫？這張會移到「參考」。', 'Start a new sheet? This one moves to Reference.', '新しい用紙で書き直しますか？この用紙は「参照」に移ります。'],
  write: ['写信', '寫信', 'Write', '手紙を書く'],
  drawer: ['抽屉', '抽屜', 'Drawer', '引き出し'],
  settings: ['设置', '設定', 'Settings', '設定'],
  language: ['语言', '語言', 'Language', '言語'],
  music: ['音乐', '音樂', 'Music', '音楽'],
  sound: ['音效', '音效', 'Sound effects', '効果音'],
  close: ['关闭', '關閉', 'Close', '閉じる'],
  minimize: ['收起', '收起', 'Minimize', 'しまう'],
  discardRef: ['收进抽屉', '收進抽屜', 'Put in drawer', '引き出しにしまう'],
  discardedRef: ['已收进抽屉。', '已收進抽屜。', 'Put in the drawer.', '引き出しにしまいました。'],
  back: ['封面', '封面', 'Cover', '表紙'],
  mode: ['模式', '模式', 'Mode', 'モード'],
  editable: ['可编辑', '可編輯', 'Editable', '編集可能'],
  permanent: ['落子无悔', '落子無悔', 'Permanent ink', '書き直し不可'],
  penEdit: ['笔迹可修改、可删除', '筆跡可修改、可刪除', 'Strokes can be edited or erased', '筆跡は編集・削除できます'],
  penLock: ['笔迹留着，只能涂改', '筆跡留著，只能塗改', 'Strokes stay; cross out to correct', '筆跡は残り、取り消し線で訂正します'],
  keyboard: ['切换键盘', '切換鍵盤', 'Use keyboard', 'キーボードに切り替え'],
  handwriting: ['切换手写', '切換手寫', 'Use pen', '手書きに切り替え'],
  chooseMode: ['先选模式：可编辑，或落子无悔', '先選模式：可編輯，或落子無悔', 'Pick a mode first: Editable or Permanent ink', '先にモードを選びます：編集可能、または書き直し不可'],
  keyEdit: ['文字可修改、可删除', '文字可修改、可刪除', 'Text can be edited or deleted', '文字は編集・削除できます'],
  keyLock: ['文字留着，只能划线涂改', '文字留著，只能劃線塗改', 'Text stays; strike through to correct', '文字は残り、取り消し線で訂正します'],
  paper: ['信纸', '信紙', 'Letter paper', '便箋'],
  postcard: ['明信片', '明信片', 'Postcard', 'はがき'],
  paperChoice: ['更换纸张', '更換紙張', 'Change paper', '用紙を変える'],
  upload: ['上传', '上傳', 'Upload', 'アップロード'],
  attach: ['附件', '附件', 'Attachments', '添付ファイル'],
  transcribe: ['誊写', '謄寫', 'Transcribe', '清書'],
  transcribeGuide: ['换新纸重写，这张移到「参考」', '換新紙重寫，這張移到「參考」', 'New sheet; this one moves to Reference', '新しい用紙へ。この用紙は参照へ'],
  strike: ['划线涂改', '劃線塗改', 'Strike through', '取り消し線'],
  confirm: ['确认', '確認', 'Confirm', '確認'],
  cancel: ['取消', '取消', 'Cancel', 'キャンセル'],
  empty: ['还没有信', '還沒有信', 'No letters yet', '手紙はまだありません'],
  saveError: ['浏览器空间不足，没能保存。', '瀏覽器空間不足，沒能儲存。', 'Browser storage is full. Not saved.', 'ブラウザの容量が足りず、保存できませんでした。'],
  modeLocked: ['这张写完了，不能再改。', '這張寫完了，不能再改。', 'This sheet is done. It can’t be edited.', 'この用紙は書き終えたため、編集できません。'],
  pickTool: ['选键盘或笔，开始写', '選鍵盤或筆，開始寫', 'Pick the keyboard or a pen to start', 'キーボードかペンを選んで書き始めます'],
  erase: ['擦除笔迹', '擦除筆跡', 'Erase strokes', '筆跡を消す'],
  // 以下是接上網站之後加的（通往其他頁面、登入、抽屜）
  inbox: ['收信', '收信', 'Inbox', '受信'],
  track: ['追踪', '追蹤', 'Tracking', '追跡'],
  postOffice: ['邮局', '郵局', 'Post office', '郵便局'],
  collection: ['收藏', '收藏', 'Collection', 'コレクション'],
  grave: ['字纸冢', '字紙冢', 'Paper archive', '紙の保管箱'],
  admin: ['管理', '管理', 'Admin', '管理'],
  login: ['登录', '登入', 'Sign in', 'ログイン'],
  logout: ['登出', '登出', 'Sign out', 'ログアウト'],
  account: ['账号', '帳號', 'Account', 'アカウント'],
  loginFirst: ['登录后才能打开抽屉。', '登入後才能打開抽屜。', 'Sign in to open the drawer.', 'ログインすると引き出しを開けます。'],
  drawerNote: ['暂不寄的信放在这里。', '暫不寄的信放在這裡。', 'Letters you are not sending yet are kept here.', 'まだ出さない手紙はここに置かれます。'],
  loading: ['读取中…', '讀取中…', 'Loading…', '読み込み中…'],
  loadError: ['读不到，等一下再试。', '讀不到，等一下再試。', 'Could not load. Try again later.', '読み込めませんでした。'],
  someone: ['某个人', '某個人', 'someone', 'だれか'],
  // 登入頁
  loginTitle: ['用电子邮箱登录', '用信箱登入', 'Sign in with email', 'メールでログイン'],
  loginIntro: ['不用密码。登录链接会寄到你的邮箱。', '不用密碼。登入連結會寄到你的信箱。', 'No password. A sign-in link goes to your email.', 'パスワードは不要です。ログイン用のリンクをメールで送ります。'],
  loginKeep: ['刚写的信会保留。', '剛寫的信會保留。', 'The letter you just wrote is kept.', '書いた手紙は残ります。'],
  emailLabel: ['电子邮箱', '電子信箱', 'Email', 'メールアドレス'],
  sendLink: ['寄登录信', '寄登入信', 'Send sign-in link', 'ログインメールを送る'],
  loginSentA: ['登录链接已寄到', '登入連結已寄到', 'Sign-in link sent to ', 'ログイン用のリンクを'],
  loginSentB: ['。15 分钟内有效，只能用一次。', '。15 分鐘內有效，只能用一次。', '. Valid for 15 minutes, one use.', 'に送りました。15 分以内・1 回限り有効です。'],
  otherEmail: ['换一个邮箱', '換一個信箱', 'Use another email', '別のメールアドレスにする'],
  loginPress: ['点下面的按钮登录。', '點下面的按鈕登入。', 'Tap the button below to sign in.', '下のボタンを押してログインします。'],
  loginGo: ['登录', '登入', 'Sign in', 'ログイン'],
  loginBusy: ['登录中…', '登入中…', 'Signing in…', 'ログイン中…'],
  loginDone: ['已经登录了', '已經登入了', 'You are signed in', 'ログイン済みです'],
  loggedIn: ['登录了。', '登入了。', 'Signed in.', 'ログインしました。'],
  toDesk: ['去书桌', '去書桌', 'Go to the desk', '机へ'],
  badEmail: ['邮箱要写成 name@example.com 这样。', '信箱要寫成 name@example.com 這樣。', 'Enter an email like name@example.com.', 'name@example.com の形式で入力してください。'],
  badToken: ['登录链接失效了（15 分钟内有效，限用一次）。重新寄一封。', '登入連結失效了（15 分鐘內有效，限用一次）。重新寄一封。', 'This sign-in link has expired or was already used. Send a new one.', 'このログインリンクは期限切れか使用済みです。もう一度送ってください。'],
  loginAgain: ['再寄一次', '再寄一次', 'Send again', 'もう一度送る'],
  agreeA: ['登录即表示你同意', '登入即表示你同意', 'By signing in you agree to the ', 'ログインすると'],
  terms: ['使用条款', '使用條款', 'Terms of Use', '利用規約'],
  agreeB: ['与', '與', ' and the ', 'と'],
  privacy: ['隐私权政策', '隱私權政策', 'Privacy Policy', 'プライバシーポリシー'],
  agreeC: ['。', '。', '.', 'に同意したことになります。'],
  devNoMail: ['开发环境不会真的寄信。', '開發環境不會真的寄信。', 'The development server does not really send email.', '開発環境では実際にはメールを送りません。'],
  openMailbox: ['打开本机邮箱', '打開本機信箱', 'Open the local mailbox', 'ローカルのメールボックスを開く'],
  // 新書桌
  finishConfirm: ['写完了？\n可编辑的内容会定稿，不能再改。', '寫完了？\n可編輯的內容會定稿，不能再改。', 'Done writing?\nEditable text becomes final.', '書き終えますか？\n編集可能な内容は確定し、変更できなくなります。'],
  emptySheet: ['这张还是空的。', '這張還是空的。', 'This sheet is still empty.', 'この用紙はまだ空です。'],
  paperLocked: ['已经写过字，不能换纸。要换，先誊写。', '已經寫過字，不能換紙。要換，先謄寫。', 'This sheet has writing on it. To change paper, transcribe first.', '書き始めた用紙は変更できません。変えるには先に清書してください。'],
  sheetFull: ['这张写满了。', '這張寫滿了。', 'This sheet is full.', 'この用紙はいっぱいです。'],
  lineFull: ['这行满了，换一行。', '這行滿了，換一行。', 'This line is full. Use another line.', 'この行はいっぱいです。別の行に書いてください。'],
  postcardRight: ['右半边留给地址和邮票，字写在左半边。', '右半邊留給地址和郵票，字寫在左半邊。', 'The right half is for the address and stamp. Write on the left.', '右半分は宛名と切手用です。本文は左半分に書いてください。'],
  delete: ['删除', '刪除', 'Delete', '削除'],
  working: ['保存中…', '儲存中…', 'Saving…', '保存中…'],
  retrying: ['网络不通。字还在，连上后自动送出。', '網路不通。字還在，連上後自動送出。', 'No connection. Your writing is kept and sends when you are back online.', 'ネットワークに接続できません。内容は残り、接続後に送信されます。'],
  imageOnly: ['只能放图片。', '只能放圖片。', 'Images only.', '画像のみ添付できます。'],
  deskError: ['书桌打不开，等一下再试。', '書桌打不開，等一下再試。', 'The desk could not be opened. Try again later.', '机を開けませんでした。'],
  retry: ['再试一次', '再試一次', 'Try again', '再試行'],
  noDelete: ['落子无悔：不能删，不能撤销。', '落子無悔：不能刪，不能撤銷。', 'No take-backs: no deleting, no undoing.', '書き直し不可：削除も取り消しもできません。'],
  noPaste: ['不能粘贴。', '不能貼上。', 'Pasting is not allowed.', '貼り付けはできません。'],
  noCopy: ['不能复制。', '不能複製。', 'Copying is not allowed.', 'コピーはできません。'],
  to: ['给', '給', 'To', '宛先'],
};

const KEY = 'slow-lang';
const read = (): Lang => {
  try {
    const v = localStorage.getItem(KEY) as Lang | null;
    if (v && ORDER.includes(v)) return v;
  } catch {
    /* 讀不到就用預設 */
  }
  return 'zh-TW';
};

let lang: Lang = read();
const subs = new Set<() => void>();

export const getLang = (): Lang => lang;
export function setLang(v: Lang): void {
  lang = v;
  try {
    localStorage.setItem(KEY, v);
  } catch {
    /* 記不住也沒關係 */
  }
  subs.forEach((f) => f());
}
export const tr = (k: string, l: Lang = lang): string => rows[k]?.[ORDER.indexOf(l)] || k;

/** 目前語言與翻譯函式；語言一換，用到的元件會重畫 */
export function useLang(): { lang: Lang; t: (k: string) => string } {
  const l = useSyncExternalStore(
    (f) => (subs.add(f), () => subs.delete(f)),
    () => lang,
  );
  return { lang: l, t: (k: string) => tr(k, l) };
}

/* ---------- 舊頁面的文案：以繁體原文當 key，查 phrases.ts（簡中、英、日） ---------- */
const COL: Partial<Record<Lang, 0 | 1 | 2>> = { 'zh-CN': 0, en: 1, ja: 2 };
const missed: Set<string> = new Set();
(globalThis as { __i18nMiss?: Set<string> }).__i18nMiss = missed;
/** 繁體原文 → 目前語言。繁體模式、或查不到翻譯，就回原文（查不到的記在 globalThis.__i18nMiss，方便找漏） */
export function T(zhTW: string, l: Lang = lang): string {
  const c = COL[l];
  if (c === undefined) return zhTW;
  const r = PHRASES[zhTW];
  if (!r || !r[c]) {
    if (/[\u4e00-\u9fff]/.test(zhTW)) missed.add(zhTW);
    return zhTW;
  }
  return r[c];
}
/** 文案裡有 {x} 這種空位的：T 之後把空位換成實際的字 */
export const TT = (zhTW: string, vars: Record<string, string | number>): string => T(zhTW).replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
/** 同上，但空位可以放元件（例如粗體的名字）；回傳可直接放進 JSX */
export function Tn(zhTW: string, vars: Record<string, ReactNode>): ReactNode[] {
  return T(zhTW)
    .split(/(\{\w+\})/)
    .map((p, i) => {
      const m = /^\{(\w+)\}$/.exec(p);
      return m ? createElement(Fragment, { key: i }, vars[m[1]!]) : p;
    });
}
/** 把幾個詞接成一串：中日文用頓號，英文用逗號 */
export const joinList = (a: string[]): string => a.join(lang === 'en' ? ', ' : '、');

/** 伺服器傳來的訊息（繁體）：先照原文查；有數字的幾種再用句型換 */
export function TM(m: string): string {
  if (PHRASES[m]) return T(m);
  let r = /^(一封信最多|字型最多存) (\d+) 個(檔案)?$/.exec(m);
  if (r) return T(r[1] === '一封信最多' ? '一封信最多 {x} 個檔案' : '字型最多存 {x} 個').replace('{x}', r[2]!);
  r = /^慢慢來。一天最多寄 (\d+) 封信，明天再來吧。$/.exec(m);
  if (r) return TT('一天最多寄 {x} 封。明天再來。', { x: r[1]! });
  r = /^還不能寄：(.+)。$/.exec(m);
  if (r) return TT('還不能寄：{x}。', { x: joinList(r[1]!.split('、').map((x) => T(x))) });
  return T(m);
}

/** 引擎、伺服器寫在物流紀錄裡的文字（地名＋固定字尾、帶數字的句子）：照句型換成目前語言，換不到的照原文 */
const EV: [RegExp, string][] = [
  [/^(.+) 郵件處理中心$/, '{x} 郵件處理中心'],
  [/^(.+) 郵局 投遞股$/, '{x} 郵局 投遞股'],
  [/^(.+) 社區郵局$/, '{x} 社區郵局'],
  [/^搭 (\d+:\d+) 班次發車$/, '搭 {x} 班次發車'],
  [/^(降[雨雪])，路況延誤約 (\d+) 小時$/, ''],
  [/^送達 (\d+) 小時無人簽收，已寄提醒信給寄件人$/, '送達 {x} 小時無人簽收，已寄提醒信給寄件人'],
  [/^送達 (\d+) 小時無人簽收，已再寄提醒信給寄件人（最後一次可改信箱）$/, '送達 {x} 小時無人簽收，已再寄提醒信給寄件人（最後一次可改信箱）'],
  [/^30 天無人簽收，已退回寄件人信箱（(.+)）$/, '30 天無人簽收，已退回寄件人信箱（{x}）'],
];
export function TE(s: string): string {
  if (!s || PHRASES[s]) return T(s);
  for (const [re, key] of EV) {
    const m = re.exec(s);
    if (!m) continue;
    if (!key) return TT(m[1] + '，路況延誤約 {x} 小時', { x: m[2]! });
    return TT(key, { x: key.startsWith('{x} ') ? T(m[1]!) : m[1]! });
  }
  return T(s);
}
