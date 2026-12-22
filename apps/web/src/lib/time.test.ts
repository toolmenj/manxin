import { beforeAll, describe, expect, it } from 'vitest';
import { clockTxt, cn, cnYear, displayZone, dur, fmt, hrs, setDisplayZone, ymd, ymd8 } from './time.ts';

// 2026-10-14 21:05（UTC+8）= 13:05 UTC；測試固定用 Asia/Taipei 當「使用者所在時區」（它只是個 UTC+8 的例子）
const T = Date.UTC(2026, 9, 14, 13, 5);

beforeAll(() => setDisplayZone('Asia/Taipei'));

describe('時間顯示：用使用者所在時區換算、公曆紀年', () => {
  it('fmt', () => {
    expect(fmt(T)).toBe('2026/10/14（三） 21:05');
    expect(fmt(T, { wk: false })).toBe('2026/10/14 21:05');
    expect(fmt(T, { time: false })).toBe('2026/10/14（三）');
  });
  it('換個時區，同一個時間點寫出來不一樣', () => {
    setDisplayZone('America/Los_Angeles');
    expect(fmt(T, { wk: false })).toBe('2026/10/14 06:05');
    setDisplayZone('Asia/Taipei');
    expect(displayZone()).toBe('Asia/Taipei');
  });
  it('跨日：UTC 16:30 在 UTC+8 已經是隔天 00:30', () => {
    expect(fmt(Date.UTC(2026, 9, 14, 16, 30), { wk: false })).toBe('2026/10/15 00:30');
  });
  it('ymd', () => expect(ymd(T)).toBe('2026.10.14'));
  it('ymd8 是公曆八位數字', () => {
    expect(ymd8(T)).toBe('20261014');
    expect(ymd8(Date.UTC(2026, 11, 20, 17, 0))).toBe('20261221'); // UTC 20 日 17:00 ＝ UTC+8 的 21 日 01:00
  });
  it('三種年代的時鐘', () => {
    expect(clockTxt(T, '80s')).toBe('2026.10.14　21:05');
    expect(clockTxt(T, 'doodle')).toBe('2026年10月14日 21:05');
    expect(clockTxt(T, 'minguo')).toBe('二〇二六年十月十四日　二十一時五分');
  });
  it('國字數字', () => {
    expect(cnYear(2026)).toBe('二〇二六');
    expect(cn(0)).toBe('〇');
    expect(cn(10)).toBe('十');
    expect(cn(15)).toBe('十五');
    expect(cn(105)).toBe('一百零五');
    expect(cn(115)).toBe('一百十五');
  });
  it('倒數與時數', () => {
    expect(dur(65_000)).toBe('01:05');
    expect(dur(3_725_000)).toBe('1:02:05');
    expect(dur(-5)).toBe('00:00');
    expect(hrs(26 * 3600e3)).toBe('1 天 2 小時');
    expect(hrs(5 * 3600e3)).toBe('5 小時');
  });
});
