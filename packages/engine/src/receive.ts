/**
 * 收信狀態。
 *
 * D-076：開信刀／手撕／倒出／攤開、毛邊、紙纖維、撕毀與拼回都拿掉了。
 * 現在只有：收下 → 打開（就看得到信和附件，開信即簽收）→ 收進抽屜；另外可以撬郵票、撬火漆收藏。
 * 舊資料裡多出來的欄位（method、torn、pieces…）不再使用。
 */
import { ENVS, type EnvelopeKind } from './packing.ts';

export interface RecvState {
  entered: boolean;
  opened: boolean;
  collected: boolean;
  stampTaken: boolean;
  waxTaken: boolean;
}

export const initialRecv = (): RecvState => ({
  entered: false,
  opened: false,
  collected: false,
  stampTaken: false,
  waxTaken: false,
});

export type RecvError = 'ALREADY_OPENED' | 'NOT_OPENED' | 'ALREADY_COLLECTED' | 'NO_STAMP' | 'ALREADY_TAKEN' | 'NO_WAX' | 'NOT_ENTERED';

export type RecvResult = { ok: true; state: RecvState; signs: boolean } | { ok: false; code: RecvError };

const ok = (state: RecvState, signs = false): RecvResult => ({ ok: true, state, signs });
const err = (code: RecvError): RecvResult => ({ ok: false, code });

/** 點開連結。明信片沒有信封，一進來就算打開（也就是簽收） */
export function enter(s: RecvState, env: EnvelopeKind): RecvResult {
  const n = { ...s, entered: true };
  if (env === 'card' && !s.opened) {
    n.opened = true;
    return ok(n, true);
  }
  return ok(n);
}

/** 開信（開信即簽收）：打開就看得到信紙和附件 */
export function openEnvelope(s: RecvState): RecvResult {
  if (!s.entered) return err('NOT_ENTERED');
  if (s.opened) return err('ALREADY_OPENED');
  return ok({ ...s, opened: true }, true);
}

export function collect(s: RecvState): RecvResult {
  if (!s.opened) return err('NOT_OPENED');
  if (s.collected) return err('ALREADY_COLLECTED');
  return ok({ ...s, collected: true });
}

/** 撬郵票：需要信封上有郵票 */
export function pryStamp(s: RecvState, hasStamp: boolean): RecvResult {
  if (!s.entered) return err('NOT_ENTERED');
  if (!hasStamp) return err('NO_STAMP');
  if (s.stampTaken) return err('ALREADY_TAKEN');
  return ok({ ...s, stampTaken: true });
}

/** 撬火漆：只有火漆信封，而且要在開信前 */
export function pryWax(s: RecvState, env: EnvelopeKind): RecvResult {
  if (!s.entered) return err('NOT_ENTERED');
  if (ENVS[env].cl !== 'wax') return err('NO_WAX');
  if (s.waxTaken) return err('ALREADY_TAKEN');
  if (s.opened) return err('ALREADY_OPENED');
  return ok({ ...s, waxTaken: true });
}
