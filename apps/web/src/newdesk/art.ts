/**
 * 新美術（組員手繪）的圖檔與座標。
 * 每張圖在 2717 × 1698 的原始畫面上有自己的位置（assets.json），畫面整個等比縮放，圖才會互相對齊。
 * 圖檔在 public/newart/；原始檔名裡的冒號（Windows 不能用）一律換成底線。
 */
import { useEffect, useState } from 'react';
import meta from './assets.json';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const M = meta as Record<string, Box>;
export const SCENE_W = 2717;
export const SCENE_H = 1698;

const BASE = import.meta.env.BASE_URL + 'newart/';
/** 檔名裡的加號（2+-语言 這幾張）要原樣留在網址裡：寫成 %2B 的話開發伺服器找不到檔案 */
const enc = (s: string): string => encodeURIComponent(s).replace(/%2B/g, '+');
/** 圖檔網址 */
export const A = (name: string): string => BASE + enc(name) + '.png';
export const artFile = (file: string): string => BASE + enc(file);

/** 原始座標 → CSS（放在 2717 × 1698 的畫面裡） */
export const boxStyle = (name: string, z?: number): React.CSSProperties => {
  const m = M[name];
  if (!m) return {};
  return { left: m.x, top: m.y, width: m.w, height: m.h, ...(z === undefined ? {} : { zIndex: z }) };
};

export function useViewport(): { w: number; h: number } {
  const [v, setV] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const on = () => setV({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    window.visualViewport?.addEventListener('resize', on);
    return () => {
      window.removeEventListener('resize', on);
      window.visualViewport?.removeEventListener('resize', on);
    };
  }, []);
  return v;
}
