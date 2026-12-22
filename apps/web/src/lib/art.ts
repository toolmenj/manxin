/**
 * 信封、郵票、郵戳、櫃台小物的畫法（移植自原型 stampArt／pmArt／postmark／envFrontHTML／envBackHTML…）。
 * 回傳 HTML 字串（內容都經過 esc），由元件 innerHTML 掛上去，跟原型一模一樣。
 */
import type { EnvBox, EnvelopeKind, EnvelopeText, Pos, PostmarkId, ReturnPostmark, SheetDTO, StampId, Stroke } from '@manxin/shared';
import { fontCSS, mountSheet, PENS, type ViewSheet } from './paper.ts';
import { ymd, ymd8 } from './time.ts';
import { $, $$, esc, rng, uid } from './util.ts';
import type { Era } from './time.ts';
import type { CardSide } from '../api/client.ts';
import { A } from '../newdesk/art.ts';
import { DEFAULT_COLOR } from '../newdesk/draft.ts';
import { mountReadonly } from '../newdesk/ndPaper.ts';

/** 現在的畫面是不是組員手繪的那一套（main.tsx 設定）；單元測試裡沒有設，走原本的畫法 */
export const slowSkin = (): boolean => typeof document !== 'undefined' && document.documentElement.dataset.skin === 'slow';

export const ENVS: Record<EnvelopeKind, { label: string; sub: string; w: number; h: number; cl: 'strip' | 'glue' | 'wax' | 'none'; ar: number }> = {
  post: { label: '郵政信封', sub: '易撕帶封口', w: 1.05, h: 0.52, cl: 'strip', ar: 2.02 },
  kraft: { label: '牛皮紙信封', sub: '膠貼封口', w: 1.05, h: 0.52, cl: 'glue', ar: 1.99 },
  chinese: { label: '中式直式信封', sub: '膠貼・紅框', w: 0.45, h: 0.86, cl: 'glue', ar: 0.52 },
  // 畫面上的長寬比照組員畫的半透明信封（1073 × 554）；裝不裝得下仍照 w、h 算
  wax: { label: '硫酸紙信封', sub: '火漆封口', w: 0.75, h: 0.55, cl: 'wax', ar: 1.94 },
  custom: { label: '自己上傳', sub: '膠貼封口', w: 1.05, h: 0.52, cl: 'glue', ar: 2.02 },
  // 明信片的長寬比照她畫的 明信片-中.png（1368×862）
  card: { label: '明信片', sub: '不用信封', w: 9, h: 9, cl: 'none', ar: 1368 / 862 },
};
export const STAMPS: Record<StampId, string> = { plum: '梅花', junk: '帆船', bird: '藍鵲', tear: '淚滴', s5: '五分', s6: '六分', s2: '二分', s10: '十分', s7: '七分' };
/** 組員手繪的郵票與信封：櫃台上可以挑的就是這些；舊的畫法只留給以前寄出的信 */
export const ART_STAMPS: StampId[] = ['s5', 's6', 's2', 's10', 's7'];
export const ART_ENVS: EnvelopeKind[] = ['kraft', 'wax'];
const artStampFile = (id: string): string | null => (/^s\d+$/.test(id) ? '邮票' + id.slice(1) : null);
export const PMS: Record<PostmarkId, string> = { date: '圓形日戳', wave: '波浪機戳' };

/** 畫面用的信封（櫃台狀態或寄出時的快照），圖片已換成網址 */
export interface ViewPkg {
  env: EnvelopeKind;
  stamp: StampId;
  stampSrc: string | null;
  pm: PostmarkId;
  pmSrc: string | null;
  skin: string | null;
  stampPos: Pos | null;
  pmPos: Pos | null;
  pmAt: number | null;
  etxt: { from: EnvelopeText; to: EnvelopeText };
  efont?: string;
  /** 明信片的地址寫在哪一面（back＝另一面，空白）；舊資料、還沒選＝null，照信的這一面 */
  cardSide?: CardSide | null;
  /** 櫃台：信已經放進信封了、火漆已經壓好了（硫酸紙信封半透明，裝了信看得到摺好的信；火漆壓在信封中央）。其他畫面不給＝不畫 */
  inserted?: boolean;
  sealed?: boolean;
}

