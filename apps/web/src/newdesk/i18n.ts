/**
 * 新封面與新書桌的四種語言（簡中、繁中、英、日）。語言記在這個瀏覽器（localStorage 的 slow-lang）。
 * 其他舊頁面目前只有繁體中文。
 */
import { useSyncExternalStore } from 'react';

export type Lang = 'zh-CN' | 'zh-TW' | 'en' | 'ja';
export const LANGS: [Lang, string][] = [
  ['zh-CN', '简体中文'],
  ['zh-TW', '繁體中文'],
  ['en', 'English'],
  ['ja', '日本語'],
];
const ORDER: Lang[] = ['zh-CN', 'zh-TW', 'en', 'ja'];

const rows: Record<string, [string, string, string, string]> = {
  finish: ['结束书写', '結束書寫', 'Finish writing', '書き終える'],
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
  replaceConfirm: [
    '换一张重新写，前一张自动移到「参考」。\n确定换掉这张吗？',
    '換一張重新寫，前一張自動移到「參考」。\n確定換掉這張嗎？',
    'Start on a new sheet. This sheet moves to Reference.\nReplace this sheet?',
    '新しい用紙に書き直します。元の用紙は「参照」に移ります。\nこの用紙を交換しますか？',
  ],
  write: ['写信', '寫信', 'Write', '手紙を書く'],
  drawer: ['抽屉', '抽屜', 'Drawer', '引き出し'],
  settings: ['设置', '設定', 'Settings', '設定'],
  language: ['语言', '語言', 'Language', '言語'],
  music: ['音乐', '音樂', 'Music', '音楽'],
  sound: ['音效', '音效', 'Sound effects', '効果音'],
  close: ['关闭', '關閉', 'Close', '閉じる'],
  back: ['封面', '封面', 'Cover', '表紙'],
  editable: ['可编辑', '可編輯', 'Editable', '編集可能'],
  permanent: ['落子无悔', '落子無悔', 'Permanent ink', '書き直し不可'],
  penEdit: ['可修改、删除笔迹', '可修改、刪除筆跡', 'Edit or erase your strokes', '筆跡の編集・削除ができます'],
  penLock: ['落笔后只能涂改', '落筆後只能塗改', 'Marks stay; cross them out to correct', '書いた跡は残ります。訂正は取り消し線で'],
  keyboard: ['切换键盘', '切換鍵盤', 'Use keyboard', 'キーボードに切り替え'],
  handwriting: ['切换手写', '切換手寫', 'Use pen', '手書きに切り替え'],
  chooseMode: ['请选择可编辑或落子无悔', '請選擇可編輯或落子無悔', 'Choose editable or permanent ink', '編集可能か書き直し不可を選んでください'],
  keyEdit: ['可修改、删除文字', '可修改、刪除文字', 'Edit or delete text', '文字の編集・削除ができます'],
  keyLock: ['文字不可删除，只能划线涂改', '文字不可刪除，只能劃線塗改', 'Text stays; strike through to correct', '文字は削除できません。取り消し線で訂正します'],
  paper: ['信纸', '信紙', 'Letter paper', '便箋'],
  postcard: ['明信片', '明信片', 'Postcard', 'はがき'],
  paperChoice: ['更换纸张', '更換紙張', 'Change paper', '用紙を変える'],
  upload: ['上传', '上傳', 'Upload', 'アップロード'],
  attach: ['附件', '附件', 'Attachments', '添付ファイル'],
  transcribe: ['誊写', '謄寫', 'Transcribe', '清書'],
  transcribeGuide: ['换一张重新写，前一张自动移到「参考」', '換一張重新寫，前一張自動移到「參考」', 'Start on a new sheet; keep this as reference', '新しい用紙へ。元の用紙は参照に保存'],
  strike: ['划线涂改', '劃線塗改', 'Strike through', '取り消し線'],
  confirm: ['确认', '確認', 'Confirm', '確認'],
  cancel: ['取消', '取消', 'Cancel', 'キャンセル'],
  empty: ['暂无信件', '暫無信件', 'No letters yet', '手紙はありません'],
  saveError: ['浏览器空间不足，暂未保存', '瀏覽器空間不足，暫未儲存', 'Browser storage full; not saved', '保存容量不足のため未保存'],
  modeLocked: ['这张信纸已经写定了（完成书写之后不能再改）', '這張信紙已經寫定了（完成書寫之後不能再改）', 'This sheet is final and can no longer be edited', 'この便箋は確定済みのため、編集できません'],
  pickTool: ['先选键盘或笔，就可以开始写', '先選鍵盤或筆，就可以開始寫', 'Pick the keyboard or a pen to start writing', 'キーボードかペンを選ぶと書き始められます'],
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
  loginFirst: ['先用电子邮箱登录，抽屉才会打开。', '先用電子信箱登入，抽屜才會打開。', 'Sign in with your email to open the drawer.', 'メールでログインすると引き出しが開きます。'],
  drawerNote: ['先放着不寄的信在这里。要拿出来或处理，到字纸冢。', '先放著不寄的信在這裡。要拿出來或處理，到字紙冢。', 'Letters you set aside are kept here. Manage them in the paper archive.', '出さずに置いた手紙です。取り出しは紙の保管箱で。'],
  loading: ['读取中…', '讀取中…', 'Loading…', '読み込み中…'],
  loadError: ['读不到，等一下再试。', '讀不到，等一下再試。', 'Could not load. Try again later.', '読み込めませんでした。'],
  someone: ['某个人', '某個人', 'someone', 'だれか'],
  // 登入頁
  loginTitle: ['用电子邮箱登录', '用電子信箱登入', 'Sign in with email', 'メールでログイン'],
  loginIntro: [
    '不用密码。我们寄一封登录信给你，点信里的链接就好。',
    '不用密碼。我們寄一封登入信給你，點信裡的連結就好。',
    'No password. We email you a sign-in link — just open it.',
    'パスワードは不要です。ログイン用のリンクをメールでお送りします。',
  ],
  loginKeep: [
    '刚才写的信会留着：登录后就接到你的账号上，用别的设备点登录信也一样。',
    '剛才寫的信會留著：登入後就接到你的帳號上，用別的裝置點登入信也一樣。',
    'The letter you just wrote is kept. It joins your account when you sign in, even if you open the link on another device.',
    '書いた手紙は残ります。ログインするとアカウントに引き継がれます（別の端末でリンクを開いても同じです）。',
  ],
  emailLabel: ['电子邮箱', '電子信箱', 'Email', 'メールアドレス'],
  sendLink: ['寄登录信', '寄登入信', 'Send sign-in link', 'ログインメールを送る'],
  loginSentA: ['登录信寄到', '登入信寄到', 'We sent a sign-in link to', 'ログインメールを'],
  loginSentB: [
    '了。点信里的链接就能登录（15 分钟内有效，只能用一次）。',
    '了。點信裡的連結就能登入（15 分鐘內有效，只能用一次）。',
    '. Open the link to sign in (valid for 15 minutes, single use).',
    'に送りました。メール内のリンクを開くとログインできます（15 分間有効・1 回限り）。',
  ],
  otherEmail: ['换一个邮箱', '換一個信箱', 'Use another email', '別のメールアドレスにする'],
  loginPress: ['按下面的按钮完成登录。', '按下面的按鈕完成登入。', 'Press the button below to finish signing in.', '下のボタンを押してログインを完了してください。'],
  loginGo: ['登录如今也慢', '登入如今也慢', 'Sign in', 'ログインする'],
  loginBusy: ['登录中…', '登入中…', 'Signing in…', 'ログイン中…'],
  loginDone: ['已经登录了', '已經登入了', 'You are signed in', 'ログイン済みです'],
  loggedIn: ['登录了。', '登入了。', 'Signed in.', 'ログインしました。'],
  toDesk: ['去书桌', '去書桌', 'Go to the desk', '机へ'],
  badEmail: ['邮箱格式不对，像 name@example.com 这样。', '信箱格式不對，像 name@example.com 這樣。', 'That does not look like an email, e.g. name@example.com.', 'メールアドレスの形式が正しくありません（例：name@example.com）。'],
  badToken: [
    '这个登录链接无效或过期了（15 分钟内有效，只能用一次）。再寄一次吧。',
    '這個登入連結無效或過期了（15 分鐘內有效，只能用一次）。再寄一次吧。',
    'This sign-in link is invalid or has expired (15 minutes, single use). Please request a new one.',
    'このログインリンクは無効か期限切れです（15 分間有効・1 回限り）。もう一度送ってください。',
  ],
  loginAgain: ['再寄一次', '再寄一次', 'Send again', 'もう一度送る'],
  agreeA: ['登录即表示你同意', '登入即表示你同意', 'By signing in you agree to the ', 'ログインすると'],
  terms: ['使用条款', '使用條款', 'Terms of Use', '利用規約'],
  agreeB: ['与', '與', ' and the ', 'と'],
  privacy: ['隐私权政策', '隱私權政策', 'Privacy Policy', 'プライバシーポリシー'],
  agreeC: ['。', '。', '.', 'に同意したことになります。'],
  devNoMail: ['开发环境不会真的寄信。', '開發環境不會真的寄信。', 'The development server does not really send email.', '開発環境では実際にはメールを送りません。'],
  openMailbox: ['打开本机邮箱', '打開本機信箱', 'Open the local mailbox', 'ローカルのメールボックスを開く'],
  // 新書桌
  finishConfirm: [
    '结束书写？\n可编辑的内容会收进信里，之后就不能再改了。',
    '結束書寫？\n可編輯的內容會收進信裡，之後就不能再改了。',
    'Finish writing?\nYour editable draft becomes permanent and cannot be changed afterwards.',
    '書き終えますか？\n編集可能な下書きは確定され、あとから変更できません。',
  ],
  emptySheet: ['这张还是空的。', '這張還是空的。', 'This sheet is still empty.', 'この用紙はまだ空です。'],
  paperLocked: ['已经落笔，这张纸换不了。想换纸，就誊写一张新的。', '已經落筆，這張紙換不了。想換紙，就謄寫一張新的。', 'This sheet already has ink. Transcribe to a new sheet to change paper.', '書き始めた用紙は変更できません。清書して新しい用紙にしてください。'],
  onTheWay: ['信已经拿到邮局柜台了。要再改，先到柜台把它带回书桌。', '信已經拿到郵局櫃台了。要再改，先到櫃台把它帶回書桌。', 'This letter is at the post office counter. Bring it back from the counter to keep writing.', '手紙は郵便局の窓口にあります。書き直すには窓口から持ち帰ってください。'],
  seeTrip: ['去柜台', '去櫃台', 'Go to the counter', '窓口へ'],
  sheetFull: ['这张纸写满了，写不下了。', '這張紙寫滿了，寫不下了。', 'This sheet is full.', 'この用紙はいっぱいです。'],
  lineFull: ['那一行后面都写满了，换一行吧。', '那一行後面都寫滿了，換一行吧。', 'That line is full. Try another line.', 'その行はいっぱいです。'],
  postcardRight: ['明信片右半边是写地址、贴邮票的地方，正文写在左半边。', '明信片右半邊是寫地址、貼郵票的地方，正文寫在左半邊。', 'The right half of a postcard is for the address and stamp. Write on the left half.', 'はがきの右半分は宛名と切手用です。本文は左半分に。'],
  takeOut: ['拿出来', '拿出來', 'Remove', '取り出す'],
  working: ['收进信里…', '收進信裡…', 'Saving…', '保存中…'],
  retrying: ['连不上服务器，字还在桌上，等一下自动再送。', '連不上伺服器，字還在桌上，等一下自動再送。', 'Offline. Your writing is kept and will be sent again shortly.', 'サーバーに接続できません。しばらくして再送します。'],
  imageOnly: ['只能放图片。', '只能放圖片。', 'Images only.', '画像のみ添付できます。'],
  deskError: ['书桌打不开，等一下再试。', '書桌打不開，等一下再試。', 'The desk could not be opened. Try again later.', '机を開けませんでした。'],
  retry: ['再试一次', '再試一次', 'Try again', '再試行'],
  noDelete: ['落子无悔：没有删除，也没有复原。', '落子無悔：沒有刪除，也沒有復原。', 'Permanent ink: no deleting, no undo.', '書き直し不可：削除も取り消しもできません。'],
  noPaste: ['粘贴已停用。一个字一个字来。', '貼上已停用。一個字一個字來。', 'Pasting is disabled. One character at a time.', '貼り付けは使えません。'],
  noCopy: ['复制已停用。', '複製已停用。', 'Copying is disabled.', 'コピーは使えません。'],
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
