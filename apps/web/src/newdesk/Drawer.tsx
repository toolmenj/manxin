/**
 * 組員畫的抽屜（鋪滿整個畫面）。位置全照 assets.json（2717 × 1698 的原始座標），整個畫面等比縮放，不挪位、不縮小、不加清單視窗：
 *   抽屉-最下（底層）→ 抽屜裡的東西 → 抽屉-最上（抽屜前緣與外框，蓋在東西上面）。
 * 信封：用她畫的「抽屉-信封例1」「抽屉-信封例2」疊著放（一種信封一個位置，同一種的疊在上面、錯開一點）。
 * 其他東西（舊信紙、郵票、火漆）：照那兩個例子的透視（往左斜的平行四邊形）拉斜，零散放在抽屜中間，不靠邊。
 */
import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { A, M, SCENE_H, SCENE_W, useViewport } from './art.ts';
import { sfx } from './audio.ts';
import { useLang } from './i18n.ts';
import { Scene, Sprite } from './Scene.tsx';
import { hash } from '../lib/util.ts';

export type DrawerItem = {
  key: string;
  /** 在抽屜裡佔的大小（原始座標） */
  w: number;
  h: number;
  /** 內容原本是照一般頁面的大小做的，放進抽屜要放大幾倍 */
  zoom?: number;
  node: ReactNode;
  /** 信封：1＝例1（白信封、火漆），2＝例2（牛皮紙）。信封圖本身已經畫好透視，不再拉斜 */
  env?: 1 | 2;
  /** 小東西（郵票、火漆）放在舊信紙上面 */
  top?: boolean;
};

/** 例1、例2 的原位置（assets.json）與疊上去的錯開量：例1 往右下，例2 往左上（例2 的下緣被抽屜前緣蓋住，往上才看得到） */
const SLOT = {
  1: { art: '抽屉-信封例1', dx: 36, dy: 18 },
  2: { art: '抽屉-信封例2', dx: -40, dy: -28 },
} as const;
/**
 * 抽屜裡紙的相對大小，全照她畫的圖量（不自己拿主意），基準＝硫酸紙信封「抽屉-信封例1」的寬：
 *   信紙對信封：柜台那組「已折叠信纸」1005 ÷「信封-透」1069 ＝ 0.94（幾乎等寬，只窄一點點）
 *   明信片對信紙：書桌那組「明信片-中」1361 ÷「信纸」1752 ＝ 0.777
 * 信紙高度照舊信紙版面 1830 × 2330；明信片照她的描邊 1368 × 862。
 */
const REF_ENV_W = M['抽屉-信封例1']!.w;
export const SHEET_W = Math.round(REF_ENV_W * (1005 / 1069));
export const SHEET_H = Math.round((SHEET_W * 2330) / 1830);
export const CARD_DW = Math.round(SHEET_W * (1361 / 1752));
export const CARD_DH = Math.round((CARD_DW * 862) / 1368);
/** 其他東西散放的範圍（原始座標）：抽屜中間，離四邊都留一段 */
const FLOOR = { x0: 980, x1: 2160, y0: 420, y1: 930 };

/**
 * 例1、例2 從量出來的左緣、右緣斜率（每往下 1px 往左移多少）：例1 約 0.40／0.20，例2 約 0.20／0.15，
 * 兩個例子的中心（x≈1076、x≈2049）之間線性內插，超出範圍就夾住。
 */
const shearAt = (cx: number): number => Math.max(-0.4, Math.min(-0.14, -0.3 + 0.000133 * (cx - 1076)));
/** 例子的高度大約是平面圖的 0.97 倍（斜著看變扁一點） */
const SQUASH = 0.97;

/**
 * 抽屜地板的範圍（原始座標，照 抽屉-最下／最上 量的）：後牆底線 y≈265，前緣 y≈1128；
 * 左邊那條斜線從 (800,268) 往左下到 (330,1130)，右邊從 (2640,268) 往下到 (2505,1128)。
 * 東西必須整張躺在這個梯形裡面（四個角都在裡面），不能壓到後牆底線、也不能超出左右牆邊。
 */
export const FL = { back: 290, front: 1095, margin: 60 };
export const edgeL = (y: number): number => 800 - 0.545 * (y - 268) + FL.margin;
export const edgeR = (y: number): number => 2640 - 0.157 * (y - 268) - FL.margin;

/** 把中心 (cx,cy)、大小 w×h、拉斜 shear 的一張東西挪進地板：四個角都在梯形裡 */
function fit(cx: number, cy: number, w: number, h: number, shear: number): [number, number] {
  for (let i = 0; i < 8; i++) {
    const cs = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => ({ x: cx + (sx * w) / 2 + shear * ((sy * h) / 2), y: cy + (sy * h * SQUASH) / 2 })));
    const top = Math.min(...cs.map((c) => c.y));
    const bot = Math.max(...cs.map((c) => c.y));
    if (top < FL.back) cy += FL.back - top;
    else if (bot > FL.front) cy -= bot - FL.front;
    const left = Math.max(0, ...cs.map((c) => edgeL(c.y) - c.x));
    const right = Math.max(0, ...cs.map((c) => c.x - edgeR(c.y)));
    if (left > 0) cx += left;
    else if (right > 0) cx -= right;
    if (!left && !right && top >= FL.back && bot <= FL.front) break;
  }
  return [cx, cy];
}