/** 取出資料裡的 cardSide（計數器、收信資料都可能帶；後端沒有這個欄位＝null）。不直接讀 .cardSide，是為了前端單獨套用時不依賴 @manxin/shared 的型別 */
export function sideOf(x: unknown): CardSide | null {
  const s = (x as { cardSide?: unknown } | null | undefined)?.cardSide;
  return s === 'front' || s === 'back' ? s : null;
}

/**
 * 明信片的卡片面：地址寫在信的這一面就照原樣（信的字、格線、貼郵票處）；寫在「另一面」就是同樣外框、裡面空白。
 * blank 的內容用 .ev-blank 蓋掉（styles/skin-slow.css），外框與大小跟信的那面一模一樣。
 */
export function mountCardFace(card: HTMLElement, sheet: ViewSheet, width: number, blank: boolean): void {
  card.classList.toggle('ev-blank', blank);
  if (slowSkin()) {
    mountCardArt(card, sheet, width, blank);
    return;
  }
  mountSheet(card, blank ? { ...sheet, chars: [], strokes: [], cursor: null, bg: null, scan: null } : sheet, width, {});
}

/** 明信片的信紙佔卡片寬的比例：整張卡片都能寫，信紙（寬 1200、高 756）剛好鋪滿卡片（跟書桌的 CARD_DOC 同一個數字） */
const CARD_DOC = 1;

/**
 * 手繪版的明信片：跟書桌一模一樣的疊法——她畫的黑色描邊 明信片-中.png（內部白色、含分隔線、郵票框、三條地址線）＋整張卡片上的字與筆畫。
 * blank：只留描邊，裡面不放字（地址寫在另一面的時候，這一面就是空的地址面）。
 * plain：翻到「另一面」用的——純白，只留她描邊最外面的那一圈，不印分隔線、郵票框與地址線；字與上傳的圖樣照樣疊上去。
 *   她的要求：明信片翻過去那一面是純白或上傳的花樣，不能跟地址面長得一樣。
 */
export function mountCardArt(card: HTMLElement, sheet: ViewSheet, width: number, blank: boolean, plain = false): void {
  const frame = document.createElement('img');
  frame.className = 'cf-frame' + (plain ? ' cf-ring' : '');
  frame.src = A('明信片-中');
  frame.alt = '';
  frame.draggable = false;
  const kids: HTMLElement[] = [];
  if (plain) {
    const white = document.createElement('div');
    white.className = 'cf-white';
    kids.push(white);
  } else kids.push(frame);
  if (!blank) {
    const content = document.createElement('div');
    content.className = 'cf-content';
    const doc = document.createElement('div');
    doc.className = 'cf-doc';
    doc.style.transform = `scale(${(width * CARD_DOC) / 1200})`;
    if (sheet.bg) {
      const bg = document.createElement('img');
      bg.className = 'nd-postcard-custom';
      bg.src = sheet.bg;
      bg.alt = '';
      bg.draggable = false;
      doc.append(bg);
    }
    const host = document.createElement('div');
    host.className = 'cf-host';
    // 書桌的唯讀畫法吃後端的信紙資料；畫面用的信紙（ViewSheet）要用到的欄位都一樣
    mountReadonly(host, sheet as unknown as SheetDTO, DEFAULT_COLOR);
    doc.append(host);
    content.append(doc);
    kids.push(content);
  }
  if (plain) kids.push(frame);
  card.replaceChildren(...kids);
}

