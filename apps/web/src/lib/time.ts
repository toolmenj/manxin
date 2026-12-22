/**
 * 時間顯示（只負責「怎麼寫出來」，不計算任何物流時間）。
 * 一律以使用者自己的時區顯示（瀏覽器的時區＝使用者所在地），年份一律公曆（西元）。
 */
import { getLang } from '../newdesk/i18n.ts';
import { p2 } from './util.ts';

export const H = 3600e3;
export const D = 24 * H;

/** 顯示用的時區（IANA 名稱）。預設取瀏覽器的；測試或日後要固定時區時用 setDisplayZone */
let zone: string | undefined;
export const displayZone = (): string => zone ?? (Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC');
export function setDisplayZone(z: string | undefined): void {
  zone = z;
  fmtCache = null;
}

export interface TpeParts {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
  /** 0=週日 */
  wd: number;
}

let fmtCache: Intl.DateTimeFormat | null = null;
const WD: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

/** 這個時間點在使用者所在時區的年月日時分秒（函式名沿用，不再是臺北） */
export function tpe(t: number): TpeParts {
  // 指定公曆與阿拉伯數字：有些瀏覽器會跟著系統的曆法（例如民國紀年），這裡不管系統怎麼設，年份一律是公曆
  fmtCache ??= new Intl.DateTimeFormat('en-US-u-ca-gregory-nu-latn', {
    timeZone: displayZone(),
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    weekday: 'short',
  });
  const o: Record<string, string> = {};
  for (const p of fmtCache.formatToParts(t)) o[p.type] = p.value;
  return { y: +o.year!, mo: +o.month!, d: +o.day!, h: +o.hour!, mi: +o.minute!, s: +o.second!, wd: WD[o.weekday!]! };
}

const WK_BY_LANG: Record<string, string[]> = {
  'zh-CN': [...'日一二三四五六'],
  'zh-TW': [...'日一二三四五六'],
  ja: [...'日月火水木金土'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
};

/** fmt()：2026/10/14（三） 21:05 */
export function fmt(t: number, o: { wk?: boolean; time?: boolean } = {}): string {
  const d = tpe(t);
  let s = `${d.y}/${p2(d.mo)}/${p2(d.d)}`;
  if (o.wk !== false) s += getLang() === 'en' ? ` ${WK_BY_LANG.en![d.wd]}` : `（${WK_BY_LANG[getLang()]![d.wd]}）`;
  if (o.time !== false) s += ` ${p2(d.h)}:${p2(d.mi)}`;
  return s;
}

/** 2026.10.14 */
export function ymd(t: number): string {
  const d = tpe(t);
  return `${d.y}.${p2(d.mo)}.${p2(d.d)}`;
}

/**
 * 20261221：公曆八位數字（組員手繪的圓形日戳上那一行打印體日期）。時間以使用者所在時區換算。
 */
export function ymd8(t: number): string {
  const d = tpe(t);
  return `${d.y}${p2(d.mo)}${p2(d.d)}`;
}

/** 倒數：1:02:03 或 02:03 */
export function dur(ms: number): string {
  ms = Math.max(0, ms);
  const h = Math.floor(ms / H),
    m = Math.floor((ms % H) / 6e4),
    s = Math.floor((ms % 6e4) / 1e3);
  return h ? `${h}:${p2(m)}:${p2(s)}` : `${p2(m)}:${p2(s)}`;
}

export function hrs(ms: number): string {
  const h = Math.round(ms / H);
  const l = getLang();
  if (l === 'en') return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : `${h} h`;
  if (l === 'ja') return h >= 24 ? `${Math.floor(h / 24)}日${h % 24}時間` : `${h}時間`;
  const [dd, hh] = l === 'zh-CN' ? ['天', '小时'] : ['天', '小時'];
  return h >= 24 ? `${Math.floor(h / 24)} ${dd} ${h % 24} ${hh}` : `${h} ${hh}`;
}

/** 國字數字（舊版復古年代的時鐘） */
export function cn(n: number): string {
  const d = '〇一二三四五六七八九';
  if (n < 10) return d[n]!;
  if (n < 20) return '十' + (n % 10 ? d[n % 10] : '');
  if (n < 100) return d[Math.floor(n / 10)] + '十' + (n % 10 ? d[n % 10] : '');
  const h = Math.floor(n / 100),
    r = n % 100;
  return d[h] + '百' + (r === 0 ? '' : r < 10 ? '零' + d[r] : cn(r));
}

/** 公元年份逐位讀：2026 → 二〇二六 */
export function cnYear(y: number): string {
  return String(y)
    .split('')
    .map((c) => '〇一二三四五六七八九'[Number(c)])
    .join('');
}

export type Era = '80s' | 'minguo' | 'doodle' | 'map';

/** 頁首的模擬時間，各年代各自的寫法 */
export function clockTxt(t: number, era: Era): string {
  const d = tpe(t);
  if (era === 'doodle' || era === 'map') return `${d.y}年${d.mo}月${d.d}日 ${p2(d.h)}:${p2(d.mi)}`;
  if (era === 'minguo') return `${cnYear(d.y)}年${cn(d.mo)}月${cn(d.d)}日　${cn(d.h)}時${cn(d.mi)}分`;
  return `${d.y}.${p2(d.mo)}.${p2(d.d)}　${p2(d.h)}:${p2(d.mi)}`;
}
