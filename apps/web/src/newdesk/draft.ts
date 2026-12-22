/**
 * 「可編輯」模式的草稿（D-052）：只存在這個瀏覽器。改成「落子無悔」時落到紙上（還是留在瀏覽器，見下面的 D-073），按「結束書寫」或謄寫時才一次寫進後端。
 * 後端的信紙只能追加、不能刪改，所以還能改的內容不能先放上去。
 * 另外記住書桌上的工具、模式、墨色（只是這台瀏覽器的偏好）。
 */
import type { Stroke } from '@manxin/shared';
import type { HeldItem } from '../lib/sheetWriter.ts';

/** 一塊文字：x、y 是左上角（直書是右上角）在信紙上的位置，px（信紙寬 1200） */
export interface Block {
  id: string;
  x: number;
  y: number;
  /** 框裡的字（含一行放不下時自動換的行） */
  text: string;
  /** text 裡哪些換行是自動換的（拉寬時要接回去），沒有＝都是使用者自己按的 */
  soft?: number[];
  /** 使用者拉過寬度：一行最多幾個半格；沒拉過就跟著字數長 */
  w?: number;
}

/** 一條劃線（px） */
export interface Strike {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Draft {
  blocks: Block[];
  /** 手寫筆畫，格式跟後端一樣（座標以紙寬為 1） */
  strokes: Stroke[];
  strikes: Strike[];
}

export const emptyDraft = (): Draft => ({ blocks: [], strokes: [], strikes: [] });
export const hasDraft = (d: Draft): boolean => d.blocks.some((b) => b.text.trim()) || d.strokes.length > 0 || d.strikes.length > 0;

const dkey = (sheetId: string) => 'nd-draft:' + sheetId;

export function loadDraft(sheetId: string): Draft {
  try {
    const d = JSON.parse(localStorage.getItem(dkey(sheetId)) || 'null') as Partial<Draft> | null;
    if (!d) return emptyDraft();
    return { blocks: Array.isArray(d.blocks) ? d.blocks : [], strokes: Array.isArray(d.strokes) ? d.strokes : [], strikes: Array.isArray(d.strikes) ? d.strikes : [] };
  } catch {
    return emptyDraft();
  }
}

/** 回傳 false＝瀏覽器存不下（空間滿了、無痕視窗） */
export function saveDraft(sheetId: string, d: Draft): boolean {
  try {
    if (hasDraft(d)) localStorage.setItem(dkey(sheetId), JSON.stringify(d));
    else localStorage.removeItem(dkey(sheetId));
    return true;
  } catch {
    return false;
  }
}

/*
 * 落子無悔寫的東西（D-073）：也先留在這個瀏覽器，按「完成書寫」或謄寫時才送後端。
 * 存的是還沒送出的操作（打字、移動打字頭、塗改、筆畫），重新開頁面時放回寫入佇列。
 */
const hkey = (sheetId: string) => 'nd-held:' + sheetId;

export function loadHeld(sheetId: string): HeldItem[] {
  try {
    const a = JSON.parse(localStorage.getItem(hkey(sheetId)) || '[]') as unknown;
    return Array.isArray(a) ? (a as HeldItem[]).filter((it) => it && typeof it.id === 'string' && !!it.op) : [];
  } catch {
    return [];
  }
}

/** 回傳 false＝瀏覽器存不下 */
export function saveHeld(sheetId: string, items: HeldItem[]): boolean {
  try {
    if (items.length) localStorage.setItem(hkey(sheetId), JSON.stringify(items));
    else localStorage.removeItem(hkey(sheetId));
    return true;
  } catch {
    return false;
  }
}

export type Tool = 'keyboard' | 'pen';
export type Mode = 'editable' | 'permanent';

export interface DeskUi {
  tool: Tool | null;
  mode: Mode | null;
  color: string;
  /** 用「拍紙」圖樣的信紙（後端沒有這個紙種，存成橫線信紙，圖樣只記在這台瀏覽器） */
  pad: string[];
}

const UKEY = 'nd-desk';
export const DEFAULT_COLOR = '#303b66';

export function loadUi(): DeskUi {
  try {
    const u = JSON.parse(localStorage.getItem(UKEY) || '{}') as Partial<DeskUi>;
    return {
      tool: u.tool === 'keyboard' || u.tool === 'pen' ? u.tool : null,
      mode: u.mode === 'editable' || u.mode === 'permanent' ? u.mode : null,
      color: typeof u.color === 'string' && /^#[0-9a-f]{6}$/i.test(u.color) ? u.color : DEFAULT_COLOR,
      pad: Array.isArray(u.pad) ? u.pad.slice(-50) : [],
    };
  } catch {
    return { tool: null, mode: null, color: DEFAULT_COLOR, pad: [] };
  }
}

export function saveUi(u: DeskUi): void {
  try {
    localStorage.setItem(UKEY, JSON.stringify(u));
  } catch {
    /* 記不住也沒關係 */
  }
}

/**
 * 橡皮擦：把筆畫裡離橡皮擦路徑太近的點拿掉，一筆可能斷成好幾筆。
 * path 與 r 都是以紙寬為 1 的座標。
 */
export function eraseStrokes(strokes: Stroke[], path: [number, number][], r: number): Stroke[] {
  if (!path.length) return strokes;
  const near = (x: number, y: number): boolean => {
    for (let i = 0; i < path.length; i++) {
      const a = path[i]!,
        b = path[Math.min(i + 1, path.length - 1)]!;
      const dx = b[0] - a[0],
        dy = b[1] - a[1];
      const len = dx * dx + dy * dy;
      const t = len ? Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / len)) : 0;
      const ex = a[0] + t * dx - x,
        ey = a[1] + t * dy - y;
      if (ex * ex + ey * ey <= r * r) return true;
    }
    return false;
  };
  const out: Stroke[] = [];
  for (const s of strokes) {
    let cur: Stroke['pts'] = [];
    for (const p of s.pts) {
      if (near(p[0], p[1])) {
        if (cur.length) out.push({ ...s, pts: cur });
        cur = [];
      } else cur.push(p);
    }
    if (cur.length) out.push({ ...s, pts: cur });
  }
  return out;
}