export function stampArt(id: StampId | string, src?: string | null): string {
  const frame = (inner: string) =>
    `<svg viewBox="0 0 64 76" class="stp" aria-hidden="true"><rect x="2" y="2" width="60" height="72" fill="#FBFAF4"/><rect x="2" y="2" width="60" height="72" fill="none" stroke="#FBFAF4" stroke-width="5" stroke-dasharray="0 6" stroke-linecap="round"/>${inner}</svg>`;
  // 手繪版：自己上傳的郵票裁成組員郵票的大小，上面疊組員畫的通用遮罩（紙的質感與柔邊）
  if (src && slowSkin()) return `<span class="stp stp-custom"><img src="${esc(src)}" alt="" draggable="false"><i style="background-image:url('${A('邮票遮罩')}')"></i></span>`;
  if (src) return frame(`<image href="${esc(src)}" x="8" y="8" width="48" height="60" preserveAspectRatio="xMidYMid slice"/>`);
  const art = artStampFile(id);
  if (art) return `<img class="stp stp-art" src="${A(art)}" alt="" draggable="false">`;
  const A0: Record<string, string> = {
    plum: `<rect x="8" y="8" width="48" height="60" fill="#F3E3C8"/><path d="M14 66 Q22 52 30 44 Q36 38 44 30" stroke="#5A3A1E" stroke-width="2.4" fill="none"/>${[0, 1, 2, 3, 4]
      .map((i) => {
        const a = i * 1.2566 - 1.57;
        return `<circle cx="${(34 + Math.cos(a) * 6).toFixed(1)}" cy="${(38 + Math.sin(a) * 6).toFixed(1)}" r="5" fill="#C8423A"/>`;
      })
      .join('')}<circle cx="34" cy="38" r="2.6" fill="#E9C25A"/>`,
    junk: `<rect x="8" y="8" width="48" height="60" fill="#CFE0E6"/><path d="M8 56 Q16 52 24 56 T40 56 T56 56 V68 H8Z" fill="#3E6E8E"/><path d="M18 54 H48 L44 60 H22Z" fill="#6B3E1E"/><path d="M32 22 V54" stroke="#6B3E1E" stroke-width="1.6"/><path d="M33 24 L46 50 H33Z" fill="#C9763A" stroke="#6B3E1E"/><path d="M31 28 L20 50 H31Z" fill="#D88A4A" stroke="#6B3E1E"/>`,
    bird: `<rect x="8" y="8" width="48" height="60" fill="#EAF0E2"/><path d="M14 58 Q30 54 50 60" stroke="#6B5A3A" stroke-width="2" fill="none"/><path d="M24 44 Q32 32 44 38 Q48 42 42 48 Q34 52 24 44Z" fill="#2A5DA8"/><circle cx="42" cy="38" r="5" fill="#1A1A1A"/><path d="M46 38 L52 37 L46 40Z" fill="#C8423A"/><path d="M26 46 Q16 56 10 62 M28 46 Q20 58 16 66" stroke="#2A5DA8" stroke-width="3" fill="none" stroke-linecap="round"/>`,
    tear: `<rect x="8" y="8" width="48" height="60" fill="#E8D7B4" stroke="#1A120C" stroke-width="2"/><path d="M32 20 Q44 40 42 50 Q40 60 32 60 Q24 60 22 50 Q20 40 32 20Z" fill="#9BC3D9" stroke="#1A120C" stroke-width="2.4" stroke-linejoin="round"/><path d="M28 46 Q28 54 33 55" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/>`,
  };
  return frame(
    (A0[id] || A0.plum) +
      `<text x="11" y="18" font-size="8" fill="#3B2F1C" font-family="LXGW WenKai TC, serif" font-weight="700">如今也慢</text><text x="53" y="66" font-size="9" text-anchor="end" fill="#3B2F1C" font-family="IBM Plex Mono, monospace">8</text>`,
  );
}

