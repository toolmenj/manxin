import { describe, expect, it } from 'vitest';
import { displayIndex, editedLogical, logicalIndex, unwrap, wrapText } from './blockText.ts';

const w = (ch: string) => (/[\u4e00-\u9fff]/.test(ch) ? 2 : 1);

describe('文字貼紙的軟換行', () => {
  it('放不下就換行，並記下軟換行的位置', () => {
    const r = wrapText('一二三四五', 6, 30, w);
    expect(r.text).toBe('一二三\n四五');
    expect(r.soft).toEqual([3]);
    expect(r.softAt).toEqual([3]);
    expect(unwrap(r.text, r.soft)).toBe('一二三四五');
  });
  it('使用者自己按的 Enter 是硬換行，拉寬時不會被接回去', () => {
    const r = wrapText('一二\n三四五', 6, 30, w);
    expect(r.soft).toEqual([]);
    const wide = wrapText(unwrap(r.text, r.soft), 20, 30, w);
    expect(wide.text).toBe('一二\n三四五');
  });
  it('拉寬之後原本被軟換行切開的字接回同一行', () => {
    const narrow = wrapText('一二三四五六', 4, 30, w);
    expect(narrow.text).toBe('一二\n三四\n五六');
    const wide = wrapText(unwrap(narrow.text, narrow.soft), 12, 30, w);
    expect(wide.text).toBe('一二三四五六');
  });
  it('行數超過紙就拿掉多的字', () => {
    const r = wrapText('一二三四五六', 2, 2, w);
    expect(r.cut).toBe(true);
    expect(r.logical).toBe('一二');
  });
  it('英數字半格', () => {
    expect(wrapText('abcdef', 3, 30, w).text).toBe('abc\ndef');
  });
});

describe('在框裡改字', () => {
  it('在軟換行後面打字，字進到原文的對的位置', () => {
    const r = wrapText('一二三四', 4, 30, w);
    expect(r.text).toBe('一二\n三四');
    // 在「三」前面（框裡位置 3）打一個「X」
    const e = editedLogical({ text: r.text, soft: r.soft }, '一二\nX三四');
    expect(e.logical).toBe('一二X三四');
    expect(e.caret).toBe(3);
  });
  it('在行首按倒退鍵，刪掉的是軟換行前面的那個字', () => {
    const r = wrapText('一二三四', 4, 30, w);
    const e = editedLogical({ text: r.text, soft: r.soft }, '一二三四', 'deleteContentBackward');
    expect(e.logical).toBe('一三四');
    expect(e.caret).toBe(1);
  });
  it('在行尾按 Delete，刪掉的是軟換行後面的那個字', () => {
    const r = wrapText('一二三四', 4, 30, w);
    const e = editedLogical({ text: r.text, soft: r.soft }, '一二三四', 'deleteContentForward');
    expect(e.logical).toBe('一二四');
  });
  it('原文與框裡位置互相換算', () => {
    const r = wrapText('一二三四', 4, 30, w);
    expect(displayIndex(2, r.softAt)).toBe(3);
    expect(displayIndex(1, r.softAt)).toBe(1);
    expect(logicalIndex(3, r.soft)).toBe(2);
    expect(logicalIndex(4, r.soft)).toBe(3);
  });
});
