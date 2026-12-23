/**
 * 前後端共用型別（API 的輸入與輸出）。時間一律是 epoch 毫秒；顯示時由前端轉成使用者所在時區、公曆紀年。
 */
import type {
  Cell,
  CharCell,
  EnvelopeKind,
  MailboxColor,
  MarkTool,
  MissingCode,
  PlanEvent,
  Pos,
  PostmarkId,
  RecvState,
  ReturnPostmark,
  SheetKind,
  SheetStyle,
  ShipState,
  StampId,
  Stroke,
  WriteMode,
} from '@manxin/engine';

export type {
  Cell,
  CharCell,
  EnvelopeKind,
  MailboxColor,
  MarkTool,
  MissingCode,
  PlanEvent,
  Pos,
  PostmarkId,
  RecvState,
  ReturnPostmark,
  SheetKind,
  SheetStyle,
  ShipState,
  StampId,
  Stroke,
  WriteMode,
};

/**
 * 信紙的格位排版與可寫區域（前後端共用同一套規則，前端畫面先算、後端驗證）。
 * 只從 engine 的 sheet 模組拿，前端不會連帶載入物流時間引擎。
 */
export {
  applyOp,
  canMoveTo,
  cellKey,
  charWidth,
  fitText,
  gridCursor,
  handArea,
  inkOf,
  isBlank,
  layoutFlow,
  nextFreeInRow,
  normCursor,
  occupancy,
  paperGrid,
  type HandArea,
  type PaperGrid,
  type PaperRef,
  type SheetContent,
  type SheetOp,
} from '@manxin/engine/sheet';
import type { SheetOp as EngineSheetOp } from '@manxin/engine/sheet';

/** 內建字型（前端 FONTS 的鍵）。伺服器只接受這幾個，或自己上傳的 f:<id> */
export const BUILTIN_FONTS = ['typewriter', 'lead', 'ming', 'kai', 'song', 'hei'] as const;
export type BuiltinFont = (typeof BUILTIN_FONTS)[number];

/* ---------- 錯誤 ---------- */

export type ErrorCode =
  | 'BAD_REQUEST'
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'GONE'
  | 'CONFLICT'
  | 'INVALID_TOKEN'
  | 'LETTER_LOCKED'
  | 'SEQ_CONFLICT'
  | 'SHEET_CHANGED'
  | 'SHEET_EMPTY'
  | 'SHEET_NOT_EMPTY'
  | 'REFS_PENDING'
  | 'LETTER_EMPTY'
  | 'TRIP_ACTIVE'
  | 'NO_TRIP'
  | 'NOT_ARRIVED'
  | 'NOT_AT_POST_OFFICE'
  | 'ENVELOPE_LOCKED'
  | 'STAMP_LOCKED'
  | 'POSTMARK_LOCKED'
  | 'ALREADY_DONE'
  | 'INVALID_EMAIL'
  | 'TOO_WIDE'
  | 'TOO_LONG'
  | 'TOO_MANY_FOLDS'
  | 'FOLD_OUT_OF_RANGE'
  | 'NOT_READY'
  | 'NO_EDITS_LEFT'
  | 'SAME_EMAIL'
  | 'NOT_DELIVERED'
  | 'SIGNED'
  | 'RETURNED'
  | 'INVALID_OP'
  | 'INVALID_STATE'
  | 'DEV_ONLY'
  | 'RATE_LIMITED'
  | 'INTERNAL';

export interface ApiError {
  error: { code: ErrorCode; message: string; details?: unknown };
}

/* ---------- 帳號 ---------- */

export interface UserDTO {
  id: string;
  email: string;
  /** 還沒登入、先寫信的暫時帳號（D-056）：只能寫信，登入後才補上信箱。email 是 guest:<id>，不是真的信箱 */
  guest?: boolean;
}

/* ---------- 書桌 ---------- */

export type LetterStatus = 'drafting' | 'shelved' | 'sent';
/** 舊信紙收進抽屜時的樣子。D-076 之後一律是 keep（完好）；crumple／fold 只有舊資料才有 */
export type DiscardState = 'crumple' | 'fold' | 'keep';

export interface EnvAddress {
  fromName: string;
  fromEmail: string;
  fromAddr: string;
  toName: string;
  toEmail: string;
  toAddr: string;
}

