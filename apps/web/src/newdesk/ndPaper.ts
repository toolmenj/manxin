/**
 * 新書桌的信紙：格子的位置、把後端的字與筆畫畫上去、把點擊位置換成格子。
 *
 * 信紙在畫面上固定是 1200 px 寬（信紙高 1600、明信片高 756），再整張縮放。
 * 格子的位置跟其他頁面共用同一份（lib/paper.ts 的 paperBox，量自組員的信紙圖，D-061）：
 * 這樣在新書桌寫的字與筆畫，到郵局、收信那些頁面看到的位置才會一致。
 */
import { canMoveTo, charWidth, gridCursor, inkOf, layoutFlow, nextFreeInRow, normCursor, paperGrid, type Cell, type CharCell, type PaperGrid, type PaperRef, type SheetContent, type SheetDTO, type Stroke } from '@manxin/shared';
import { fontCSS, loadFont, paperBox, strokeDraw } from '../lib/paper.ts';

export const DOC_W = 1200;
export const docH = (kind: PaperRef['kind']): number => (kind === 'postcard' ? 756 : 1600);
/** 紙寬的 1/100 是幾 px */
const U = DOC_W / 100;

export interface Layout {
  g: PaperGrid;
  /** 半格的長度、行距、字級（px） */
  uw: number;
  lh: number;
  fs: number;
  /** 橫書：內文左上角；直書：x0 是內文「右」邊、y0 是上邊 */
  x0: number;
  y0: number;
}

export function layoutOf(p: PaperRef): Layout {
  const g = paperGrid(p);
  const b = paperBox(p);
  return { g, uw: (b.inl * U) / g.units, lh: b.lh * U, fs: b.fs * U, x0: b.x0 * U, y0: b.y0 * U };
}

/**
 * 橫線信紙：字不放在兩條線的正中間，而是往下靠近底下那條線（像真的寫在線上）。
 * 回傳要往下移幾 px；格子紙、直書、明信片不移。
 */
