/**
 * 慢信 API client。規格見 docs/api.md，型別來自 @manxin/shared。
 *
 * - 所有請求走 /api 前綴（Vite proxy 去掉前綴再轉給後端），避免和前端網址（/r/:token、/track/:no）撞名。
 * - 沒有 body 的 POST 不帶 content-type（Fastify 會把空的 JSON body 當成錯誤）。
 * - 錯誤一律丟 ApiError，code 對應 docs/api.md 的錯誤碼。
 * - 書寫只有追加操作（chars／marks／strokes，以及只移動打字頭的 moves）與空白紙的紙本匯入；這裡刻意沒有任何修改或刪除內容的函式。
 */
import type {
  AppendMeta,
  AttachmentDTO,
  Cell,
  CollectionDTO,
  CounterDTO,
  EnvAddress,
  EnvBox,
  EnvelopeKind,
  ErrorCode,
  FontDTO,
  LetterDTO,
  LetterStatus,
  MailboxColor,
  MarkTool,
  PaperTemplateDTO,
  Pos,
  PostmarkId,
  ReceiveDTO,
  SheetDTO,
  SheetKind,
  SheetStyle,
  ShipmentDTO,
  StampId,
  Stroke,
  TombDTO,
  TrackDTO,
  InboxDTO,
  SheetDeltaDTO,
  TripDTO,
  UserDTO,
  WriteMode,
} from '@manxin/shared';

export type ReportReason = 'harass' | 'spam' | 'threat' | 'other';
export interface AdminReport {
  id: string;
  no: string;
  reason: ReportReason;
  note: string;
  status: 'open' | 'dismissed' | 'suspended';
  createdAt: number;
  sender: { id: string; email: string; reports: number; suspended: boolean };
  reporter: string;
}
export interface AdminUser {
  id: string;
  email: string;
  createdAt: number;
  lastLoginAt: number | null;
  sent: number;
  received: number;
  suspended: boolean;
  admin: boolean;
}

export interface AdminStats {
  users: { total: number; last24h: number; suspended: number };
  reports: { open: number };
  letters: Record<string, number>;
  shipments: { total: number; inTransit: number; waiting: number; signed: number; returned: number; last24h: number };
  jobs: Record<string, number>;
  mails: Record<string, number>;
  mailer: string;
  storage: { files: number; fileBytes: number; dbBytes: number };
  serverTime: number;
}
export interface AdminFailures {
  jobs: { id: number; kind: string; status: string; attempts: number; lastError: string | null; runAt: number }[];
  mails: { id: number; kind: string; to: string; status: string; attempts: number; lastError: string | null; nextAttemptAt: number }[];
}

export const API_BASE = '/api';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: ErrorCode | 'NETWORK',
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
  /** details.reason（INVALID_OP、INVALID_STATE 用） */
  get reason(): string | undefined {
    const d = this.details as { reason?: unknown } | undefined;
    return typeof d?.reason === 'string' ? d.reason : undefined;
  }
}

export const isApiError = (e: unknown, code?: string): e is ApiError => e instanceof ApiError && (!code || e.code === code);

type Fetch = typeof fetch;
let fetchImpl: Fetch = (...a) => fetch(...a);
/** 測試用：換掉 fetch */
export function setFetch(f: Fetch): void {
  fetchImpl = f;
}

type Body = object | FormData | undefined;

