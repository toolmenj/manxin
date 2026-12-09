/**
 * 組員畫的抽屜（鋪滿整個畫面）：字紙冢和收藏各是一個抽屜，裡面的東西照透視一排一排躺著，
 * 旁邊的清單列出全部（抽屜畫不下的也在清單裡）。
 */
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { A, boxStyle, SCENE_H, SCENE_W, useViewport } from './art.ts';
import { sfx } from './audio.ts';
import { useLang } from './i18n.ts';
import { Scene, Sprite } from './Scene.tsx';

export type DrawerItem = {
  key: string;
  /** 在抽屜裡佔的大小（原始座標） */
  w: number;
  h: number;
  /** 內容原本是照一般頁面的大小做的，放進抽屜要放大幾倍 */
  zoom?: number;
  node: ReactNode;
};

/** 抽屜底板上可以擺東西的兩排（原始座標，從抽屜圖上量的；底板是斜的，前排比較靠左） */
const ROWS = [
  { y: 300, x0: 830, x1: 2570 },
  { y: 690, x0: 620, x1: 2480 },
];
const GAP = 40;

/** 一排一排擺；擺不下的不畫（清單裡還有） */
function place(items: DrawerItem[]): { it: DrawerItem; x: number; y: number }[] {
  const out: { it: DrawerItem; x: number; y: number }[] = [];
  let r = 0,
    x = ROWS[0]!.x0;
  for (const it of items) {
    while (r < ROWS.length && x + it.w > ROWS[r]!.x1) {
      r++;
      if (r < ROWS.length) x = ROWS[r]!.x0;
    }
    if (r >= ROWS.length) break;
    out.push({ it, x, y: ROWS[r]!.y + (out.length % 2 ? 18 : 0) });
    x += it.w + GAP;
  }
  return out;
}

export function DrawerStage({ label, items, onClose, children }: { label: string; items: DrawerItem[]; onClose: () => void; children: ReactNode }) {
  const { t } = useLang();
  const vp = useViewport();

  // 拉開抽屜的聲音
  useEffect(() => sfx('paper'), []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      // 正在看一封信（彈窗開著）時，Esc 是關彈窗，不是關抽屜
      if (e.key === 'Escape' && !document.getElementById('modal')) onClose();
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [onClose]);

  // 抽屜的圖整個縮放到畫面放得下（直的畫面留下半部給清單）
  const portrait = vp.w / vp.h < 1.1;
  // 橫的畫面清單放在抽屜右邊（留 330px），不蓋住抽屜裡的東西
  const s = portrait ? Math.min((vp.w * 0.96) / SCENE_W, (vp.h * 0.5) / SCENE_H) : Math.min((vp.w - 330) / SCENE_W, (vp.h * 0.94) / SCENE_H);

  return createPortal(
    <Scene className="nd-drawer-page">
      <section className="nd-drawer-scene" role="dialog" aria-label={label} onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
        <div className="nd-drawer-stage" style={{ width: SCENE_W * s, height: SCENE_H * s }}>
          <div className="nd-drawer-art" style={{ transform: `scale(${s})` }}>
            <img className="nd-asset" src={A('抽屉-最下')} alt="" draggable={false} style={boxStyle('抽屉-最下', 1)} />
            {place(items).map(({ it, x, y }, i) => (
              <div key={it.key} className="nd-drawer-item" style={{ left: x, top: y, width: it.w, height: it.h, zIndex: 2 + i }}>
                <div className="nd-drawer-zoom" style={{ transform: `scale(${it.zoom ?? 1})`, width: it.w / (it.zoom ?? 1), height: it.h / (it.zoom ?? 1) }}>
                  {it.node}
                </div>
              </div>
            ))}
            <img className="nd-asset nd-drawer-top" src={A('抽屉-最上')} alt="" draggable={false} style={boxStyle('抽屉-最上', 40)} />
          </div>
        </div>
        <div className="nd-drawer nd-drawer-panel">
          <Sprite name="叉" label={t('close')} onClick={onClose} className="nd-drawer-close" />
          {children}
        </div>
      </section>
    </Scene>,
    // 掛在 #root 底下（它自己是一層）：蓋住頁首，但看信的彈窗還是在它上面
    document.getElementById('root') ?? document.body,
  );
}