export function pmArt(id: PostmarkId | string, src: string | null | undefined, office: string, t: number): string {
  if (src) return `<img class="pmi" src="${esc(src)}" alt="">`;
  const C = 'rgba(30,30,48,.72)',
    tx = esc(String(office || '').slice(0, 8));
  // 組員畫的圓戳（SLOW STILL，圓心是空的）：直徑上蓋一行打印體的八位阿拉伯數字當日日期（公曆 YYYYMMDD）。
  // 圖 129 × 128，內圈直徑約 78，所以字寬收在 70 左右（textLength 讓八個數字等寬排滿）
  if (id === 'date' && slowSkin())
    return `<svg viewBox="0 0 129 128" class="pmi pmi-art" aria-hidden="true"><image href="${A('邮戳')}" width="129" height="128"/><text x="64.5" y="68.5" text-anchor="middle" dominant-baseline="middle" font-size="13" textLength="68" lengthAdjust="spacing" fill="${C}" font-family="IBM Plex Mono, ui-monospace, monospace" font-weight="600">${ymd8(t)}</text></svg>`;
  if (id === 'wave')
    return `<svg viewBox="0 0 200 80" class="pmi" aria-hidden="true"><g fill="none" stroke="${C}" stroke-width="2.6">${[18, 30, 42, 54, 66].map((y) => `<path d="M80 ${y} q15 -8 30 0 t30 0 t30 0 t30 0"/>`).join('')}<circle cx="38" cy="40" r="32"/></g><text x="38" y="36" text-anchor="middle" font-size="10" fill="${C}" font-family="Noto Sans TC" font-weight="700">${tx}</text><text x="38" y="52" text-anchor="middle" font-size="10" fill="${C}" font-family="IBM Plex Mono">${ymd(t)}</text></svg>`;
  return `<svg viewBox="0 0 90 90" class="pmi" aria-hidden="true"><g fill="none" stroke="${C}" stroke-width="2.6"><circle cx="45" cy="45" r="40"/><circle cx="45" cy="45" r="27"/><line x1="18" y1="38" x2="72" y2="38"/><line x1="18" y1="54" x2="72" y2="54"/></g><text x="45" y="20" text-anchor="middle" font-size="10" fill="${C}" font-family="Noto Sans TC" font-weight="700">${tx}</text><text x="45" y="50" text-anchor="middle" font-size="11" fill="${C}" font-family="IBM Plex Mono">${ymd(t)}</text><text x="45" y="78" text-anchor="middle" font-size="9" fill="${C}" font-family="Noto Sans TC">如今也慢</text></svg>`;
}

/** 退件郵戳：形狀、墨色、日期都由後端依目的地決定（ReturnPostmark），這裡只畫 */
export function returnPostmarkSVG(pm: ReturnPostmark, seed: string): string {
  const r = rng(seed),
    shape = pm.shape,
    col = pm.color;
  const rot = (r() * 30 - 15).toFixed(1),
    id = 'pm' + uid(),
    place = pm.place,
    name = place.length > 12 ? place.slice(0, 12) : place;
  let frame: string;
  if (shape === 0) frame = `<circle cx="80" cy="80" r="62"/><circle cx="80" cy="80" r="46"/>`;
  else if (shape === 1) frame = `<circle cx="80" cy="80" r="62"/><circle cx="80" cy="80" r="58"/><circle cx="80" cy="80" r="44"/>`;
  else if (shape === 2) frame = `<ellipse cx="80" cy="80" rx="72" ry="58"/><ellipse cx="80" cy="80" rx="56" ry="42"/>`;
  else frame = `<polygon points="80,16 138,48 138,112 80,144 22,112 22,48"/><circle cx="80" cy="80" r="44"/>`;
  return `<svg viewBox="0 0 160 160" class="pmark" role="img" aria-label="退件郵戳：${esc(place)} ${esc(pm.date)}" style="transform:rotate(${rot}deg);opacity:.86;filter:url(#inky)">
  <defs><path id="${id}a" d="M28,80 a52,52 0 0,1 104,0"/><path id="${id}b" d="M30,86 a50,50 0 0,0 100,0"/></defs>
  <g fill="none" stroke="${esc(col)}" stroke-width="2.6">${frame}<line x1="38" y1="66" x2="122" y2="66"/><line x1="38" y1="96" x2="122" y2="96"/></g>
  <g fill="${esc(col)}" font-family="Noto Sans TC, sans-serif" font-weight="700">
   <text font-size="12.5" letter-spacing="1"><textPath href="#${id}a" startOffset="50%" text-anchor="middle">${esc(name)}</textPath></text>
   <text font-size="11" letter-spacing="2"><textPath href="#${id}b" startOffset="50%" text-anchor="middle">退件 RETOUR</textPath></text>
   <text x="80" y="87" font-size="16" text-anchor="middle" font-family="IBM Plex Mono, monospace">${esc(pm.date)}</text>
  </g></svg>`;
}