export async function request<T>(method: string, path: string, body?: Body): Promise<T> {
  // 使用者所在時區（瀏覽器給的 IANA 名稱），後端用來算上下班、發車與假日；拿不到就不帶，由後端用預設值
  const tz = (() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return '';
    }
  })();
  const init: RequestInit = { method, credentials: 'same-origin', headers: { accept: 'application/json', ...(tz ? { 'x-timezone': tz } : {}) } };
  if (body instanceof FormData) init.body = body;
  else if (body !== undefined) {
    init.body = JSON.stringify(body);
    (init.headers as Record<string, string>)['content-type'] = 'application/json';
  }
  let res: Response;
  try {
    res = await fetchImpl(API_BASE + path, init);
  } catch (e) {
    throw new ApiError(0, 'NETWORK', '連不上網路。檢查網路後再試一次。', e);
  }
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const err = (data as { error?: { code?: ErrorCode; message?: string; details?: unknown } } | null)?.error;
    throw new ApiError(res.status, err?.code ?? 'INTERNAL', err?.message ?? `出了點問題 ${res.status}`, err?.details);
  }
  return data as T;
}

const get = <T>(p: string) => request<T>('GET', p);
const post = <T>(p: string, b?: Body) => request<T>('POST', p, b);
const patch = <T>(p: string, b: Body) => request<T>('PATCH', p, b);
const put = <T>(p: string, b: Body) => request<T>('PUT', p, b);
const del = <T>(p: string, b?: Body) => request<T>('DELETE', p, b);
const enc = encodeURIComponent;

/** 操作 id（UUID） */
const newId = (): string =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (Number(c) ^ (Math.random() * 16) >> (Number(c) / 4)).toString(16));

/** 網路斷掉（請求可能已經到了伺服器、只是回應沒回來）就用同一個 opId 再送一次 */
async function retryNet<T>(f: () => Promise<T>): Promise<T> {
  try {
    return await f();
  } catch (e) {
    if (e instanceof ApiError && e.code === 'NETWORK') {
      await new Promise((r) => setTimeout(r, 800));
      return f();
    }
    throw e;
  }
}

/** 後端回傳的檔案網址（/attachments/:id、/r/:token/attachments/:id）加上 /api 前綴 */
export const fileUrl = (url: string): string => (url.startsWith(API_BASE + '/') ? url : API_BASE + url);
export const attachmentUrl = (id: string): string => `${API_BASE}/attachments/${id}`;
export const recvAttachmentUrl = (token: string, id: string): string => `${API_BASE}/r/${enc(token)}/attachments/${id}`;
/** 內建信紙圖樣範本的 SVG（公開） */
export const paperTemplateUrl = (id: string): string => `${API_BASE}/paper-templates/${enc(id)}.svg`;


export interface OutboxMail {
  id: number;
  key: string;
  to: string;
  subject: string;
  text: string;
  meta: { kind?: string; token?: string; no?: string; seq?: number; letterId?: string; postmark?: unknown } & Record<string, unknown>;
  createdAt: number;
}

export interface SheetSettings {
  kind?: SheetKind;
  style?: SheetStyle;
  mode?: WriteMode;
  font?: string;
  bgAttachmentId?: string | null;
  bgTemplate?: string | null;
}

export interface CounterPatch {
  env?: EnvelopeKind;
  skinAttachmentId?: string;
  stamp?: StampId;
  stampAttachmentId?: string | null;
  pm?: PostmarkId;
  pmAttachmentId?: string | null;
  rot?: boolean;
  emode?: WriteMode;
  cardSide?: CardSide;
}

/** 明信片的地址寫在哪一面：front＝這面、back＝另一面（空白）。對應後端 counters.card_side；後端沒有這個欄位時前端一律當作「還沒選」 */
export type CardSide = 'front' | 'back';

export type UploadPurpose = 'attachment' | 'scan' | 'bg' | 'front' | 'stamp' | 'postmark' | 'skin';

/** 追加請求的附帶資訊：沒給的欄位不送（舊的呼叫可以只給 seq） */
const metaOf = (m?: AppendMeta | number): AppendMeta => {
  const o = typeof m === 'number' ? { seq: m } : (m ?? {});
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as AppendMeta;
};