export interface SheetDTO {
  id: string;
  kind: SheetKind;
  style: SheetStyle;
  mode: WriteMode;
  /** 內建字型代號（typewriter、lead、ming、kai、song），或自訂字型 'f:<字型 id>' */
  font: string;
  /** 自訂字型的檔案網址（寄件人看是 /fonts/:id，收件人看是 /r/:token/fonts/:id）；內建字型是 null */
  fontUrl: string | null;
  bgAttachmentId: string | null;
  /** 內建信紙圖樣範本 id（GET /paper-templates）；和 bgAttachmentId 二選一，有任一個時 style 是 custom */
  bgTemplate: string | null;
  /** 追加操作的筆數；追加時可帶 seq 做樂觀鎖 */
  seq: number;
  /** 格位排版時每個字帶 p（落在哪一格）；順排（舊信紙、沒移過打字頭）沒有 */
  chars: CharCell[];
  /** 打字頭：[行, 半格]。null（或沒有這個欄位）＝順排，字一路往後接 */
  cursor?: Cell | null;
  strokes: Stroke[];
  scan: string | null;
  createdAt: number;
}

export interface AttachmentDTO {
  id: string;
  name: string;
  mime: string;
  size: number;
  url: string;
  createdAt: number;
}

/** 自訂字型（D-027：存在後端，換瀏覽器、收件人開信都載得到） */
export interface FontDTO {
  id: string;
  /** 信紙設定 font 要填的值：'f:<id>' */
  font: string;
  name: string;
  format: 'ttf' | 'otf' | 'woff' | 'woff2';
  size: number;
  /** 讀檔網址（需登入，只有上傳者） */
  url: string;
  createdAt: number;
}

/** 內建信紙圖樣範本 */
export interface PaperTemplateDTO {
  id: string;
  name: string;
  /** 比較搭哪個年代風格（只是分類，兩種年代都能用） */
  era: '80s' | 'minguo';
  note: string;
  /** SVG 網址（公開，不需要登入） */
  url: string;
}

export interface LetterDTO {
  id: string;
  status: LetterStatus;
  env: EnvAddress;
  sheet: SheetDTO;
  /** 謄寫後留在桌邊、還沒處理的舊信紙 */
  refs: SheetDTO[];
  attachments: AttachmentDTO[];
  frontAttachmentId: string | null;
  createdAt: number;
  shelvedAt: number | null;
  askedAt: number | null;
  /** 先放著的信：是否到了該問「現在想寄出了嗎？」的時候 */
  askDue: boolean;
  /** 下一次詢問的時間（先放著的信才有）；畫面上的「幾天後再問」用這個算，不自己套 30 天規則 */
  askAt: number | null;
  trip: TripDTO | null;
}

export interface TombItemDTO {
  sheet: SheetDTO;
  state: DiscardState;
  angle: number;
  discardedAt: number;
  letterId: string | null;
}

export interface TombDTO {
  sheets: TombItemDTO[];
  unsent: LetterDTO[];
}

/* ---------- 郵局 ---------- */

export interface TripDTO {
  id: string;
  letterId: string;
  /** 郵局的名字（櫃台標題、郵戳上的字） */
  placeName: string;
  box: MailboxColor;
  startAt: number;
}

/** 明信片的地址寫在哪一面：front＝信的這一面，back＝另一面（空白、同樣外框） */
export type CardSide = 'front' | 'back';

/** 信封上打字的那一塊的位置與寬度（佔信封的百分比：左、上、寬）。高度跟著字的行數走。沒有這個欄位＝照信封預設的位置 */
export interface EnvBox {
  x: number;
  y: number;
  w: number;
}

export interface EnvelopeText {
  c: string[];
  s: Stroke[];
  /** 這一塊被移動、調過寬度之後的位置；舊資料沒有，一律當沒有 */
  b?: EnvBox;
}

export interface CounterDTO {
  letterId: string;
  env: EnvelopeKind;
  envLocked: boolean;
  stamp: StampId;
  stampAttachmentId: string | null;
  pm: PostmarkId;
  pmAttachmentId: string | null;
  skinAttachmentId: string | null;
  stampPos: Pos | null;
  pmPos: Pos | null;
  pmAt: number | null;
  inserted: boolean;
  sealed: boolean;
  addrOk: boolean;
  etxt: { from: EnvelopeText; to: EnvelopeText };
  emode: WriteMode;
  /** 明信片的地址寫在哪一面：front＝信的這一面，back＝另一面（空白、同樣外框）；null＝還沒選。信封類一律 null；舊資料沒有這個欄位也當 null */
  cardSide: CardSide | null;
  missing: MissingCode[];
}

/* ---------- 物流 ---------- */

/** 送達時間怎麼算的（原型追蹤頁的「計算明細」）。D-020：送達之前不透露，所以送達前是 null */
export interface ShipmentCalcDTO {
  /** 交寄後最近的發車班次 */
  start: number;
  /** 基礎天數與理由 */
  base: number;
  baseWhy: string;
  /** 48 小時內的隨機延遲（毫秒） */
  randDelay: number;
  /** 天氣延遲（毫秒） */
  wDelay: number;
  /** 原始到達時間（還沒推到上班時間） */
  raw: number;
  /** 實際送達（推到上班時間後） */
  deliver: number;
}