export function stampSVG(box: 'green' | 'red'): string {
  const c = box === 'red' ? '#B3372B' : '#1E6A4A';
  return `<svg viewBox="0 0 64 76" width="64" height="76" aria-label="郵票"><rect x="2" y="2" width="60" height="72" fill="#FBFAF4"/><rect x="2" y="2" width="60" height="72" fill="none" stroke="#FBFAF4" stroke-width="5" stroke-dasharray="0 6" stroke-linecap="round"/><rect x="8" y="8" width="48" height="60" fill="${c}"/><path d="M8 52 L22 36 L30 44 L40 30 L56 50 L56 68 L8 68Z" fill="rgba(255,255,255,.22)"/><circle cx="44" cy="20" r="5" fill="rgba(255,255,255,.5)"/><text x="14" y="24" font-size="11" fill="#FBFAF4" font-family="LXGW WenKai TC, serif" font-weight="700">如今也慢</text><text x="50" y="64" font-size="10" fill="#FBFAF4" text-anchor="end" font-family="IBM Plex Mono, monospace">${box === 'red' ? '限時' : 'NT$8'}</text></svg>`;
}

export function rubberSVG(): string {
  if (slowSkin()) return `<img class="rubber-art" src="${A('印章-收纳')}" alt="" draggable="false">`;
  return `<svg viewBox="0 0 60 80" aria-hidden="true"><rect x="22" y="2" width="16" height="34" rx="8" fill="#8A5A2E"/><ellipse cx="30" cy="6" rx="10" ry="6" fill="#A8723D"/><rect x="8" y="36" width="44" height="14" rx="3" fill="#6B4423"/><rect x="6" y="50" width="48" height="10" rx="2" fill="#2A2A35"/></svg>`;
}

const ZONES: Record<'h' | 'chinese' | 'card', Record<'from' | 'to', [number, number, number, number]>> = {
  // 一般橫式信封的位置：寄件人在左上、小一點；收件人在中間偏右、大一點；郵票在右上角（不照圖上隨手畫的紅線）
  h: { from: [5, 8, 46, 28], to: [33, 46, 60, 44] },
  chinese: { from: [7, 46, 16, 48], to: [37, 14, 26, 68] },
  // 明信片：照她畫的三條地址線（右半、由上往下 63.6%、74.8%、86.1%）：收件人的名字與地址寫在上面兩條、寄件人寫在第三條；郵票照郵票框
  card: { from: [48.2, 79, 46.1, 9.5], to: [48.2, 53.8, 46.1, 19.6] },
};
/**
 * 手繪版的信封（她畫的牛皮紙、硫酸紙）：寄件人在左上角；兩種信封的寄件人、收件人字級與行距一樣、一律靠左。位置分開排：
 * - 牛皮紙：右上角有郵票框。收件人在左下，左邊留的邊跟寄件人一樣寬（左邊 13%；上邊 21%、下邊至少 21%，離她畫的外框遠一點）；不管紙上那條紅線。
 * - 硫酸紙：整張空白，火漆壓在正中央，V 形封蓋的線從左右上角斜斜落到中央。她說預設位置要：預設的字不換行、不壓到 V 線、也不要離線太近。
 *   所以寄件人、收件人都放在 V 線下面那一排（線在中央最低，約 48% 高；字的上緣 62%，離線至少 14%；中央的火漆下緣約 62%，收件人往右放 55% 避開它），
 *   寄件人佔 41% 寬（左邊從 7%）、收件人佔 38% 寬（從 55%，右邊留 7%）；預設的名字、地址大約 12 個中文字、22 個英文字母才換行。
 */
const ART_ZONES: Record<'kraft' | 'wax', Record<'from' | 'to', [number, number, number, number]>> = {
  kraft: { from: [13, 23, 46, 26], to: [13, 52, 64, 27] },
  wax: { from: [7, 62, 41, 20], to: [55, 62, 38, 20] },
};
const zonesOf = (env: EnvelopeKind) => (env === 'chinese' ? ZONES.chinese : env === 'card' ? ZONES.card : (env === 'kraft' || env === 'wax') && slowSkin() ? ART_ZONES[env] : ZONES.h);
/** 信封上「寄件人／收件人」那一塊的位置（佔信封的百分比：左、上、寬、高） */
export const zoneBox = (env: EnvelopeKind, k: 'from' | 'to'): [number, number, number, number] => zonesOf(env)[k];
/** 手繪版的牛皮紙、硫酸紙信封：打字的那一塊可以在信封上任意移動、拉寬縮窄（其他信封照舊固定位置） */
export const boxMovable = (env: EnvelopeKind): boolean => (env === 'kraft' || env === 'wax') && slowSkin();
/** 打字那一塊現在的位置與寬度：被移動過的用移動過的，沒有就是信封預設的位置 */
export const envBoxOf = (env: EnvelopeKind, k: 'from' | 'to', b?: EnvBox | null): EnvBox => {
  if (b) return b;
  const [x, y, w] = zoneBox(env, k);
  return { x, y, w };
};