export const SHEET_SQUASH = SQUASH;
export type Placed = { it: DrawerItem; x: number; y: number; z: number; shear: number };

export function place(items: DrawerItem[]): Placed[] {
  const out: Placed[] = [];
  const used = { 1: 0, 2: 0 };
  // 信封疊在例子的位置，壓在舊信紙上面（硫酸紙信封看得到下面的信紙）；郵票、火漆是小東西，放在最上面
  for (const it of items.filter((i) => i.env)) {
    const s = SLOT[it.env!];
    const m = M[s.art]!;
    const k = used[it.env!]++ % 6;
    out.push({ it, x: m.x + s.dx * k, y: m.y + s.dy * k, z: 200 + k, shear: 0 });
  }
  const rest = items.filter((i) => !i.env);
  // 舊信紙在下、郵票火漆在上；用 key 的雜湊決定落點，同一個東西每次開抽屜都在同一個地方
  const order = [...rest.filter((i) => !i.top), ...rest.filter((i) => i.top)];
  // 零散放在抽屜中間那一塊（FLOOR），不靠邊：東西少的時候整組置中，不是擠在左上角；東西多了才排滿五欄
  const n0 = order.length;
  const cols = Math.min(5, Math.max(1, n0));
  const rows = Math.max(1, Math.ceil(n0 / cols));
  const cw = Math.min((FLOOR.x1 - FLOOR.x0) / cols, 340);
  const ch = Math.min((FLOOR.y1 - FLOOR.y0) / rows, 300);
  const gx = (FLOOR.x0 + FLOOR.x1) / 2 - (cw * cols) / 2;
  const gy = (FLOOR.y0 + FLOOR.y1) / 2 - (ch * rows) / 2;
  order.forEach((it, n) => {
    const col = n % cols,
      row = Math.floor(n / cols);
    const h = hash(it.key);
    const jx = ((h % 100) / 100 - 0.5) * cw * 0.5;
    const jy = (((h >> 7) % 100) / 100 - 0.5) * ch * 0.5;
    const sh = shearAt(gx + cw * (col + 0.5) + jx);
    const [cx, cy] = fit(gx + cw * (col + 0.5) + jx, gy + ch * (row + 0.5) + jy, it.w, it.h, sh);
    out.push({ it, x: Math.round(cx - it.w / 2), y: Math.round(cy - it.h / 2), z: (it.top ? 300 : 10) + n, shear: sh });
  });
  return out;
}

export function DrawerStage({ label, items, onClose }: { label: string; items: DrawerItem[]; onClose: () => void }) {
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

  // 跟封面、書桌同一套：整個 2717 × 1698 的畫面等比縮放放進視窗，置中
  const s = Math.min(vp.w / SCENE_W, vp.h / SCENE_H);

  return createPortal(
    <Scene className="nd-drawer-page">
      <section className="nd-drawer-scene" role="dialog" aria-label={label}>
        <div className="nd-drawer-stage" style={{ width: SCENE_W * s, height: SCENE_H * s }}>
          <div className="nd-drawer-art" style={{ transform: `scale(${s})` }}>
            <Pic name="抽屉-最下" z={1} />
            {place(items).map(({ it, x, y, z, shear }) => (
              <div
                key={it.key}
                className="nd-drawer-item"
                style={{ left: x, top: y, width: it.w, height: it.h, zIndex: z, ...(shear ? { transform: `matrix(1,0,${shear.toFixed(3)},${SQUASH},0,0)`, transformOrigin: '50% 50%' } : {}) }}
              >
                <div className="nd-drawer-zoom" style={{ transform: `scale(${it.zoom ?? 1})`, width: it.w / (it.zoom ?? 1), height: it.h / (it.zoom ?? 1) }}>
                  {it.node}
                </div>
              </div>
            ))}
            <Pic name="抽屉-最上" z={400} />
          </div>
        </div>
        <Sprite name="2+-回到封面" label={t('back')} onClick={onClose} className="nd-page-home" />
      </section>
    </Scene>,
    // 掛在 #root 底下（它自己是一層）：蓋住頁首，但看信的彈窗還是在它上面
    document.getElementById('root') ?? document.body,
  );
}

/** 一張圖，放在它自己的原始座標上 */
function Pic({ name, z }: { name: string; z: number }) {
  const m = M[name]!;
  return <img className="nd-asset" src={A(name)} alt="" draggable={false} style={{ left: m.x, top: m.y, width: m.w, height: m.h, zIndex: z }} />;
}
