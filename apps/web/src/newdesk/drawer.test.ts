import { describe, expect, it } from 'vitest';
import { edgeL, edgeR, FL, place, SHEET_H, SHEET_SQUASH, SHEET_W, type DrawerItem } from './Drawer.tsx';

const sheet = (i: number): DrawerItem => ({ key: 'sheet-' + i, w: SHEET_W, h: SHEET_H, zoom: SHEET_W / 1830, node: null });

describe('抽屜：舊信紙都躺在地板裡面', () => {
  for (const n of [1, 2, 3, 5, 8, 12]) {
    it(`${n} 張舊信紙，四個角都在後牆底線、前緣、左右牆邊之內`, () => {
      const items = Array.from({ length: n }, (_, i) => sheet(i));
      for (const p of place(items)) {
        const cx = p.x + p.it.w / 2;
        const cy = p.y + p.it.h / 2;
        for (const sx of [-1, 1])
          for (const sy of [-1, 1]) {
            const x = cx + (sx * p.it.w) / 2 + p.shear * ((sy * p.it.h) / 2);
            const y = cy + (sy * p.it.h * SHEET_SQUASH) / 2;
            expect(y).toBeGreaterThanOrEqual(FL.back - 2);
            expect(y).toBeLessThanOrEqual(FL.front + 2);
            expect(x).toBeGreaterThanOrEqual(edgeL(y) - 2);
            expect(x).toBeLessThanOrEqual(edgeR(y) + 2);
          }
      }
    });
  }
});