export function rowDrop(p: PaperRef, L: Layout = layoutOf(p)): number {
  if (L.g.vertical || p.kind === 'postcard' || p.style === 'grid') return 0;
  // 字的墨跡底部大約在字框底部往上 fs 的四分之一（量過截圖），所以要再多往下 0.2 個字高才會貼近線
  return (L.lh - L.fs) / 2 + L.fs * 0.2;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 第 r 行、第 u 個半格起、佔 n 個半格的範圍（px，信紙左上角為原點） */
export function cellRect(L: Layout, r: number, u: number, n: number): Rect {
  return L.g.vertical ? { x: L.x0 - (r + 1) * L.lh, y: L.y0 + u * L.uw, w: L.lh, h: n * L.uw } : { x: L.x0 + u * L.uw, y: L.y0 + r * L.lh, w: n * L.uw, h: L.lh };
}

/** 紙上的一點（px）落在哪一格；超出範圍就貼到最近的格子（信紙、明信片整張都能寫） */
export function cellAt(_p: PaperRef, L: Layout, x: number, y: number): Cell {
  const g = L.g;
  let along: number, across: number;
  if (g.vertical) {
    along = y - L.y0;
    across = L.x0 - x;
  } else {
    along = x - L.x0;
    across = y - L.y0;
  }
  const fin = (v: number) => (Number.isFinite(v) ? v : 0);
  const row = Math.min(g.maxRows - 1, Math.max(0, fin(Math.floor(across / L.lh))));
  const u = Math.min(g.units - 2, Math.max(0, fin(2 * Math.floor(along / (2 * L.uw)))));
  return [row, u];
}

/** 把打字頭移到 want：有字就往後找同一行的空格。回傳實際可以停的格子；不行就 null */
export function freeCell(c: SheetContent, p: PaperRef, want: Cell): Cell | null {
  const err = canMoveTo(c, p, want);
  if (!err) return want;
  return err === 'MOVE_OCCUPIED' ? nextFreeInRow(c, p, want) : null;
}

/** 每個字落在哪一格（沒移過打字頭的信紙沒有 p，照同一套規則排出來） */
export function placed(sh: Pick<SheetDTO, 'chars' | 'cursor' | 'kind' | 'style'>): { chars: CharCell[]; cursor: Cell } {
  const g = paperGrid(sh);
  if (sh.cursor) return { chars: sh.chars, cursor: normCursor(sh.cursor, g) };
  const f = layoutFlow(sh.chars, g);
  return { chars: f.chars, cursor: normCursor(f.cursor, g) };
}

const INK = 'rgba(46,52,58,.9)';

/** 塗改（劃線、叉、塗黑、貼膠帶）的底圖與字色 */
function markStyle(o: CharCell, vertical: boolean): { image: string; hide: boolean } {
  const lg = (g: string) => `linear-gradient(${vertical ? '90deg,' : ''}${g})`;
  let layers: string[] = [],
    hide = false;
  for (const m of o.m) {
    if (m.t === 'tape') {
      layers = ['linear-gradient(#F6F6F1,#F6F6F1)'];
      hide = true;
    } else if (m.t === 'blk') {
      layers = [`linear-gradient(${INK},${INK})`];
      hide = true;
    } else if (m.t === 's1') layers.unshift(lg(`transparent 46%,${INK} 46% 54%,transparent 54%`));
    else if (m.t === 's2') layers.unshift(lg(`transparent 36%,${INK} 36% 42%,transparent 42% 58%,${INK} 58% 64%,transparent 64%`));
    else if (m.t === 'x') layers.unshift(`linear-gradient(to top right,transparent 47%,${INK} 47% 53%,transparent 53%)`, `linear-gradient(to bottom right,transparent 47%,${INK} 47% 53%,transparent 53%)`);
  }
  return { image: layers.join(','), hide };
}

/** 一串連在一起的英數半形字（含空白）：佔 n 個半格，字照自己的寬度排，整串不超出這 n 格 */
interface Run {
  el: HTMLElement;
  kids: { i: number; el: HTMLElement }[];
  n: number;
  x: number;
  y: number;
  h: number;
}

/**
 * 英數字不再一字硬塞一個半格（m 很擠、i 很鬆），而是照字形本來的寬度連著排；
 * 格子還是一字一個半格（換行、打字頭、不疊打的規則不變），所以整串排出來比它佔的格子短就靠左留白，
 * 比格子長（m、w 很多的字、打字機字型）就把字距收緊到剛好塞進去。
 */
function fitRuns(runs: Run[]): void {
  for (const r of runs) {
    r.el.style.letterSpacing = '';
    const natural = r.el.offsetWidth;
    const room = r.n * (r.el.dataset.uw ? parseFloat(r.el.dataset.uw) : 0);
    if (natural > 0 && room > 0 && natural > room + 0.5) r.el.style.letterSpacing = `${(room - natural) / r.n}px`;
  }
}

/**
 * 把字畫進 host（絕對定位的 span）。回傳每個字的範圍，劃線塗改時用來判斷劃到哪些字。
 * 全形字一字一個 span；連在一起的英數半形字合成一串（見 fitRuns）。
 * 顏色只存在這台瀏覽器（後端的字沒有顏色欄位），其他頁面看到的是預設墨色。
 */
export function renderChars(host: HTMLElement, sh: SheetDTO, opt: { caret: boolean; color: string }): { i: number; r: Rect }[] {
  const L = layoutOf(sh);
  const { chars, cursor } = placed(sh);
  const drop = rowDrop(sh, L);
  loadFont(sh.font, sh.fontUrl);
  host.style.fontFamily = fontCSS(sh.font);
  host.style.fontSize = L.fs + 'px';
  host.style.color = opt.color;
  const v = L.g.vertical;
  const f = document.createDocumentFragment();
  const boxes: { i: number; r: Rect }[] = [];
  const runs: Run[] = [];
  const natural = (o: CharCell) => !!o.p && !v && o.c !== '\n' && charWidth(o.c, L.g) === 1;
  const paint = (el: HTMLElement, o: CharCell) => {
    if (!o.m.length) return;
    const m = markStyle(o, v);
    if (m.image) el.style.backgroundImage = m.image;
    if (m.hide) el.style.color = 'transparent';
  };
  let i = 0;
  while (i < chars.length) {
    const o = chars[i]!;
    if (!o.p || o.c === '\n') {
      i++;
      continue;
    }
    if (natural(o)) {
      // 往後收：同一行、一格接一格的半形字
      let j = i + 1;
      while (j < chars.length && natural(chars[j]!) && chars[j]!.p![0] === o.p[0] && chars[j]!.p![1] === chars[j - 1]!.p![1] + 1) j++;
      const group = chars.slice(i, j);
      if (group.some((c) => inkOf(c) || c.m.length)) {
        const r0 = cellRect(L, o.p[0], o.p[1], group.length);
        const el = document.createElement('span');
        el.className = 'nd-run';
        el.dataset.uw = String(L.uw);
        el.style.cssText = `left:${r0.x}px;top:${r0.y + drop}px;height:${r0.h}px;line-height:${r0.h}px`;
        const kids: Run['kids'] = [];
        group.forEach((c, k) => {
          const s = document.createElement('span');
          s.className = 'nd-rc';
          s.dataset.i = String(i + k);
          s.textContent = c.c === '\t' ? ' ' : c.c;
          s.style.height = r0.h + 'px';
          paint(s, c);
          kids.push({ i: i + k, el: s });
          el.append(s);
        });
        runs.push({ el, kids, n: group.length, x: r0.x, y: r0.y, h: r0.h });
        f.append(el);
      }
      i = j;
      continue;
    }
    if (inkOf(o) || o.m.length) {
      const r = cellRect(L, o.p[0], o.p[1], charWidth(o.c, L.g));
      const s = document.createElement('span');
      s.className = 'nd-c';
      s.dataset.i = String(i);
      s.textContent = o.c;
      s.style.cssText = `left:${r.x}px;top:${r.y + drop}px;width:${r.w}px;height:${r.h}px`;
      paint(s, o);
      boxes.push({ i, r });
      f.append(s);
    }
    i++;
  }
  if (opt.caret) {
    const r = cellRect(L, cursor[0], cursor[1], 2);
    const c = document.createElement('span');
    c.className = 'nd-caret';
    c.style.cssText = v ? `left:${r.x + 4}px;top:${r.y}px;width:${r.w - 8}px;height:3px` : `left:${r.x}px;top:${r.y + 4 + drop}px;width:3px;height:${r.h - 8}px`;
    f.append(c);
  }
  host.replaceChildren(f);
  // 量字串的實際寬度（要已經在畫面上才量得到）；字型還在載入就等載完再量一次
  const kidBoxes = runs.flatMap((r) => r.kids.map((k) => ({ run: r, el: k.el, box: { i: k.i, r: { x: r.x, y: r.y, w: L.uw, h: r.h } } })));
  boxes.push(...kidBoxes.map((k) => k.box));
  const measure = () => {
    fitRuns(runs);
    for (const k of kidBoxes) k.box.r = { x: k.run.x + k.el.offsetLeft, y: k.run.y, w: k.el.offsetWidth || L.uw, h: k.run.h };
  };
  measure();
  if (runs.length && document.fonts?.ready)
    void document.fonts.ready.then(() => {
      if (runs[0]!.el.isConnected) measure();
    });
  return boxes;
}

/** 打字頭現在在哪（px），給隱藏的輸入框對位用（輸入法的候選字會跟著） */
export function caretRect(sh: SheetDTO): Rect {
  const L = layoutOf(sh);
  const c = gridCursor({ chars: sh.chars, strokes: sh.strokes, scan: sh.scan, cursor: sh.cursor ?? null }, sh);
  const n = normCursor(c, L.g);
  return cellRect(L, Math.min(n[0], L.g.maxRows - 1), n[1], 2);
}

/** 筆畫（座標以紙寬為 1）畫到 1200 px 寬的畫布上；畫法跟其他頁面同一個函式 */
export function drawStrokes(ctx: CanvasRenderingContext2D, strokes: readonly Stroke[], h: number, clear = true): void {
  if (clear) ctx.clearRect(0, 0, DOC_W, h);
  for (const s of strokes) strokeDraw(ctx, s, DOC_W);
}

/** 一張信紙（唯讀）畫成一個 1200 px 寬的元素，外面再自己縮放：桌邊的「參考」用 */
export function mountReadonly(host: HTMLElement, sh: SheetDTO, color: string): void {
  const h = docH(sh.kind);
  host.style.width = DOC_W + 'px';
  host.style.height = h + 'px';
  const layer = document.createElement('div');
  layer.className = 'nd-chars';
  const cv = document.createElement('canvas');
  cv.className = 'nd-ink';
  cv.width = DOC_W;
  cv.height = h;
  host.replaceChildren(layer, cv);
  renderChars(layer, sh, { caret: false, color });
  const ctx = cv.getContext('2d');
  if (ctx) drawStrokes(ctx, sh.strokes, h);
}
