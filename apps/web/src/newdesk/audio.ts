/**
 * 背景音樂（木吉他循環，來源見 public/newart/木吉他来源.txt）與點擊音效。
 * 音樂檔約 7 MB：第一次在新畫面上按下滑鼠／手指才開始下載與播放，不影響其他頁面。
 * 音量記在這個瀏覽器（localStorage 的 slow-settings）。
 */
import { artFile } from './art.ts';

export interface Volumes {
  musicVolume: number;
  soundVolume: number;
}

const KEY = 'slow-settings';
const clamp = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : d);

export function loadVolumes(): Volumes {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || '{}') as Partial<Volumes>;
    return { musicVolume: clamp(s.musicVolume, 0.35), soundVolume: clamp(s.soundVolume, 0.35) };
  } catch {
    return { musicVolume: 0.35, soundVolume: 0.35 };
  }
}

let vol = loadVolumes();
let context: AudioContext | null = null;
let musicGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let source: AudioBufferSourceNode | null = null;
let starting = false;

function setup(): boolean {
  if (context) return true;
  const AC = window.AudioContext;
  if (!AC) return false;
  context = new AC();
  musicGain = context.createGain();
  sfxGain = context.createGain();
  musicGain.gain.value = vol.musicVolume;
  sfxGain.gain.value = vol.soundVolume;
  musicGain.connect(context.destination);
  sfxGain.connect(context.destination);
  return true;
}

export const getVolumes = (): Volumes => vol;

export function setVolumes(v: Volumes): void {
  vol = v;
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    /* 記不住也沒關係 */
  }
  if (context && musicGain && sfxGain) {
    musicGain.gain.setTargetAtTime(v.musicVolume, context.currentTime, 0.08);
    sfxGain.gain.setTargetAtTime(v.soundVolume, context.currentTime, 0.03);
  }
}

/** 要在使用者的操作（按下）裡呼叫，瀏覽器才肯出聲 */
export async function startAudio(): Promise<void> {
  if (!setup() || !context || !musicGain) return;
  await context.resume().catch(() => undefined);
  if (source || starting) return;
  starting = true;
  try {
    const r = await fetch(artFile('木吉他循环.wav'));
    if (!r.ok) throw new Error('audio ' + r.status);
    const decoded = await context.decodeAudioData(await r.arrayBuffer());
    source = context.createBufferSource();
    source.buffer = decoded;
    source.loop = true;
    source.loopStart = 0;
    source.loopEnd = decoded.duration;
    source.connect(musicGain);
    source.start();
  } catch {
    // 音樂放不出來不影響寫信；下次按下再試
    starting = false;
  }
}

/** 離開新畫面：音樂停掉（其他頁面沒有音量設定可以關） */
export function stopAudio(): void {
  try {
    source?.stop();
  } catch {
    /* 還沒開始 */
  }
  source = null;
  starting = false;
}

export type Sfx = 'paper' | 'type' | 'write' | 'stamp';
let lastWrite = 0;

/**
 * 動作的音效，全部用程式合成（沒有外部音檔）：
 * paper 動紙（沙——）、type 打字（喀）、write 寫字（筆尖擦過紙）、stamp 蓋章（咚）。
 * 音量跟著「設定」裡的音效滑桿。
 */
export function sfx(kind: Sfx): void {
  if (!vol.soundVolume || !setup() || !context || !sfxGain) return;
  const ctx = context,
    out = sfxGain,
    t0 = ctx.currentTime,
    sr = ctx.sampleRate;
  if (ctx.state === 'suspended') void ctx.resume().catch(() => undefined);
  const noise = (sec: number, shape: (p: number) => number) => {
    const n = Math.max(1, Math.round(sr * sec)),
      b = ctx.createBuffer(1, n, sr),
      a = b.getChannelData(0);
    for (let i = 0; i < n; i++) a[i] = (Math.random() * 2 - 1) * shape(i / n);
    const s = ctx.createBufferSource();
    s.buffer = b;
    return s;
  };
  const filter = (type: BiquadFilterType, f: number, q = 0.7) => {
    const n = ctx.createBiquadFilter();
    n.type = type;
    n.frequency.value = f;
    n.Q.value = q;
    return n;
  };
  if (kind === 'type') {
    // 按鍵：一小聲高頻的「喀」加一點低的底
    const s = noise(0.05, (p) => Math.exp(-p * 9) * 0.5),
      f = filter('bandpass', 2300 + Math.random() * 500, 1.1);
    s.connect(f).connect(out);
    s.start(t0);
    const lo = noise(0.06, (p) => Math.exp(-p * 6) * 0.35),
      lf = filter('lowpass', 420);
    lo.connect(lf).connect(out);
    lo.start(t0 + 0.004);
  } else if (kind === 'write') {
    // 寫字：筆尖擦過紙，一筆之中最多每 90 毫秒響一小段
    const now = performance.now();
    if (now - lastWrite < 90) return;
    lastWrite = now;
    const s = noise(0.13, (p) => Math.sin(Math.PI * p) * (0.55 + 0.45 * Math.random()) * 0.16),
      f = filter('bandpass', 3200 + Math.random() * 1400, 0.9);
    s.connect(f).connect(out);
    s.start(t0);
  } else if (kind === 'paper') {
    // 動紙：沙沙兩三下，頻率由低滑到高
    const bumps = [0.12 + Math.random() * 0.1, 0.45 + Math.random() * 0.1, 0.8];
    const s = noise(0.42, (p) => bumps.reduce((m, c) => Math.max(m, Math.exp(-((p - c) ** 2) / 0.012)), 0) * (1 - p * 0.5) * 0.3),
      f = filter('bandpass', 900, 0.6);
    f.frequency.setValueAtTime(900, t0);
    f.frequency.linearRampToValueAtTime(3400, t0 + 0.4);
    s.connect(f).connect(out);
    s.start(t0);
  } else {
    // 蓋章：悶悶的一聲「咚」，加上壓到紙的一小聲
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(130, t0);
    o.frequency.exponentialRampToValueAtTime(52, t0 + 0.16);
    g.gain.setValueAtTime(0.9, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.24);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + 0.26);
    const s = noise(0.07, (p) => Math.exp(-p * 7) * 0.45),
      f = filter('lowpass', 900);
    s.connect(f).connect(out);
    s.start(t0);
  }
}

/** 很短的一聲「嗒」 */
export function effect(): void {
  if (!vol.soundVolume || !setup() || !context || !sfxGain) return;
  const length = Math.round(context.sampleRate * 0.028);
  const b = context.createBuffer(1, length, context.sampleRate);
  const a = b.getChannelData(0);
  for (let i = 0; i < length; i++) a[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.12)) * 0.045;
  const n = context.createBufferSource();
  n.buffer = b;
  const f = context.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 1300;
  n.connect(f);
  f.connect(sfxGain);
  n.start();
}
