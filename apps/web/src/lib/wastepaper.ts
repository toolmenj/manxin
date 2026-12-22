/**
 * 抽屜（字紙冢）裡的舊信紙。D-076：只有「保持完好」一種樣子，揉成團／隨手對摺拿掉了
 * （以前揉過、摺過的舊資料，現在也當成完好的信紙顯示）。
 */
import { slowSkin } from './art.ts';
import { anim, INOUT } from './motion.ts';
import { mountSheet, type ViewSheet } from './paper.ts';
import { el } from './util.ts';

export interface TombView {
  sheet: ViewSheet;
}

/** 抽屜裡的一張舊信紙：平放 */
export function paperObj(it: TombView, w: HTMLElement): HTMLElement {
  if (slowSkin()) {
    // 手繪版：跟書桌上的信紙同一套——白底（信紙垫底-标准）、她畫的黑色外框（信纸）、框裡面是信的字；
    // 框與內容的相對位置跟書桌上一模一樣；整張信紙是 3:4（跟信紙本身同比例），尺寸見 newdesk.css 的 .ds，整張一起縮小（newdesk/Drawer.tsx 的 zoom）。
    const o = el('div', 'flat2 ds');
    o.innerHTML = `<div class="ds-white"></div><div class="ds-white ds-ext"></div><div class="ds-frame"></div><div class="ds-frame ds-ext"></div><div class="ds-bottom"></div><div class="ds-content"><div class="ds-sheet"></div></div>`;
    w.append(o);
    mountSheet(o.querySelector<HTMLElement>('.ds-sheet')!, it.sheet, DS_CONTENT_W);
    return o;
  }
  const o = el('div', 'flat2');
  const th = el('div');
  o.append(th);
  w.append(o);
  mountSheet(th, it.sheet, 140);
  return o;
}

/** 書桌信紙的內容區寬度：1775 × (1 − 2.6% − 7.4%)，內容的位置見 newdesk.css 的 .ds-content（跟書桌的 .nd-paper-content 同一組數字） */
const DS_CONTENT_W = 1597;

/** 從抽屜拿起來看：平放的信紙慢慢移到眼前 */
export async function unfoldFrom(it: TombView, r0: DOMRect, tv: HTMLElement, box: HTMLElement, W: number): Promise<void> {
  const r1 = tv.getBoundingClientRect(),
    g = el('div', 'ghost');
  g.style.cssText = `position:fixed;left:${r1.left}px;top:${r1.top}px;width:${r1.width}px;height:${r1.height}px;z-index:80;pointer-events:none`;
  document.body.append(g);
  const cx = r0.left + r0.width / 2,
    cy = r0.top + r0.height / 2,
    X = r1.left + r1.width / 2;
  void anim(box, [{ opacity: 0 }, { opacity: 0, offset: 0.35 }, { opacity: 1 }], { d: 1200, e: 'ease' });
  const h = el('div');
  g.append(h);
  mountSheet(h, it.sheet, W);
  const dx = cx - X,
    dy = cy - (r1.top + r1.height / 2),
    s0 = r0.width / r1.width;
  await anim(
    g,
    [
      { transform: `translate(${dx}px,${dy}px) scale(${s0}) rotate(-4deg)`, filter: 'drop-shadow(0 4px 4px rgba(30,15,0,.3))' },
      { transform: `translate(${dx * 0.3}px,${dy * 0.3 - 30}px) scale(${(s0 + 1) / 2}) rotate(3deg)`, filter: 'drop-shadow(0 26px 24px rgba(30,15,0,.35))', offset: 0.55 },
      { transform: 'none', filter: 'drop-shadow(0 10px 14px rgba(30,15,0,.3))' },
    ],
    { d: 1100, e: INOUT },
  );
  if (tv.isConnected) tv.style.visibility = 'visible';
  await anim(g, [{ opacity: 1 }, { opacity: 0 }], { d: 160 });
  g.remove();
}

/** 舊信紙收進抽屜時的動作：輕輕拿起來，移走 */
export async function discardMotion(big: HTMLElement): Promise<void> {
  await anim(big, [{ transform: 'none' }, { transform: 'translateY(-10px) rotate(1deg)', offset: 0.3 }, { transform: 'translateY(-4px) rotate(2deg) scale(.92)' }], { d: 800 });
  await anim(big, [{ opacity: 1 }, { opacity: 0, transform: getComputedStyle(big).transform + ' translate(160px,40px)' }], { d: 650, e: 'ease-in' });
}