export interface ShipmentDTO {
  no: string;
  letterId: string;
  sentAt: number;
  office: string;
  box: MailboxColor;
  state: ShipState;
  curEmail: string;
  curDeliver: number;
  /** 已經寄過 48 小時未簽收提醒（追蹤頁用，不比對事件文字） */
  reminded48: boolean;
  editsLeft: number;
  reached: number;
  stops: string[];
  /** 只列出現在時間以前發生的事件（新到舊） */
  events: PlanEvent[];
  deliverAt: number | null;
  signedAt: number | null;
  returnedAt: number | null;
  returnPostmark: ReturnPostmark | null;
  env: EnvAddress;
  /** 送達後才有 */
  calc: ShipmentCalcDTO | null;
  /** 天氣延遲用的真實天氣來源；模擬天氣或舊的信沒有 */
  weatherBy?: string;
}

export interface TrackDTO {
  no: string;
  state: ShipState;
  office: string;
  stops: string[];
  reached: number;
  events: PlanEvent[];
}

/* ---------- 收信 ---------- */

export interface ReceiveDTO {
  no: string;
  fromName: string;
  office: string;
  sentAt: number;
  pkg: Omit<CounterDTO, 'letterId' | 'missing' | 'envLocked' | 'addrOk' | 'emode'> & {
    /** 信封上的字型（D-028：寄出時跟信紙一致） */
    efont: string;
    /** efont 是自訂字型時的檔案網址（/r/:token/fonts/:id），否則 null */
    efontUrl: string | null;
  };
  recv: RecvState;
  /** 打開之後才有內容 */
  letter: { sheet: SheetDTO; attachments: AttachmentDTO[]; frontAttachmentId: string | null } | null;
  /** 打開之後才看得到附件 */
  attachments: AttachmentDTO[] | null;
}

/* ---------- 收藏 ---------- */

/** 收件匣（D-024）：寄給我（目前登入信箱）而且已經送達的信 */
export interface InboxItemDTO {
  no: string;
  fromName: string;
  sentAt: number;
  postcard: boolean;
  /** 已簽收（打開或撕開） */
  signed: boolean;
  opened: boolean;
  /** 開信連結（站內路徑 /r/:token） */
  link: string;
}
export interface InboxDTO {
  letters: InboxItemDTO[];
  /** 還沒拆的封數（頁首數字用） */
  unopened: number;
}

export interface CollectionDTO {
  letters: { no: string; fromName: string; at: number }[];
  stamps: { no: string; stamp: StampId; stampAttachmentId: string | null; fromName: string; at: number }[];
  waxes: { no: string; fromName: string; at: number }[];
  /** 從信上取下來收藏的附件 */
  photos: { no: string; attachmentId: string; fromName: string; at: number }[];
}

/* ---------- 書寫操作（只有追加） ---------- */

/**
 * 每個追加請求都可以帶：
 * - seq：客戶端認為目前的追加次數，不一致回 409 SEQ_CONFLICT
 * - sheetId：客戶端認為目前的信紙，換過紙（謄寫）回 409 SHEET_CHANGED
 * - opId：客戶端產生的 UUID。同一張信紙上已經有這個 opId 就不再寫一次，直接回目前的信紙（200）——回應遺失後重送不會重複
 */
/**
 * 精簡回應（review M5）：追加時帶 ?delta=1，伺服器只回這一筆實際寫進去的操作，不回整張信紙。
 * 前端用同一套規則（applyOp）自己套上去。opId 重送等特殊情況仍回完整的 SheetDTO（沒有 delta 欄位）。
 */
export interface SheetDeltaDTO {
  delta: true;
  /** 信紙 id */
  id: string;
  /** 寫入後的追加次數 */
  seq: number;
  op: EngineSheetOp;
}

export interface AppendMeta {
  seq?: number;
  sheetId?: string;
  opId?: string;
}
export interface AppendCharsBody extends AppendMeta {
  text: string;
}
/** at：要塗改的字（第幾個字，從 0 起）；舊的 from–to 範圍寫法仍然接受 */
export interface AppendMarkBody extends AppendMeta {
  at?: number[];
  from?: number;
  to?: number;
  tool: MarkTool;
}
export interface AppendStrokeBody extends AppendMeta {
  stroke: Stroke;
}
/** 移動打字頭到 [行, 半格]（只能停在可寫區域裡的空格） */
export interface AppendMoveBody extends AppendMeta {
  at: Cell;
}