export const api = {
  /* 帳號 */
  me: () => get<{ user: UserDTO; admin?: boolean }>('/me'),
  /** 還沒登入就先寫信（D-056）：開暫時帳號；已經有登入狀態就回傳原本的 */
  guest: () => post<{ user: UserDTO }>('/auth/guest'),
  magicLink: (email: string) => post<{ ok: true }>('/auth/magic-link', { email }),
  verify: (token: string) => post<{ user: UserDTO }>('/auth/verify', { token }),
  logout: () => post<void>('/auth/logout'),

  /* 時間 */
  time: () => get<{ now: number; tz: string; offsetMs?: number }>('/time'),

  /* 書桌 */
  createLetter: (b: SheetSettings & { env?: Partial<EnvAddress> } = {}) => post<LetterDTO>('/letters', b),
  listLetters: (status?: LetterStatus) => get<{ letters: LetterDTO[] }>(`/letters${status ? `?status=${status}` : ''}`),
  getLetter: (id: string) => get<LetterDTO>(`/letters/${id}`),
  patchLetter: (id: string, b: { env?: Partial<EnvAddress>; frontAttachmentId?: string | null }) => patch<LetterDTO>(`/letters/${id}`, b),
  patchSheet: (id: string, b: SheetSettings) => patch<SheetDTO>(`/letters/${id}/sheet`, b),

  /* 信紙內容：只有追加 */
  /** delta=true：只回這一筆操作（SheetDeltaDTO），重送等特殊情況才回整張信紙（review M5） */
  appendChars: <D extends boolean = false>(id: string, text: string, meta?: AppendMeta | number, delta?: D) =>
    post<D extends true ? SheetDTO | SheetDeltaDTO : SheetDTO>(`/letters/${id}/sheet/chars${delta ? '?delta=1' : ''}`, { text, ...metaOf(meta) }),
  /** at：要塗改的字（第幾個字）的清單 */
  appendMark: <D extends boolean = false>(id: string, at: number[], tool: MarkTool, meta?: AppendMeta | number, delta?: D) =>
    post<D extends true ? SheetDTO | SheetDeltaDTO : SheetDTO>(`/letters/${id}/sheet/marks${delta ? '?delta=1' : ''}`, { at, tool, ...metaOf(meta) }),
  /** 移動打字頭（不寫字、不蓋字） */
  appendMove: <D extends boolean = false>(id: string, at: Cell, meta?: AppendMeta | number, delta?: D) =>
    post<D extends true ? SheetDTO | SheetDeltaDTO : SheetDTO>(`/letters/${id}/sheet/moves${delta ? '?delta=1' : ''}`, { at, ...metaOf(meta) }),
  appendStroke: <D extends boolean = false>(id: string, stroke: Stroke, meta?: AppendMeta | number, delta?: D) =>
    post<D extends true ? SheetDTO | SheetDeltaDTO : SheetDTO>(`/letters/${id}/sheet/strokes${delta ? '?delta=1' : ''}`, { stroke, ...metaOf(meta) }),
  scan: (id: string, attachmentId: string) => post<SheetDTO>(`/letters/${id}/sheet/scan`, { attachmentId }),

  transcribe: (id: string) => post<LetterDTO>(`/letters/${id}/transcribe`),
  /** 桌邊的舊信紙收進抽屜（保持完好） */
  discardRef: (id: string, sheetId: string) => post<LetterDTO>(`/letters/${id}/refs/${sheetId}/discard`),
  tomb: () => get<TombDTO>('/tomb'),
  shelve: (id: string) => post<LetterDTO>(`/letters/${id}/shelve`),
  unshelve: (id: string) => post<LetterDTO>(`/letters/${id}/unshelve`),
  askLater: (id: string) => post<LetterDTO>(`/letters/${id}/ask-later`),

  upload: (id: string, file: Blob, purpose: UploadPurpose = 'attachment', name = 'image.jpg') => {
    const fd = new FormData();
    fd.append('file', file, name);
    return post<AttachmentDTO>(`/letters/${id}/attachments?purpose=${purpose}`, fd);
  },
  takeOut: (id: string, attId: string) => post<LetterDTO>(`/letters/${id}/attachments/${attId}/take-out`),

  /* 自訂字型與信紙範本 */
  fonts: () => get<{ fonts: FontDTO[] }>('/fonts'),
  uploadFont: (file: Blob, name: string) => {
    const fd = new FormData();
    fd.append('file', file, name);
    return post<FontDTO>('/fonts', fd);
  },
  paperTemplates: () => get<{ templates: PaperTemplateDTO[] }>('/paper-templates'),

  /* 郵局 */
  /** 把信拿到櫃台（不用選地點、不用等；已經在櫃台就回目前的狀態） */
  startTrip: (id: string) => post<{ trip: TripDTO; counter: CounterDTO }>(`/letters/${id}/trip`),
  getTrip: (id: string) => get<{ trip: TripDTO | null }>(`/letters/${id}/trip`),
  /** 換郵筒：綠色普通、紅色限時 */
  setBox: (id: string, box: MailboxColor) => post<TripDTO>(`/letters/${id}/trip/box`, { box }),
  goHome: (id: string) => post<void>(`/letters/${id}/trip/home`),

  /* 櫃台 */
  counter: (id: string) => get<CounterDTO>(`/letters/${id}/counter`),
  patchCounter: (id: string, b: CounterPatch) => patch<CounterDTO>(`/letters/${id}/counter`, b),
  confirmAddress: (id: string) => post<CounterDTO>(`/letters/${id}/counter/confirm-address`),
  /** opId：同一個動作重送時帶一樣的，伺服器只算一次（網路斷掉自動重送一次） */
  envelopeText: (id: string, zone: 'from' | 'to', text: string, opId = newId()) =>
    retryNet(() => post<CounterDTO>(`/letters/${id}/counter/envelope-text`, { zone, text, opId })),
  /** 信封上打字那一塊的位置與寬度（佔信封的百分比）。寄出前寫一筆，只認最後一筆 */
  envelopeBox: (id: string, zone: 'from' | 'to', box: EnvBox, opId = newId()) =>
    retryNet(() => post<CounterDTO>(`/letters/${id}/counter/envelope-text`, { zone, box, opId })),
  envelopeStroke: (id: string, zone: 'from' | 'to', stroke: Stroke, opId = newId()) =>
    retryNet(() => post<CounterDTO>(`/letters/${id}/counter/envelope-text`, { zone, stroke, opId })),
  insert: (id: string) => post<CounterDTO>(`/letters/${id}/counter/insert`),
  seal: (id: string) => post<CounterDTO>(`/letters/${id}/counter/seal`),
  stamp: (id: string, p: Pos) => post<CounterDTO>(`/letters/${id}/counter/stamp`, { x: p.x, y: p.y, r: p.r }),
  postmark: (id: string, p: Pos) => post<CounterDTO>(`/letters/${id}/counter/postmark`, { x: p.x, y: p.y, r: p.r }),
  postLetter: (id: string) => post<ShipmentDTO>(`/letters/${id}/post`),

  /* 物流 */
  track: (no: string) => get<TrackDTO>(`/track/${enc(no)}`),
  shipments: () => get<{ shipments: ShipmentDTO[] }>('/shipments'),
  shipment: (no: string) => get<ShipmentDTO>(`/shipments/${enc(no)}`),
  editRecipientEmail: (no: string, email: string) => post<ShipmentDTO>(`/shipments/${enc(no)}/recipient-email`, { email }),
  collection: () => get<CollectionDTO>('/collection'),
  /** 收藏重看（D-025）：登入就拿得到這封信的開信連結 */
  collectionLink: (no: string) => get<{ link: string }>(`/collection/${enc(no)}`),
  /** 收件匣（D-024）：寄給目前登入信箱、已送達的信 */
  inbox: () => get<InboxDTO>('/inbox'),
  /* ---- 帳號 ---- */
  publicConfig: () => get<{ contactEmail: string | null }>('/public/config'),
  /** D-034：偏好跟著帳號走 */
  getPrefs: () => get<{ prefs: Record<string, unknown> | null; updatedAt: number | null }>('/me/prefs'),
  putPrefs: (prefs: Record<string, unknown>) => put<{ ok: true; updatedAt: number }>('/me/prefs', { prefs }),
  logoutAll: () => post<void>('/auth/logout-all'),
  closeAccount: (confirmEmail: string) => del<void>('/me', { confirmEmail }),
  blocks: () => get<{ blocks: { id: string; senderName: string; createdAt: number }[] }>('/blocks'),
  unblock: (id: string) => del<{ ok: true }>(`/blocks/${enc(id)}`),
  /** D-036：刪掉沒用到的字型 */
  dropFont: (id: string) => del<{ ok: true }>(`/fonts/${enc(id)}`),
  /** 管理頁（只有 ADMIN_EMAILS 用得到；只有數字與狀態） */
  admin: {
    reports: () => get<{ reports: AdminReport[] }>('/admin/reports'),
    dismissReport: (id: string) => post<{ ok: true }>(`/admin/reports/${enc(id)}/dismiss`),
    suspend: (userId: string) => post<{ ok: true }>(`/admin/users/${enc(userId)}/suspend`),
    unsuspend: (userId: string) => post<{ ok: true }>(`/admin/users/${enc(userId)}/unsuspend`),
    stats: () => get<AdminStats>('/admin/stats'),
    failures: () => get<AdminFailures>('/admin/failures'),
    users: () => get<{ users: AdminUser[] }>('/admin/users'),
    retryJob: (id: number) => post<{ ok: true }>(`/admin/jobs/${id}/retry`),
    retryMail: (id: number) => post<{ ok: true }>(`/admin/mails/${id}/retry`),
  },

  /* 收信（不需要登入） */
  recv: (token: string) => get<ReceiveDTO>(`/r/${enc(token)}`),
  recvEnter: (token: string) => post<ReceiveDTO>(`/r/${enc(token)}/enter`),
  /** 收件人：不再收這個人的信 */
  recvBlock: (token: string) => post<{ ok: true }>(`/r/${enc(token)}/block`),
  /** 收件人：檢舉這封信（block=true 同時封鎖） */
  recvReport: (token: string, reason: ReportReason, note: string, block: boolean) =>
    post<{ ok: true }>(`/r/${enc(token)}/report`, { reason, ...(note ? { note } : {}), block }),
  /** 打開信封（開信即簽收），打開就看得到信 */
  recvOpen: (token: string) => post<ReceiveDTO>(`/r/${enc(token)}/open`),
  recvPryStamp: (token: string) => post<ReceiveDTO>(`/r/${enc(token)}/pry-stamp`),
  recvPryWax: (token: string) => post<ReceiveDTO>(`/r/${enc(token)}/pry-wax`),
  recvCollect: (token: string) => post<ReceiveDTO>(`/r/${enc(token)}/collect`),
  /** 把信上別著的附件取下來收藏 */
  recvPryAttachment: (token: string, attId: string) => post<ReceiveDTO>(`/r/${enc(token)}/pry-attachment`, { attId }),

  /* 開發用（正式環境不存在） */
  dev: {
    outbox: (to?: string, limit = 100) => get<{ mails: OutboxMail[] }>(`/dev/outbox?limit=${limit}${to ? `&to=${enc(to)}` : ''}`),
    clock: () => get<{ now: number; offsetMs: number }>('/dev/clock'),
    advance: (advanceMs: number) => post<{ now: number; offsetMs: number; jobs: unknown }>('/dev/clock', { advanceMs }),
    resetClock: () => post<{ now: number; offsetMs: number; jobs: unknown }>('/dev/clock', { reset: true }),
    runWorker: () => post<{ jobs: unknown }>('/dev/worker/run'),
  },
};
