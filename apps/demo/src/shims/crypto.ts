/** node:crypto 裡慢信用到的幾個函式，結果與 Node 相同 */
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha2';
type Enc = 'hex' | 'base64url';
const out = (b: Uint8Array) => ({
  toString: (e: Enc) => (e === 'hex' ? [...b].map((x) => x.toString(16).padStart(2, '0')).join('') : btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')),
});
const chain = (f: (s: Uint8Array) => Uint8Array) => { let d = ''; const o = { update: (s: string) => ((d += s), o), digest: (e: Enc) => out(f(new TextEncoder().encode(d))).toString(e) }; return o; };
export const createHash = (_a: string) => chain(sha256);
export const createHmac = (_a: string, key: string) => chain((d) => hmac(sha256, new TextEncoder().encode(key), d));
export const randomBytes = (n: number) => out(crypto.getRandomValues(new Uint8Array(n)));
export const randomInt = (min: number, max: number) => min + Math.floor((crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32) * (max - min));
export const randomUUID = () => crypto.randomUUID();
