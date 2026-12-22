/** 信封上打字那一塊：預設位置、被移動調寬之後的位置、畫面上字的放法 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { boxMovable, envBoxOf, envFrontHTML, paintZones, zoneBox, type ViewPkg } from './art.ts';

const pkg = (env: ViewPkg['env'], etxt: ViewPkg['etxt']): ViewPkg => ({
  env,
  stamp: 'bird',
  stampSrc: null,
  pm: 'date',
  pmSrc: null,
  skin: null,
  stampPos: null,
  pmPos: null,
  pmAt: null,
  etxt,
  efont: 'kai',
  cardSide: null,
});
const EMPTY = { c: [], s: [] };

beforeEach(() => {
  document.documentElement.dataset.skin = 'slow';
});
afterEach(() => {
  delete document.documentElement.dataset.skin;
  document.body.innerHTML = '';
});

describe('信封上打字那一塊的預設位置（硫酸紙）', () => {
  it('寄件人、收件人都在 V 線下面那一排，左右不重疊，右邊不超出信封', () => {
    const [fx, fy, fw] = zoneBox('wax', 'from');
    const [tx, ty, tw] = zoneBox('wax', 'to');
    expect(fy).toBeGreaterThanOrEqual(60);
    expect(ty).toBeGreaterThanOrEqual(60);
    expect(fx + fw).toBeLessThan(tx);
    expect(tx + tw).toBeLessThanOrEqual(93);
  });

  it('預設的字不壓 V 線：框上緣離線至少 10%（線在中央最低、約 48% 高）', () => {
    // V 線：左臂 (3,19.9)→(51.1,48.4)，右臂 (51.1,48.4)→(96.5,20.6)，單位是信封寬高的百分比
    const armY = (x: number) => (x <= 51.1 ? 19.9 + ((x - 3) * (48.4 - 19.9)) / (51.1 - 3) : 48.4 - ((x - 51.1) * (48.4 - 20.6)) / (96.5 - 51.1));
    for (const k of ['from', 'to'] as const) {
      const [x, y, w] = zoneBox('wax', k);
      const lowest = Math.max(armY(x), armY(x + w), x < 51.1 && x + w > 51.1 ? 48.4 : 0);
      expect(y - lowest).toBeGreaterThanOrEqual(10);
    }
  });
});

describe('envBoxOf', () => {
  it('沒動過就是信封預設的位置；動過的用動過的', () => {
    const [x, y, w] = zoneBox('kraft', 'to');
    expect(envBoxOf('kraft', 'to')).toEqual({ x, y, w });
    expect(envBoxOf('kraft', 'to', null)).toEqual({ x, y, w });
    expect(envBoxOf('kraft', 'to', { x: 30, y: 40, w: 25 })).toEqual({ x: 30, y: 40, w: 25 });
  });

  it('只有手繪版的牛皮紙、硫酸紙能移動調寬', () => {
    expect(boxMovable('kraft')).toBe(true);
    expect(boxMovable('wax')).toBe(true);
    expect(boxMovable('card')).toBe(false);
    expect(boxMovable('post')).toBe(false);
    delete document.documentElement.dataset.skin;
    expect(boxMovable('kraft')).toBe(false);
  });
});

describe('paintZones：被移動過的字放在她放的位置', () => {
  const mount = (env: 'kraft' | 'wax', etxt: ViewPkg['etxt']) => {
    const host = document.createElement('div');
    host.innerHTML = envFrontHTML(pkg(env, etxt));
    document.body.append(host);
    paintZones(host, { etxt });
    return host;
  };

  it('沒有位置：字照這一塊預設的樣子（滿版），不加內嵌位置', () => {
    const host = mount('kraft', { from: EMPTY, to: { c: [...'小雯'], s: [] } });
    const t = host.querySelector<HTMLElement>('.ez-to .ez-t')!;
    expect(t.textContent).toBe('小雯');
    expect(t.style.left).toBe('');
    expect(t.style.width).toBe('');
  });

  it('有位置：字的左、上、寬照她放的位置換算成相對那一塊預設範圍的百分比', () => {
    const [zx, zy, zw, zh] = zoneBox('kraft', 'to');
    const b = { x: zx + zw * 0.25, y: zy + zh * 0.5, w: zw * 0.5 };
    const host = mount('kraft', { from: EMPTY, to: { c: [...'小雯'], s: [], b } });
    const t = host.querySelector<HTMLElement>('.ez-to .ez-t')!;
    expect(parseFloat(t.style.left)).toBeCloseTo(25, 3);
    expect(parseFloat(t.style.top)).toBeCloseTo(50, 3);
    expect(parseFloat(t.style.width)).toBeCloseTo(50, 3);
    expect(t.style.height).toBe('auto');
  });

  it('位置拿掉之後（例如重畫）回到預設，不留舊的內嵌位置', () => {
    const b = { x: 20, y: 20, w: 30 };
    const host = mount('wax', { from: EMPTY, to: { c: [...'小雯'], s: [], b } });
    paintZones(host, { etxt: { from: EMPTY, to: { c: [...'小雯'], s: [] } } });
    const t = host.querySelector<HTMLElement>('.ez-to .ez-t')!;
    expect(t.style.left).toBe('');
    expect(t.style.top).toBe('');
    expect(t.style.width).toBe('');
  });
});
