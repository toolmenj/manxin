/**
 * 追蹤頁的地圖：各種狀態都畫得出來（不會讓整頁壞掉），目前位置標在對的那一站。
 */
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { ShipState } from '@manxin/shared';
import { stopLL, TrackMap } from './TrackMap.tsx';

const TW = ['臺北大安區 巷口郵筒', '臺北郵件處理中心', '高雄郵件處理中心', '臺南東區郵局 投遞股'];

function draw(stops: string[], reached: number, state: ShipState) {
  const { container } = render(<TrackMap stops={stops} reached={reached} state={state} label="狀態" />);
  const fig = container.querySelector('.trackmap')!;
  const here = container.querySelector('.tm-here')!;
  return { fig, here: [Number(here.getAttribute('cx')), Number(here.getAttribute('cy'))], stopsOnMap: container.querySelectorAll('.tm-stop').length, passed: container.querySelectorAll('svg .tm-stop.tm-passed').length };
}

describe('TrackMap', () => {
  it('站名對得到位置：處理中心、縣市（臺／台都認得）；對不到的回傳 null', () => {
    expect(stopLL('臺北郵件處理中心')).not.toBeNull();
    expect(stopLL('台南市東區郵局 投遞股')).toEqual(stopLL('臺南東區郵局 投遞股'));
    // 處理中心跟所在的縣市不是同一個點（同縣市內寄送時路線才畫得出來）
    expect(stopLL('臺北郵件處理中心')).not.toEqual(stopLL('臺北大安區 巷口郵筒'));
    expect(stopLL('gmail.com 轉運中心')).toBeNull();
  });

  it('運送中：每一站都能當目前位置，越後面的站越往南（臺北 → 臺南）', () => {
    const ys = [0, 1, 2, 3].map((r) => draw(TW, r, 'transit').here[1]);
    for (const y of ys) expect(Number.isFinite(y)).toBe(true);
    expect(ys[3]!).toBeGreaterThan(ys[0]!);
    expect(draw(TW, 2, 'transit').passed).toBe(3);
  });

  it('reached 超出範圍、是負的，或狀態是已送達／已簽收／已退回／改寄中，都不會壞', () => {
    for (const [r, s] of [
      [9, 'transit'],
      [-1, 'transit'],
      [4, 'waiting'],
      [4, 'signed'],
      [4, 'returned'],
      [1, 'rerouting'],
    ] as [number, ShipState][]) {
      const d = draw(TW, r, s);
      expect(Number.isFinite(d.here[0]) && Number.isFinite(d.here[1]), `${r} ${s}`).toBe(true);
    }
    // 已送達：在最後一站；已退回：回到第一站
    expect(draw(TW, 4, 'waiting').here).toEqual(draw(TW, 3, 'transit').here);
    expect(draw(TW, 4, 'returned').here).toEqual(draw(TW, 0, 'transit').here);
  });

  it('地址沒有縣市（或寄到國外）：不畫島，畫一條示意路線，一樣標得出目前位置', () => {
    const d = draw(['巷口郵筒', 'example.com 轉運中心', 'example.org 轉運中心', 'example.org 投遞所'], 1, 'transit');
    expect(d.fig.getAttribute('data-onmap')).toBe('0');
    expect(d.stopsOnMap).toBe(4);
    expect(Number.isFinite(d.here[1])).toBe(true);
  });

  it('只有一部分站名對得到位置：對不到的略過，不會壞', () => {
    const d = draw(['巷口郵筒', '臺北郵件處理中心', '高雄郵件處理中心', '不知道哪裡 投遞股'], 3, 'transit');
    expect(d.fig.getAttribute('data-onmap')).toBe('1');
    expect(d.stopsOnMap).toBe(2);
    expect(Number.isFinite(d.here[0])).toBe(true);
  });

  it('沒有站：什麼都不畫', () => {
    const { container } = render(<TrackMap stops={[]} reached={0} state="transit" label="狀態" />);
    expect(container.querySelector('.trackmap')).toBeNull();
  });
});
