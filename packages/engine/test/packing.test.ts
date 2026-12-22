import { describe, expect, it } from 'vitest';
import { ENVS, envLocked, missing, type EnvelopeKind } from '../src/index.ts';

describe('信封', () => {
  it('四種信封內徑與原型一致', () => {
    expect([ENVS.post.w, ENVS.post.h, ENVS.chinese.w, ENVS.chinese.h, ENVS.wax.w, ENVS.wax.h]).toEqual([
      1.05, 0.52, 0.45, 0.86, 0.75, 0.55,
    ]);
  });
});

describe('寄出前條件與信封鎖定', () => {
  const base = { env: 'post' as EnvelopeKind, inserted: false, sealed: false, addrOk: false, stampPos: null, envelopeWritten: false };
  it.each([
    ['什麼都還沒做', {}, ['ADDRESS', 'INSERT', 'STAMP']],
    ['放進去但沒封口', { addrOk: true, inserted: true }, ['SEAL', 'STAMP']],
    ['都好了（郵戳可以不蓋）', { addrOk: true, inserted: true, sealed: true, stampPos: { x: 0.8, y: 0.2, r: 2 } }, []],
    ['硫酸紙信封：不貼郵票，封好（火漆）就能寄', { env: 'wax' as EnvelopeKind, addrOk: true, inserted: true, sealed: true }, []],
    ['硫酸紙信封：還沒壓火漆', { env: 'wax' as EnvelopeKind, addrOk: true, inserted: true }, ['SEAL']],
    ['明信片：不用信封', { env: 'card' as EnvelopeKind, inserted: true, sealed: true, addrOk: true }, ['STAMP']],
  ] as const)('%s', (_l, over, want) => {
    expect(missing({ ...base, ...over })).toEqual(want);
  });

  it.each([
    ['全新', {}, false],
    ['信放進去了', { inserted: true }, true],
    ['貼了郵票', { stampPos: { x: 0.5, y: 0.5, r: 0 } }, true],
    ['信封上寫了字', { envelopeWritten: true }, true],
    ['明信片的 inserted 不算', { env: 'card' as EnvelopeKind, inserted: true }, false],
  ] as const)('envLocked：%s', (_l, over, want) => {
    expect(envLocked({ ...base, ...over })).toBe(want);
  });
});
