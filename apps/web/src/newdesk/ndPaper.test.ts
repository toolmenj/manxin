/** 新書桌信紙：英數半形字連成一串排（照字形寬度），全形字、空白、換行照舊 */
import { describe, expect, it } from 'vitest';
import { charWidth, paperGrid } from '@manxin/shared';
import { sheetOf } from '../test/fakeApi.tsx';
import { renderChars } from './ndPaper.ts';

const cell = (c: string, r: number, u: number) => ({ c, m: [], p: [r, u] as [number, number] });

describe('renderChars：英數字連成一串', () => {
  const g = paperGrid({ kind: 'letter', style: 'lined' });
  const half = charWidth('a', g) === 1; // 沒改過的引擎：英數半格；字數照格數排

  it('一格接一格的半形字合成一串，每個字留自己的 data-i；全形字還是一字一個', () => {
    const sh = sheetOf('', { chars: [cell('H', 0, 0), cell('i', 0, 1), cell(' ', 0, 2), cell('2', 0, 3), cell('你', 0, 4), cell('a', 0, 6)], cursor: [0, 7] });
    const host = document.createElement('div');
    document.body.append(host);
    const boxes = renderChars(host, sh, { caret: false, color: '#000' });
    if (!half) return;
    const runs = [...host.querySelectorAll<HTMLElement>('.nd-run')];
    expect(runs.map((r) => r.textContent)).toEqual(['Hi 2', 'a']);
    expect([...runs[0]!.querySelectorAll<HTMLElement>('.nd-rc')].map((e) => e.dataset.i)).toEqual(['0', '1', '2', '3']);
    expect([...host.querySelectorAll<HTMLElement>('.nd-c')].map((e) => e.textContent)).toEqual(['你']);
    // 空白也在串裡（佔位），但沒有墨的字（空白）不用畫單獨的框以外都有框
    expect(boxes.map((b) => b.i).sort()).toEqual([0, 1, 2, 3, 4, 5]);
    host.remove();
  });

  it('換行或有空格（格子不連續）就分成兩串', () => {
    const sh = sheetOf('', { chars: [cell('a', 0, 0), cell('b', 0, 1), cell('c', 0, 3), cell('d', 1, 0)], cursor: [1, 1] });
    const host = document.createElement('div');
    document.body.append(host);
    renderChars(host, sh, { caret: false, color: '#000' });
    if (half) expect([...host.querySelectorAll('.nd-run')].map((r) => r.textContent)).toEqual(['ab', 'c', 'd']);
    host.remove();
  });

  it('塗改（劃線）畫在那一個字上', () => {
    const sh = sheetOf('', { chars: [cell('a', 0, 0), { c: 'b', m: [{ t: 's1', g: 'g' }], p: [0, 1] as [number, number] }], cursor: [0, 2] });
    const host = document.createElement('div');
    document.body.append(host);
    renderChars(host, sh, { caret: false, color: '#000' });
    if (half) {
      const k = [...host.querySelectorAll<HTMLElement>('.nd-rc')];
      expect(k[0]!.style.backgroundImage).toBe('');
      expect(k[1]!.style.backgroundImage).toContain('linear-gradient');
    }
    host.remove();
  });
});
