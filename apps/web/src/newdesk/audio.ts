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
