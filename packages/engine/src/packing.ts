/**
 * 信封、郵票、郵戳的種類與寄出前條件。
 * 手動摺信與「塞不進去要重摺」已經拿掉（D-076）：信一律由系統摺好裝進信封。
 */

export type EnvelopeKind = 'post' | 'kraft' | 'chinese' | 'wax' | 'custom' | 'card';
export type ClosureKind = 'strip' | 'glue' | 'wax' | 'none';

export interface EnvelopeSpec {
  label: string;
  sub: string;
  /** 內徑寬（信紙寬 = 1） */
  w: number;
  /** 內徑高 */
  h: number;
  cl: ClosureKind;
  /** 外觀長寬比（畫面用） */
  ar: number;
}

export const ENVS: Readonly<Record<EnvelopeKind, EnvelopeSpec>> = {
  post: { label: '郵政信封', sub: '易撕帶封口', w: 1.05, h: 0.52, cl: 'strip', ar: 2.02 },
  kraft: { label: '牛皮紙信封', sub: '膠貼封口', w: 1.05, h: 0.52, cl: 'glue', ar: 2.02 },
  chinese: { label: '中式直式信封', sub: '膠貼・紅框', w: 0.45, h: 0.86, cl: 'glue', ar: 0.52 },
  wax: { label: '硫酸紙信封', sub: '火漆封口', w: 0.75, h: 0.55, cl: 'wax', ar: 1.36 },
  custom: { label: '自己上傳', sub: '膠貼封口', w: 1.05, h: 0.52, cl: 'glue', ar: 2.02 },
  card: { label: '明信片', sub: '不用信封', w: 9, h: 9, cl: 'none', ar: 1.5 },
};

/** s2～s10：組員手繪的郵票（2026-12-06 交接），名字是票面上的數字 */
export const STAMPS = { plum: '梅花', junk: '帆船', bird: '藍鵲', tear: '淚滴', s5: '五分', s6: '六分', s2: '二分', s10: '十分', s7: '七分' } as const;
export type StampId = keyof typeof STAMPS;
export const POSTMARKS = { date: '圓形日戳', wave: '波浪機戳' } as const;
export type PostmarkId = keyof typeof POSTMARKS;

/* ---------- 櫃台狀態 ---------- */

export interface Pos {
  /** 0–1，相對信封寬 */
  x: number;
  /** 0–1，相對信封高 */
  y: number;
  /** 角度 */
  r: number;
}

export interface CounterLike {
  env: EnvelopeKind;
  inserted: boolean;
  sealed: boolean;
  addrOk: boolean;
  stampPos: Pos | null;
  /** 信封上寫過字（寄件人或收件人區） */
  envelopeWritten: boolean;
}

export type MissingCode = 'ADDRESS' | 'INSERT' | 'SEAL' | 'STAMP';

export const MISSING_LABEL: Readonly<Record<MissingCode, string>> = {
  ADDRESS: '確認地址',
  INSERT: '裝進信封',
  SEAL: '封口',
  STAMP: '貼郵票',
};

/** 寄出前還缺什麼（郵戳可以不蓋；硫酸紙信封不貼郵票，壓火漆就是封口） */
export function missing(c: CounterLike): MissingCode[] {
  const m: MissingCode[] = [];
  if (!c.addrOk) m.push('ADDRESS');
  if (!c.inserted) m.push('INSERT');
  else if (!c.sealed) m.push('SEAL');
  if (!c.stampPos && c.env !== 'wax') m.push('STAMP');
  return m;
}

/** 信封鎖定：信放進去、貼了郵票、或信封上寫了字，就不能換信封 */
export function envLocked(c: Pick<CounterLike, 'env' | 'inserted' | 'stampPos' | 'envelopeWritten'>): boolean {
  return (c.inserted && c.env !== 'card') || !!c.stampPos || c.envelopeWritten;
}