export interface FrontOpts {
  live?: boolean;
  active?: 'from' | 'to' | null;
  office?: string;
  t?: number;
  stampTaken?: boolean;
}

export function envFrontHTML(pk: ViewPkg, o: FrontOpts = {}): string {
  const E = ENVS[pk.env] || ENVS.kraft,
    Z = zonesOf(pk.env),
    vert = pk.env === 'chinese',
    ff = fontCSS(pk.efont || 'kai');
  let deco = '';
  if (pk.env === 'post') deco = '<span class="ev-band"></span><span class="ev-zip"><i></i><i></i><i></i><i></i><i></i></span>';
  else if (pk.env === 'kraft') deco = '<span class="ev-zip"><i></i><i></i><i></i></span>';
  else if (pk.env === 'chinese') deco = '<span class="ev-frame"></span>';
  const zone = (k: 'from' | 'to') => {
    const [x, y, w, h] = Z[k];
    return `<div class="ez ez-${k}${vert ? ' vert' : ''}${o.active === k ? ' on' : ''}" data-z="${k}" style="left:${x}%;top:${y}%;width:${w}%;height:${h}%"><span class="ez-t" style="font-family:${ff}"></span><canvas class="ez-c"></canvas>${o.live ? `<span class="ez-lbl">${k === 'to' ? '收件人' : '寄件人'}</span>` : ''}</div>`;
  };
  const st = pk.stampPos
    ? `<div class="ev-stamp" style="left:${pk.stampPos.x * 100}%;top:${pk.stampPos.y * 100}%;transform:translate(-50%,-50%) rotate(${pk.stampPos.r}deg)">${o.stampTaken ? '<span class="ghost-stp"></span>' : stampArt(pk.stamp, pk.stampSrc)}</div>`
    : '';
  const pm = pk.pmPos
    ? `<div class="ev-pm" style="left:${pk.pmPos.x * 100}%;top:${pk.pmPos.y * 100}%;transform:translate(-50%,-50%) rotate(${pk.pmPos.r}deg)">${pmArt(pk.pm, pk.pmSrc, o.office || '', pk.pmAt || o.t || Date.now())}</div>`
    : '';
  const skin = pk.env === 'custom' && pk.skin ? `background-image:url(${esc(pk.skin)})` : '';
  // 硫酸紙信封：摺好的信在半透明的信封底下（照她畫的位置），火漆壓在信封中央；不貼郵票、不蓋郵戳
  const fold = pk.env === 'wax' && pk.inserted ? `<img class="ev-fold" src="${A('已折叠信纸')}" alt="" draggable="false">` : '';
  const seal = pk.env === 'wax' && pk.sealed ? '<span class="ev-waxseal"></span>' : '';
  return `<div class="envf ev-${pk.env}" style="aspect-ratio:${E.ar};${skin}">${pk.env === 'card' ? '<div class="ev-card"></div>' : ''}${fold}${deco}${zone('from')}${zone('to')}${seal}${st}${pm}</div>`;
}

export interface BackOpts {
  opened?: boolean;
  waxTaken?: boolean;
}

export function envBackHTML(pk: ViewPkg, r: BackOpts, era: Era): string {
  const E = ENVS[pk.env] || ENVS.kraft;
  const fl =
    E.cl === 'strip'
      ? `<div class="eb-strip${r.opened ? ' gone' : ''}">${r.opened ? '' : '<span class="eb-tab">易撕</span>'}</div>`
      : `<div class="eb-flap${r.opened ? ' open' : ''}"></div>`;
  const wax =
    E.cl !== 'wax'
      ? ''
      : r.waxTaken
        ? '<div class="eb-waxmark"></div>'
        : `<div class="eb-wax">${era === 'minguo' ? '緘' : '慢'}</div>`;
  const skin = pk.env === 'custom' && pk.skin ? `background-image:url(${esc(pk.skin)})` : '';
  return `<div class="envb ev-${pk.env}" style="aspect-ratio:${E.ar};${skin}"><div class="eb-sides"></div>${fl}${wax}</div>`;
}

