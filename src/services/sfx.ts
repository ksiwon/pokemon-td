// src/services/sfx.ts
// 효과음 — 파일 없이 Web Audio 로 그 자리에서 만든다(받을 것이 없고, 도트 화면에 맞는 8비트 계열 소리).
//   타격 hit · 급소 crit · 적 처치 ko · 아군 기절 faint · 라이프 감소 leak · 보스 등장 boss · 진화 evolve
// 웨이브에 적이 80마리, 5배속까지 있어 같은 소리는 GAP 안에 다시 내지 않고, 매번 음높이를 조금씩 흔든다.
// AI 엔진 워커·시뮬처럼 오디오가 없는 곳에서는 아무 일도 하지 않는다.
import type { GameSettings } from '../types/game';
import { saveService } from './SaveService';

export type SfxName = 'hit' | 'crit' | 'ko' | 'faint' | 'leak' | 'boss' | 'evolve';

/** 같은 소리의 최소 간격(ms). */
const GAP: Record<SfxName, number> = { hit: 70, crit: 100, ko: 80, faint: 160, leak: 260, boss: 1500, evolve: 400 };
const DEFAULT_VOLUME = 0.5;

/** 효과음 음량. 예전 설정에는 없는 값이다 — 음악을 꺼 둔 사람에게 갑자기 소리를 내지 않는다. */
export function sfxVolumeOf(s: Partial<GameSettings> | undefined): number {
  const v = s?.sfxVolume;
  if (typeof v === 'number' && Number.isFinite(v)) return Math.max(0, Math.min(1, v));
  return s?.musicVolume === 0 ? 0 : DEFAULT_VOLUME;
}

type Ctx = BaseAudioContext;
const noiseOf = new WeakMap<Ctx, AudioBuffer>();
function noise(ctx: Ctx): AudioBuffer {
  let b = noiseOf.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.6), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseOf.set(ctx, b);
  }
  return b;
}

/** 음 하나 — f0 에서 f1 로 미끄러지고 dur 동안 잦아든다. */
function tone(ctx: Ctx, out: AudioNode, type: OscillatorType, f0: number, f1: number, at: number, dur: number, gain: number, attack = 0.003) {
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, at);
  o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), at + dur);
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  o.connect(g).connect(out);
  o.start(at); o.stop(at + dur + 0.02);
}
/** 잡음 한 번 — 걸러서 「퍽」「파삭」을 만든다. */
function burst(ctx: Ctx, out: AudioNode, filter: BiquadFilterType, f0: number, f1: number, at: number, dur: number, gain: number) {
  const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = noise(ctx);
  f.type = filter; f.Q.value = 1.1;
  f.frequency.setValueAtTime(f0, at);
  f.frequency.exponentialRampToValueAtTime(f1, at + dur);
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  s.connect(f).connect(g).connect(out);
  s.start(at, Math.random() * 0.1); s.stop(at + dur + 0.02);
}

/** 소리를 짠다. ctx·출구를 받으므로 OfflineAudioContext 로 뽑아 잴 수 있다. */
export function renderSfx(ctx: Ctx, out: AudioNode, name: SfxName, t: number, pitch = 1): void {
  switch (name) {
    case 'hit':
      burst(ctx, out, 'bandpass', 1500 * pitch, 420, t, 0.07, 0.5);
      tone(ctx, out, 'square', 190 * pitch, 85, t, 0.07, 0.12);
      break;
    case 'crit':
      burst(ctx, out, 'highpass', 2600 * pitch, 900, t, 0.09, 0.4);
      tone(ctx, out, 'square', 620 * pitch, 150, t, 0.13, 0.2);
      tone(ctx, out, 'square', 930 * pitch, 310, t + 0.045, 0.1, 0.12);
      break;
    case 'ko':
      [440, 330, 220].forEach((f, i) => tone(ctx, out, 'square', f * pitch, f * 0.86 * pitch, t + i * 0.04, 0.07, 0.1));
      break;
    case 'faint':
      tone(ctx, out, 'triangle', 392 * pitch, 65, t, 0.5, 0.45);
      tone(ctx, out, 'square', 392 * pitch, 65, t, 0.42, 0.07);
      burst(ctx, out, 'lowpass', 500, 120, t + 0.4, 0.14, 0.35);
      break;
    case 'leak':
      tone(ctx, out, 'square', 330, 320, t, 0.12, 0.17);
      tone(ctx, out, 'square', 233, 220, t + 0.13, 0.22, 0.17);
      burst(ctx, out, 'lowpass', 700, 110, t, 0.24, 0.5);
      break;
    case 'boss':
      [0, 0.32].forEach(d => { burst(ctx, out, 'lowpass', 260, 60, t + d, 0.3, 0.9); tone(ctx, out, 'triangle', 92, 46, t + d, 0.32, 0.6); });
      tone(ctx, out, 'sawtooth', 110, 104, t + 0.62, 0.75, 0.16, 0.06);
      tone(ctx, out, 'sawtooth', 164.8, 155.6, t + 0.62, 0.75, 0.12, 0.06);
      break;
    case 'evolve':
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ctx, out, 'square', f, f, t + i * 0.085, 0.14, 0.11));
      [523.25, 783.99, 1318.5].forEach(f => tone(ctx, out, 'triangle', f, f, t + 0.34, 0.6, 0.15, 0.02));
      break;
  }
}

class Sfx {
  private ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  private last = new Map<SfxName, number>();
  private volume: number | null = null;

  constructor() {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    // 브라우저는 조작이 있어야 소리를 허락한다. 첫 조작에서 만들고, 막혀 있으면 다시 깨운다.
    const wake = () => { if (this.getVolume() > 0) this.ensure(); };
    for (const e of ['pointerdown', 'keydown']) window.addEventListener(e, wake, { capture: true, passive: true });
  }

  private ensure(): void {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {}); return; }
    try {
      this.ctx = new AudioContext();
      const limit = this.ctx.createDynamicsCompressor(); // 여러 타격이 겹쳐도 찢어지지 않게
      this.out = this.ctx.createGain();
      this.out.gain.value = this.getVolume();
      this.out.connect(limit).connect(this.ctx.destination);
    } catch { this.ctx = null; }
  }

  getVolume(): number {
    if (this.volume === null) this.volume = sfxVolumeOf(saveService.load().settings);
    return this.volume;
  }
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.volume > 0) this.ensure();
    if (this.out) this.out.gain.value = this.volume;
  }

  play(name: SfxName): void {
    if (!this.ctx || !this.out || this.ctx.state !== 'running' || this.getVolume() <= 0 || document.hidden) return;
    const now = performance.now();
    if (now - (this.last.get(name) ?? -1e9) < GAP[name]) return;
    this.last.set(name, now);
    renderSfx(this.ctx, this.out, name, this.ctx.currentTime, 0.93 + Math.random() * 0.14);
  }
}

export const sfx = new Sfx();
