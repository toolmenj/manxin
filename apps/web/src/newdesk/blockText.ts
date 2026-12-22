/**
 * 文字貼紙裡的字：使用者打的原文（logical）與畫在框裡的樣子（display）。
 * 一行放不下的字會換行，這個換行叫「軟換行」，只存在 display 裡；使用者自己按的 Enter 是「硬換行」，兩邊都有。
 * 拉寬貼紙的時候要把軟換行拿掉再重新排，所以得記得哪些換行是軟的。
 * 紙上的格子一個全形字佔 2 個半格（引擎的 charWidth），行寬用半格計。
 */

export interface Wrapped {
  /** 真的放進框裡的字（超出紙的部分已經被拿掉） */
  logical: string;
  /** 框裡的字（軟換行已經加進去） */
  text: string;
  /** 軟換行在 text 裡的位置 */
  soft: number[];
  /** 軟換行在 logical 裡插在第幾個字前面 */
  softAt: number[];
  /** 有字因為紙放不下被拿掉 */
  cut: boolean;
}

/** cap：一行幾個半格；room：最多幾行；width：一個字佔幾個半格 */
export function wrapText(logical: string, cap: number, room: number, width: (ch: string) => number): Wrapped {
  let text = '',
    kept = '',
    used = 0,
    line = 0,
    cut = false;
  const soft: number[] = [],
    softAt: number[] = [];
  for (const ch of logical) {
    if (ch === '\n') {
      if (line + 1 >= room) {
        cut = true;
        continue;
      }
      line++;
      used = 0;
      text += ch;
      kept += ch;
      continue;
    }
    const w = width(ch);
    if (used > 0 && used + w > cap) {
      if (line + 1 >= room) {
        cut = true;
        continue;
      }
      line++;
      used = 0;
      soft.push(text.length);
      softAt.push(kept.length);
      text += '\n';
    }
    text += ch;
    kept += ch;
    used += w;
  }
  return { logical: kept, text, soft, softAt, cut };
}

/** 拿掉軟換行，剩下使用者打的原文 */
export function unwrap(text: string, soft: ReadonlySet<number> | readonly number[]): string {
  const s = soft instanceof Set ? soft : new Set(soft);
  let out = '';
  for (let i = 0; i < text.length; i++) if (!s.has(i)) out += text[i];
  return out;
}

/**
 * 使用者在框裡改了字（prev＝上次整理好的樣子，now＝瀏覽器現在的內容）：算出改完之後的原文，與游標在原文的第幾個字。
 * 只刪到一個軟換行時（在行首按倒退鍵），等於刪掉它前面那個字（按 Delete 則是後面那個）。
 */
export function editedLogical(prev: { text: string; soft: readonly number[] }, now: string, inputType = ''): { logical: string; caret: number } {
  const pd = prev.text;
  const before = (i: number) => prev.soft.filter((k) => k < i).length;
  const m = Math.min(pd.length, now.length);
  let p = 0;
  while (p < m && pd[p] === now[p]) p++;
  let s = 0;
  while (s < m - p && pd[pd.length - 1 - s] === now[now.length - 1 - s]) s++;
  const pl = unwrap(pd, prev.soft);
  let from = p - before(p);
  let to = pd.length - s - before(pd.length - s);
  const ins = now.slice(p, now.length - s);
  if (!ins && to === from && pd.length - s > p) {
    if (inputType === 'deleteContentForward') to = Math.min(pl.length, to + 1);
    else from = Math.max(0, from - 1);
  }
  return { logical: pl.slice(0, from) + ins + pl.slice(to), caret: from + ins.length };
}

/** 原文的第 i 個字在框裡是第幾個位置（游標在軟換行上時，算在下一行的開頭） */
export const displayIndex = (i: number, softAt: readonly number[]): number => i + softAt.filter((k) => k <= i).length;

/** 框裡的第 i 個位置，對應到原文的第幾個字 */
export const logicalIndex = (i: number, soft: readonly number[]): number => i - soft.filter((k) => k < i).length;