export function zDraw(c: CanvasRenderingContext2D, s: Stroke, w: number): void {
  const P = PENS[s.pen] || PENS.ball!;
  c.strokeStyle = s.pen === 'pencil' ? '#4A4F55' : s.color;
  c.globalAlpha = P.a;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const p = s.pts;
  for (let i = 1; i < p.length; i++) {
    c.lineWidth = P.w * 0.8 * (P.pr ? 0.5 + p[i]![2] : 1);
    c.beginPath();
    c.moveTo(p[i - 1]![0] * w, p[i - 1]![1] * w);
    c.lineTo(p[i]![0] * w, p[i]![1] * w);
    c.stroke();
  }
  c.globalAlpha = 1;
}

/** 信封上寫的字（打字與手寫） */
export function paintZones(root: ParentNode | null, pk: Pick<ViewPkg, 'etxt'>): void {
  if (!root) return;
  $$<HTMLElement>('.ez', root).forEach((z) => {
    const d = pk.etxt[z.dataset.z as 'from' | 'to'];
    if (!d) return;
    // 有字（打的或手寫的）就不再顯示「收件人／寄件人」的淡灰提示
    z.toggleAttribute('data-has', d.c.length > 0 || d.s.length > 0);
    const t = $<HTMLElement>('.ez-t', z);
    if (t) {
      t.textContent = d.c.join('');
      // 打字那一塊被移動、調過寬度：字改放在她放的位置（手寫的筆畫不動，還是照原本那一塊的座標）。高度跟著字的行數走
      const env = z.closest<HTMLElement>('.envf');
      const moved = d.b && env && (env.classList.contains('ev-kraft') || env.classList.contains('ev-wax'));
      if (moved) {
        const zx = parseFloat(z.style.left),
          zy = parseFloat(z.style.top),
          zw = parseFloat(z.style.width),
          zh = parseFloat(z.style.height);
        t.style.inset = 'auto';
        t.style.left = ((d.b!.x - zx) / zw) * 100 + '%';
        t.style.top = ((d.b!.y - zy) / zh) * 100 + '%';
        t.style.width = (d.b!.w / zw) * 100 + '%';
        t.style.height = 'auto';
        t.style.overflow = 'visible';
      } else {
        ['inset', 'left', 'top', 'width', 'height', 'overflow'].forEach((p) => t.style.removeProperty(p));
      }
    }
    const cv = $<HTMLCanvasElement>('.ez-c', z),
      w = z.clientWidth,
      h = z.clientHeight;
    if (!w || !cv) return;
    const dpr = devicePixelRatio || 1;
    // 手繪版的牛皮紙、硫酸紙信封：信封上哪裡都能手寫，所以畫布鋪滿整張信封（不是只有這一塊），
    // 筆畫的座標還是照這一塊的寬度量；畫的時候把原點挪到這一塊的左上角
    const envEl = z.closest<HTMLElement>('.envf');
    const wide = !!envEl && slowSkin() && (envEl.classList.contains('ev-kraft') || envEl.classList.contains('ev-wax'));
    const cw = wide ? envEl.clientWidth : w,
      ch = wide ? envEl.clientHeight : h,
      ox = wide ? z.offsetLeft : 0,
      oy = wide ? z.offsetTop : 0;
    cv.width = cw * dpr;
    cv.height = ch * dpr;
    cv.style.width = cw + 'px';
    cv.style.height = ch + 'px';
    cv.style.left = -ox + 'px';
    cv.style.top = -oy + 'px';
    cv.dataset.n = String((Number(cv.dataset.n) || 0) + 1); // 重畫過幾次：寫到一半被重畫的話，手寫那邊靠這個知道要補畫
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, ox * dpr, oy * dpr);
    d.s.forEach((s) => zDraw(c, s, w));
  });
}
