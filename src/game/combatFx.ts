// src/game/combatFx.ts
// ─────────────────────────────────────────────────────────────────────────────
// 전투 연출(순수 시각) — 싱글 TD(GameCanvas)와 TFT 아레나(TFTBattleArena)가 같이 쓴다.
//
//  · 공격자 모션: 물리기 = 움츠렸다(예비 동작) 상대 쪽으로 찌르고 돌아옴, 특수기 = 반동 + 기 모으기/총구 섬광
//  · 투사체: 18타입별 모양(불꽃 불씨·물방울·회전 잎·번개·얼음 조각 …)과 꼬리
//  · 피격: 타입별 파편 폭발 + 넉백·찌그러짐·흰 섬광, 급소+효과 굉장일 때만 화면 흔들림
//  · 기절: 흰 섬광 → 밀려나며 작아짐 → 연기 펑(시체 스프라이트를 이 캔버스가 그린다)
//  · 데미지 숫자·상태이상 표시·걷는 출렁임
//
// ⚠ 전투 결과에 절대 관여하지 않는다. 엔진의 rng()·결정론 난수를 쓰지 않고(Math.random 전용),
//   브라우저가 아니면(시뮬·테스트 = Node) 모든 호출이 즉시 반환한다 — sim:determinism/parity 영향 없음.
// 좌표는 호출부의 월드 좌표(TD = 960×640 캔버스 px, 아레나 = 528 보드 px) 그대로.
// 시간은 실시간(performance.now)이지만 배속(setTimeScale)에 맞춰 모션 길이·입자 수를 줄인다 —
//   5배속에서 260ms 돌진이 300ms 공격 주기를 꽉 채워 타워가 내내 떨던 문제.
// 그림은 render/fxPaint.ts 가 도트 버퍼(render/pixel.ts PixelSurface)에 그린다 — 여기는 언제·어디서만 정한다.
//   한 프레임 = surface.clear() → drawProjectile/draw/status → surface.blit() → overlay(숫자).
// ─────────────────────────────────────────────────────────────────────────────

import { sfx } from '../services/sfx';
import { PixelSurface, dotText } from './render/pixel';
import { SpriteEntry, drawSprite, loadSprite, UNIT_SIZE, BOSS_SIZE, FOOT, BOSS_FOOT } from './render/spriteArt';
import {
  V, MoveClass, Particle, Effect, EffectKind, Decal, paintShot, paintEffect, paintParticle, paintDecal, paintFrozen, twinkle,
} from './render/fxPaint';

export { loadSprite };
export type { V, MoveClass };
/** 화면을 비추는 순간 빛(월드 px) — 맵 조명(render/mapScene.ts)과 유닛 물들이기에 쓴다. */
export interface FxLight { x: number; y: number; r: number; a: number; color: string }

export type StatusKind = 'burn' | 'poison' | 'paralysis' | 'freeze' | 'sleep' | 'confusion';

/** 아레나 물리기: 예비 동작이 끝나는 시점 / 찌르기가 닿는 시점(=피격 연출을 터뜨릴 때). */
export const LUNGE_WINDUP_MS = 55;
export const LUNGE_HIT_MS = 120;
/** 아레나 특수기: 기 모으는 시간(이 뒤에 투사체가 떠난다). */
export const CHARGE_MS = 110;

interface Motion {
  t0: number; dur: number; kind: 'lunge' | 'recoil' | 'hit' | 'dodge'; ux: number; uy: number; mag: number;
  /** lunge: 예비 동작 끝 / 정점 / 머묾 끝 (0~1). */
  a: number; b: number; c: number;
  /** hit: 직전 넉백에서 이어받은 오프셋(새 넉백이 0에서 튀어 시작하지 않게). */
  ox: number; oy: number;
}
interface Trail { pts: V[]; seen: number; ox: number; oy: number; lx: number; ly: number; acc: number }
interface Shot {
  from: V; to: V; t0: number; dur: number; type: string; cls: MoveClass; arc: number;
  scale: number; dim: boolean; drops: boolean;
  tr: Trail; onArrive?: () => void; done?: boolean;
}
interface Corpse { sp: SpriteEntry; x: number; y: number; ux: number; uy: number; size: number; flip: boolean; t0: number; dur: number }
interface Num { key?: string; text: string; x: number; y: number; t0: number; dur: number; color: string; size: number }
export interface ShotOpts { big?: boolean; scale?: number; dim?: boolean; drops?: boolean }
export interface MotionOut { dx: number; dy: number; sx: number; sy: number; flash: number; white: boolean }

// 타입 팔레트 — [본색, 밝은색, 어두운색]. 화면 토큰과 별개(게임 모듈은 스타일 모듈에 기대지 않는다).
const PAL: Record<string, [string, string, string]> = {
  normal:   ['#d8d8c8', '#ffffff', '#8a8a78'],
  fire:     ['#ff7a1a', '#ffe066', '#c0300a'],
  water:    ['#3a8cff', '#bfe4ff', '#1a4fb0'],
  grass:    ['#4cc23a', '#b6f08a', '#2a7a1c'],
  electric: ['#ffd21a', '#fffbd0', '#c89400'],
  ice:      ['#7fe0ff', '#f0ffff', '#3aa6d0'],
  fighting: ['#ff8a2a', '#ffd9a0', '#b04a10'],
  poison:   ['#a64ad6', '#e0a8ff', '#5e1f86'],
  ground:   ['#c8913f', '#f0d39a', '#7a5020'],
  flying:   ['#a8c8ff', '#ffffff', '#6080c0'],
  psychic:  ['#ff5c9a', '#ffc4dc', '#b0205a'],
  bug:      ['#a8c21a', '#e4f27a', '#5e7010'],
  rock:     ['#b8a878', '#e6dcb8', '#6e6040'],
  ghost:    ['#8a5cc8', '#d0b0ff', '#3c2066'],
  dragon:   ['#6a5cff', '#c0b8ff', '#2c1ca8'],
  dark:     ['#5a4048', '#c08090', '#1e1418'],
  steel:    ['#b8c8d8', '#ffffff', '#6a7a8a'],
  fairy:    ['#ff8ae0', '#ffe0f6', '#c04a9a'],
};
export const fxPalette = (type: string) => PAL[type] ?? PAL.normal;

const MAX_PARTICLES = 520;
const MAX_EFFECTS = 160;
const MAX_NUMBERS = 24;
/** 같은 대상의 숫자를 한데 묶는 시간(ms). */
const NUMBER_MERGE_MS = 200;
/** 같은 대상이 다시 하얗게 번쩍이기까지의 최소 간격 — 집중 사격에 스프라이트가 내내 하얗게 뜨지 않게. */
const FLASH_GAP_MS = 260;
const FLASH_WHITE_MS = 50;
const FLASH_FADE_MS = 90;
const SHAKE_MS = 220;
const SHAKE_COOLDOWN_MS = 900;
const SHAKE_FATIGUE_MS = 4000;
/** 꼬리 입자는 프레임이 아니라 이동 거리마다 떨군다(멈춘 투사체는 아무것도 안 흘린다, 주사율과 무관). */
const DROP_EVERY_PX = 10;
const NUM_FONT = `'Galmuri11', 'Apple SD Gothic Neo', sans-serif`;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - 2 * (1 - t) * (1 - t));
const clamp01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const REST: MotionOut = Object.freeze({ dx: 0, dy: 0, sx: 1, sy: 1, flash: 0, white: false });
const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

/** 탭이 가려져 있나 — 그 동안은 그리기 루프(rAF)가 돌지 않는다. */
const hiddenTab = () => isBrowser && document.hidden;

export class CombatFx {
  /** Node(시뮬·테스트)에서는 꺼진다. */
  enabled = isBrowser;
  /** 모션 축소 요청(prefers-reduced-motion) — 흔들림·섬광 없음, 넉백 2px 이하, 입자 절반, 출렁임 없음. */
  reduced = false;
  private speed = 1;
  /** 모션 길이를 나누는 값(배속, 최대 2.5) / 입자 수 배율(1/√배속, 모션 축소면 절반). */
  private mScale = 1;
  private pk = 1;
  private motions = new Map<string, Motion[]>();
  private faces = new Map<string, number>();
  private flashAt = new Map<string, number>();
  private faintHold = new Map<string, number>();
  private particles: Particle[] = [];
  private effects: Effect[] = [];
  private shots: Shot[] = [];
  private corpses: Corpse[] = [];
  private nums: Num[] = [];
  private numSeq = 0;
  private queue: { at: number; fn: () => void }[] = [];
  private trails = new Map<string, Trail>();
  private statusAt = new Map<string, { last: number; seen: number }>();
  private shakeT0 = -1e9; private shakeMag = 0; private shakeX = 1; private shakeY = 0;
  private busyUntil = 0;
  private shakeReqT = -1e9;
  private shakeHeat = 0;
  private noRing = false;
  private decals: Decal[] = [];
  private frameLights: FxLight[] = [];
  /** 떠 있는 높이(비행·고스트) — 기절 연출이 그 높이에서 시작하게 화면이 알려 준다. */
  private lifts = new Map<string, number>();

  constructor() {
    if (this.enabled && typeof window.matchMedia === 'function') {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reduced = mq.matches;
      this.retune();
      mq.addEventListener?.('change', e => { this.reduced = e.matches; this.retune(); });
    }
  }

  now() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }

  /** 게임 배속(1·3·5). 모션은 최대 2.5배까지만 빨라지고(그 이상은 읽을 수 없다), 입자는 1/√배속으로 줄인다. */
  setTimeScale(speed: number) {
    if (speed === this.speed || !(speed > 0)) return;
    this.speed = speed; this.retune();
  }
  private retune() {
    this.mScale = Math.min(Math.max(this.speed, 1), 2.5);
    this.pk = (this.reduced ? 0.5 : 1) / Math.sqrt(Math.max(this.speed, 1));
  }
  /** 연출 길이를 배속에 맞춘다(110ms 아래로는 줄이지 않는다 — 원래 더 짧으면 그대로). */
  scaleMs(base: number) { return Math.max(Math.min(base, 110), base / this.mScale); }

  // ── 이벤트 ───────────────────────────────────────────────────────────────
  /**
   * 공격 개시 — 공격자 모션 + (특수기) 기 모으기 또는 총구 섬광.
   *  · quick: 싱글 TD — 엔진 투사체가 이미 떠났으므로 예비 동작을 짧게(정점 80ms).
   *  · charge: 아레나 특수기 — CHARGE_MS 동안 기를 모은 뒤 호출부가 투사체를 띄운다. 없으면 총구 섬광.
   *  · keepFacing: 바라보는 방향을 바꾸지 않는다(걷는 방향을 보는 적).
   */
  cast(id: string, from: V, to: V, type: string, cls: MoveClass,
    opts: { reach?: number; quick?: boolean; charge?: boolean; keepFacing?: boolean } = {}) {
    if (!this.enabled) return;
    const t = this.now();
    const dx = to.x - from.x, dy = to.y - from.y, d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;
    if (!opts.keepFacing && Math.abs(dx) > 2) this.faces.set(id, dx > 0 ? 1 : -1);
    const rm = this.reduced ? 0.4 : 1;
    if (cls === 'physical') {
      const mag = Math.min(opts.reach ?? 20, d * 0.4) * rm;
      const [dur, a, b, c] = opts.quick ? [240, 35 / 240, 80 / 240, 120 / 240] : [300, LUNGE_WINDUP_MS / 300, LUNGE_HIT_MS / 300, 170 / 300];
      const m: Motion = { t0: t, dur: this.scaleMs(dur), kind: 'lunge', ux, uy, mag, a, b, c, ox: 0, oy: 0 };
      this.pushMotion(id, m);
      this.busy(t + m.dur + 40);
    } else {
      const m: Motion = { t0: t, dur: this.scaleMs(280), kind: 'recoil', ux, uy, mag: 5 * rm, a: 0, b: 0, c: 0, ox: 0, oy: 0 };
      this.pushMotion(id, m);
      const [c, l] = fxPalette(type);
      if (opts.charge) {
        this.addEffect({ kind: 'charge', x: from.x + ux * 14, y: from.y + uy * 14, t0: t, dur: CHARGE_MS, color: c, color2: l, r0: 22, r1: 4, ang: 0, seed: 0 });
      } else {
        this.addEffect({ kind: 'muzzle', x: from.x + ux * 16, y: from.y + uy * 16, t0: t, dur: 90, color: c, color2: l, r0: 4, r1: 16, ang: 0, seed: 0 });
      }
      this.busy(t + m.dur + 40);
    }
  }

  /**
   * 피격 반응 — 넉백·찌그러짐·섬광. `from` = 맞은 방향의 근원.
   * 흔들림은 급소 + 효과 굉장일 때만(그것도 enemy=적이 타워를 때린 경우는 제외).
   */
  hit(id: string, at: V, from: V, opts: { crit?: boolean; eff?: number; light?: boolean; enemy?: boolean } = {}) {
    if (!this.enabled) return;
    const t = this.now();
    const dx = at.x - from.x, dy = at.y - from.y, d = Math.hypot(dx, dy) || 1;
    const ux = dx / d, uy = dy / d;
    const eff = opts.eff ?? 1;
    let mag = opts.light ? 3 : opts.crit ? 11 : eff >= 2 ? 8 : eff < 1 ? 3.5 : 5.5;
    if (this.reduced) mag = Math.min(mag, 2);
    // 진행 중이던 넉백의 현재 위치에서 이어서 시작한다(0으로 순간이동했다 다시 밀리지 않게).
    let ox = 0, oy = 0;
    const prev = this.motions.get(id)?.find(m => m.kind === 'hit');
    if (prev) {
      const p = (t - prev.t0) / prev.dur;
      if (p >= 0 && p < 1) { const o = hitOffset(prev, p); ox = o.x; oy = o.y; }
    }
    const m: Motion = { t0: t, dur: this.scaleMs(opts.crit ? 340 : 260), kind: 'hit', ux, uy, mag, a: 0, b: 0, c: 0, ox, oy };
    this.pushMotion(id, m);
    // 적이 타워를 치는 잔펀치와 광역에 휩쓸린 대상은 소리를 내지 않는다 — 한 번의 공격에 한 번.
    if (!opts.light && !opts.enemy) sfx.play(opts.crit ? 'crit' : 'hit');
    if (!this.reduced) {
      if (t - (this.flashAt.get(id) ?? -1e9) >= FLASH_GAP_MS) this.flashAt.set(id, t);
      if (!opts.light) {
        this.addEffect({ kind: 'flash', x: at.x, y: at.y, t0: t, dur: opts.crit ? 170 : 110, color: '#ffffff', r0: 8, r1: opts.crit ? 38 : 28, ang: 0, seed: 0 });
      }
    }
    if (opts.crit && eff >= 2 && !opts.enemy) this.shake(4, { x: ux, y: uy });
    this.busy(t + Math.max(m.dur + 40, FLASH_WHITE_MS + FLASH_FADE_MS + 20));
  }

  /** 빗나감 — 맞을 뻔한 쪽이 옆으로 살짝 비켜선다(8px, 160ms). `from` = 공격이 온 쪽. */
  dodge(id: string, at: V, from: V) {
    if (!this.enabled || this.reduced) return;
    const t = this.now();
    const dx = at.x - from.x, dy = at.y - from.y, d = Math.hypot(dx, dy) || 1;
    // 공격 진행 방향의 수직(아래쪽 우선 — 화면에서 뒤로 물러서는 느낌).
    let px = -dy / d, py = dx / d;
    if (py < 0) { px = -px; py = -py; }
    this.pushMotion(id, { t0: t, dur: this.scaleMs(160), kind: 'dodge', ux: px, uy: py, mag: 8, a: 0, b: 0, c: 0, ox: 0, oy: 0 });
    this.busy(t + 220);
  }

  /**
   * 명중 지점 폭발(타입별). aoeRadius가 있으면 범위 링까지.
   * plain = 링·타격 자국 없이 파편만(적의 잔펀치, 허공에서 꺼지는 투사체).
   */
  impact(at: V, type: string, cls: MoveClass,
    opts: { from?: V; crit?: boolean; eff?: number; aoeRadius?: number; scale?: number; plain?: boolean } = {}) {
    if (!this.enabled) return;
    const t = this.now();
    const eff = opts.eff ?? 1;
    const s = (opts.scale ?? 1) * (opts.crit ? 1.35 : 1) * (eff >= 2 ? 1.3 : eff < 1 ? 0.75 : 1);
    const [c, l, k] = fxPalette(type);
    const ang = opts.from ? Math.atan2(at.y - opts.from.y, at.x - opts.from.x) : rnd(0, Math.PI * 2);
    const pk = this.pk, full = !opts.plain;
    const strong = full && (!!opts.crit || eff >= 2 || !!opts.aoeRadius);
    const P = (n: number) => Math.max(1, Math.round(n * s * pk));
    const floor = at.y + 20;
    const fx = (kind: EffectKind, dur: number, r0: number, r1: number, col: string, col2: string, col3: string, seed = 0, delay = 0, a = ang) => {
      if (full) this.addEffect({ kind, x: at.x, y: at.y, t0: t + delay, dur, color: col, color2: col2, color3: col3, r0, r1, ang: a, seed });
    };
    this.noRing = !full;

    switch (type) {
      case 'fire':
        fx('flame', 380, 0, 24 * s, c, l, k, strong ? 7 : 5);
        this.radial(at, P(12), 60, 170, 'ember', [l, c, '#ffb020'], 3 * s, 460, { g: -70 });
        this.radial(at, P(3), 12, 34, 'smoke', ['#4a3c40'], 8 * s, 640, { g: -46 });
        this.decal('scorch', at, strong, 17 * s); break;
      case 'water':
        fx('splash', 420, 4, 26 * s, c, l, k, Math.random() * 99);
        this.radial(at, P(11), 70, 170, 'dot', [l, c, '#ffffff'], 2.2 * s, 520, { g: 430, upBias: 110 });
        this.decal('puddle', at, strong, 17 * s); break;
      case 'grass':
        fx('swirl', 360, 6, 30 * s, c, l, k);
        this.radial(at, P(10), 50, 140, 'leaf', [c, l, k], 5 * s, 680, { g: 40, drag: 2.5, spin: 9 }); break;
      case 'electric':
        if (strong) fx('strike', 300, 0, 190, l, c, k, Math.random() * 1000);
        for (let i = 0; i < P(5); i++) fx('bolt', 170, 4, rnd(20, 36) * s, l, c, k, Math.random() * 1000, rnd(0, 70), rnd(0, Math.PI * 2));
        this.radial(at, P(8), 90, 210, 'spark', [l, c], 2.4 * s, 240, { drag: 4 }); break;
      case 'ice':
        fx('spikes', 560, 0, 20 * s, c, l, k);
        this.radial(at, P(6), 50, 130, 'shard', [l, c, '#ffffff'], 4.4 * s, 420, { g: 160, drag: 1.5, spin: 6 });
        if (full) this.radial(at, P(8), 60, 170, 'shard', [l, c, '#ffffff'], 4.4 * s, 380, { g: 340, upBias: 70, spin: 8, delay: 400, floor });
        this.decal('frost', at, strong, 18 * s); break;
      case 'fighting':
        fx('burst', 230, 12, 42 * s, l, c, k, 8);
        this.ring(at, '#ffffff', 10, 44 * s, 240, 4);
        this.radial(at, P(7), 90, 190, 'spark', [l, '#ffffff', c], 2.6 * s, 240, { drag: 5 }); break;
      case 'poison':
        fx('splash', 460, 4, 20 * s, c, l, k, Math.random() * 99);
        this.radial(at, P(9), 20, 80, 'bubble', [l, c], 4.4 * s, 760, { g: -70, drag: 1.2 });
        this.decal('goo', at, strong, 15 * s); break;
      case 'ground':
        this.radial(at, P(5), 24, 70, 'smoke', ['#b08a58', '#8a6a40'], 9 * s, 620, { g: -15 });
        this.radial(at, P(9), 70, 180, 'rock', [c, k, l], 3.6 * s, 640, { g: 560, upBias: 130, spin: 8, floor });
        this.decal('crack', at, full, 22 * s); break;
      case 'flying':
        for (let i = 0; i < 3; i++) fx('wind', 280, 8, (20 + i * 9) * s, '#ffffff', c, k, i, i * 50, ang + (i - 1) * 0.7);
        this.radial(at, P(6), 50, 120, 'feather', ['#ffffff', l, c], 4.8 * s, 760, { g: 36, drag: 2.2, spin: 5 }); break;
      case 'psychic':
        fx('orb', 300, 0, 13 * s, l, c, k);
        for (let i = 0; i < 3; i++) this.ring(at, i % 2 ? l : c, 6, (24 + i * 11) * s, 340, 3, i * 80);
        this.radial(at, P(7), 40, 110, 'star', [l, '#ffffff'], 3 * s, 460, { drag: 2 }); break;
      case 'bug':
        fx('swirl', 280, 4, 22 * s, c, l, k);
        this.radial(at, P(9), 60, 150, 'spark', [l, c], 2.2 * s, 320, { drag: 3 }); break;
      case 'rock':
        fx('burst', 200, 8, 30 * s, l, c, k, 7);
        this.radial(at, P(10), 70, 190, 'rock', [c, k, l], 4.8 * s, 720, { g: 620, upBias: 140, spin: 7, floor });
        this.radial(at, P(4), 18, 50, 'smoke', ['#a89c80', '#847858'], 9 * s, 560, { g: -10 });
        this.decal('dust', at, strong, 16 * s); break;
      case 'ghost':
        fx('orb', 380, 0, 20 * s, l, c, k);
        this.radial(at, P(7), 15, 60, 'smoke', ['#6e46aa', '#3c2066'], 8 * s, 680, { g: -40 }); break;
      case 'dragon':
        fx('swirl', 380, 6, 34 * s, c, '#9ad0ff', k);
        this.radial(at, P(12), 70, 190, 'ember', [l, c, '#9ad0ff'], 3 * s, 480, { g: -20, drag: 1.5 });
        this.ring(at, c, 8, 38 * s, 280, 4); break;
      case 'dark':
        fx('cross', 260, 0, 30 * s, '#1a0f14', '#ff3b5c', k);
        this.radial(at, P(7), 30, 90, 'smoke', ['#2a1a22', '#4a2030'], 6.5 * s, 540, { g: -20 }); break;
      case 'steel':
        fx('burst', 190, 8, 32 * s, '#ffffff', l, k, 6);
        this.radial(at, P(13), 120, 270, 'spark', ['#ffffff', l, '#ffe9a0'], 2.4 * s, 280, { drag: 5, g: 220 }); break;
      case 'fairy':
        this.ring(at, l, 6, 30 * s, 300, 3); this.ring(at, c, 4, 20 * s, 240, 2, 60);
        this.radial(at, P(9), 40, 120, 'star', [l, c, '#ffffff'], 3.4 * s, 660, { drag: 2, g: -20 });
        this.radial(at, P(4), 30, 90, 'petal', [c, l], 4 * s, 700, { g: 30, drag: 2, spin: 5 }); break;
      default:
        fx('burst', 200, 8, 32 * s, '#ffffff', l, k, 8);
        this.radial(at, P(8), 70, 150, 'star', ['#ffffff', l], 3 * s, 360, { drag: 3 });
    }

    // 물리기: 타격 자국(할퀴기 / 베기) — 격투·땅·바위는 위에서 따로 표현.
    if (full && cls === 'physical' && type !== 'fighting' && type !== 'ground' && type !== 'rock') {
      const claw = type === 'normal' || type === 'dark' || type === 'dragon' || type === 'bug' || type === 'ghost';
      fx(claw ? 'claw' : 'slash', 220, 0, 29 * s, '#ffffff', c, k, 0, 0, ang + Math.PI / 2 + rnd(-0.35, 0.35));
    }
    if (opts.crit) {
      this.addEffect({ kind: 'burst', x: at.x, y: at.y, t0: t, dur: 260, color: '#fff6b0', color2: '#ffc83a', color3: '#8a3a10', r0: 14, r1: 50 * s, ang: rnd(0, 6), seed: 11 });
      this.radial(at, P(6), 150, 280, 'spark', ['#fff6b0', '#ffffff'], 2.6, 260, { drag: 5 });
    }
    if (opts.aoeRadius && opts.aoeRadius > 20) {
      this.addEffect({ kind: 'dome', x: at.x, y: at.y, t0: t, dur: 420, color: c, color2: l, color3: k, r0: 10, r1: opts.aoeRadius, ang: 0, seed: 0, width: 6 });
      const n = Math.max(4, Math.round(Math.min(18, opts.aoeRadius / 6) * pk));
      const shape: Particle['shape'] = type === 'grass' ? 'leaf' : type === 'water' || type === 'poison' ? 'bubble' : type === 'rock' || type === 'ground' ? 'rock' : type === 'ice' ? 'shard' : 'ember';
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        this.spawn({ x: at.x + Math.cos(a) * opts.aoeRadius * 0.8, y: at.y + Math.sin(a) * opts.aoeRadius * 0.66, vx: Math.cos(a) * 34, vy: Math.sin(a) * 30 - 24, g: 0, drag: 2, t0: t + 90, life: 460, size: 3.4, color: i % 2 ? l : c, shape, rot: a, vr: 3, add: false });
      }
    }
    this.noRing = false;
    this.busy(t + 900);
  }

  /**
   * 효과가 직접 날리는 투사체(아레나·적 공격용 — 엔진에 날아가는 투사체가 없는 곳).
   * dim = 빛무리 없이 흐린 꼬리(적의 공격이 아군 공격보다 눈에 덜 띄게), drops=false = 꼬리 입자 없음.
   */
  shot(from: V, to: V, type: string, cls: MoveClass, dur: number, onArrive?: () => void, opts: ShotOpts = {}) {
    // 탭이 가려지면 그리기 루프가 멈춰 대기열이 끝없이 쌓인다 — 날리지 않고 바로 도착시킨다
    if (!this.enabled || hiddenTab()) { onArrive?.(); return; }
    const t = this.now();
    const d = Math.hypot(to.x - from.x, to.y - from.y);
    const arc = type === 'rock' || type === 'ground' || type === 'poison' ? Math.min(40, d * 0.25) : 0;
    this.shots.push({
      from: { ...from }, to: { ...to }, t0: t, dur, type, cls, arc,
      scale: (opts.scale ?? 1) * (opts.big ? 1.35 : 1), dim: !!opts.dim, drops: opts.drops !== false,
      tr: { pts: [], seen: t, ox: from.x, oy: from.y, lx: from.x, ly: from.y, acc: 0 }, onArrive,
    });
    this.busy(t + dur + 400);
  }

  /** ms 뒤에 실행(연출 타이밍 맞추기) — 그리기 루프가 처리. */
  later(ms: number, fn: () => void) {
    if (!this.enabled || hiddenTab()) { fn(); return; }
    this.queue.push({ at: this.now() + ms, fn });
    this.busy(this.now() + ms + 400);
  }

  /** 연기 펑(스프라이트 없는 기절). */
  /** 연기. `sound` 는 포켓몬이 기절한 자리에서만 — 적이 쓰러질 때도 이 연기를 쓴다(그쪽은 corpse 가 소리를 낸다). */
  faint(at: V, sound = false) {
    if (!this.enabled) return;
    if (sound) sfx.play('faint');
    const pk = this.pk;
    this.radial(at, Math.max(3, Math.round(10 * pk)), 20, 70, 'smoke', ['#f0f0f4', '#c8c8d4'], 9, 560, { g: -25, drag: 1.5 });
    this.radial(at, Math.max(2, Math.round(6 * pk)), 50, 110, 'star', ['#ffffff'], 2.4, 400, { drag: 2.5 });
    this.busy(this.now() + 700);
  }

  /**
   * 기절한 적의 마지막 모습 — 엔진은 그 프레임에 적을 지우므로 이 캔버스가 대신 그린다.
   * 60ms 하얗게 → 맞은 방향으로 튕겨 오르며 0.6배로 줄고 사라짐(240ms), 120ms에 연기 + 동전.
   */
  corpse(src: string | undefined, at: V, from: V | undefined, opts: { boss?: boolean; flip?: boolean; lift?: number } = {}) {
    if (!this.enabled) return;
    const sp = src ? loadSprite(src) : null;
    const t = this.now();
    this.coins(at, opts.boss ? 9 : 2);
    sfx.play('ko');
    if (!sp || !sp.ready) { this.faint(at); return; }
    let ux = 0, uy = -1;
    if (from) { const dx = at.x - from.x, dy = at.y - from.y, d = Math.hypot(dx, dy) || 1; ux = dx / d; uy = dy / d; }
    const dur = this.scaleMs(opts.boss ? 520 : 260);
    this.corpses.push({ sp, x: at.x, y: at.y + (opts.boss ? BOSS_FOOT : FOOT) - (opts.lift ?? 0), ux, uy, size: opts.boss ? BOSS_SIZE : UNIT_SIZE, flip: !!opts.flip, t0: t, dur });
    const p = { x: at.x, y: at.y };
    this.later(dur * 0.5, () => this.faint({ x: p.x + ux * 8, y: p.y + uy * 8 }));
    if (opts.boss) {
      for (let i = 0; i < 3; i++) this.addEffect({ kind: 'dome', x: at.x, y: at.y + 16, t0: t + i * 130, dur: 560, color: i % 2 ? '#ffc83a' : '#ff5a3a', color2: '#fff6b0', color3: '#5a1010', r0: 12, r1: 110 + i * 34, ang: 0, seed: i, width: 7 });
      this.addEffect({ kind: 'burst', x: at.x, y: at.y, t0: t, dur: 380, color: '#fff6b0', color2: '#ff7a1a', color3: '#5a1010', r0: 20, r1: 92, ang: rnd(0, 6), seed: 13 });
      this.radial(at, Math.round(20 * this.pk), 90, 260, 'ember', ['#fff6b0', '#ffc83a', '#ff5a3a'], 4, 760, { g: 120, upBias: 60 });
    }
    this.busy(t + dur + 900);
  }

  // ── 판 위의 사건(순수 시각) — BoardPainter 가 스토어의 변화를 보고 부른다 ───────────────
  /** 처치 보상 동전 — 튀어 올랐다가 바닥에서 한 번 튀고 사라진다. */
  coins(at: V, n: number) {
    if (!this.enabled) return;
    const t = this.now(), m = Math.max(1, Math.round(n * Math.min(1, this.pk * 1.2)));
    for (let i = 0; i < m; i++) {
      this.spawn({ x: at.x + rnd(-5, 5), y: at.y, vx: rnd(-46, 46) * (n > 4 ? 1.8 : 1), vy: rnd(-170, -115), g: 560, drag: 0.4, t0: t + 60 + i * 26, life: 620, size: 3.6, color: '#ffc83a', shape: 'coin', rot: rnd(0, 3), vr: 15, add: false, floor: at.y + 20 });
    }
    this.busy(t + 900);
  }
  /** 타워를 내려놓음 — 발밑 먼지. */
  placed(at: V, color: string) {
    if (!this.enabled) return;
    const t = this.now(), y = at.y + FOOT;
    const n = Math.max(4, Math.round(10 * this.pk));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      this.spawn({ x: at.x + Math.cos(a) * 14, y: y + Math.sin(a) * 5, vx: Math.cos(a) * 70, vy: Math.sin(a) * 22 - 14, g: 0, drag: 3.4, t0: t, life: 420, size: 5, color: '#e6dcc4', shape: 'smoke', rot: 0, vr: 0, add: false });
    }
    // 발판 둘레로 눕혀 퍼진다 — 세워 그리면 막 놓은 포켓몬을 가린다
    this.addEffect({ kind: 'dome', x: at.x, y, t0: t, dur: 340, color, color2: '#ffffff', color3: '#14101a', r0: 24, r1: 44, ang: 0, seed: 0, width: 2, flat: 0.36 });
    this.busy(t + 600);
  }
  levelUp(at: V) {
    if (!this.enabled) return;
    const t = this.now(), y = at.y + FOOT;
    this.addEffect({ kind: 'column', x: at.x, y, t0: t, dur: 620, color: '#4a9aff', color2: '#bfe4ff', color3: '#1a4fb0', r0: 15, r1: 30, ang: 0, seed: 0 });
    this.addEffect({ kind: 'chevrons', x: at.x + 26, y: at.y, t0: t, dur: 620, color: '#4a9aff', color2: '#e0f4ff', color3: '#14306a', r0: 0, r1: 26, ang: 0, seed: 0 });
    this.busy(t + 700);
  }
  /** 진화 — 빛기둥과 별이 터지고, 스프라이트는 흰 실루엣에서 새 모습으로 바뀐다(evolveGlow). */
  evolved(id: string, at: V) {
    if (!this.enabled) return;
    const t = this.now(), y = at.y + FOOT;
    this.evoAt.set(id, t);
    sfx.play('evolve');
    this.addEffect({ kind: 'column', x: at.x, y, t0: t, dur: 1100, color: '#ffc83a', color2: '#fff6b0', color3: '#8a5a10', r0: 24, r1: 58, ang: 0, seed: 0 });
    for (let i = 0; i < 3; i++) this.addEffect({ kind: 'dome', x: at.x, y, t0: t + 260 + i * 170, dur: 520, color: '#ffc83a', color2: '#ffffff', color3: '#8a5a10', r0: 8, r1: 66 + i * 14, ang: 0, seed: i, width: 4 });
    this.radial({ x: at.x, y: at.y }, Math.round(18 * Math.max(0.5, this.pk)), 50, 170, 'star', ['#ffffff', '#fff6b0', '#ffc83a'], 3.6, 900, { drag: 1.8, g: -20, delay: 420 });
    this.busy(t + 1500);
  }
  private evoAt = new Map<string, number>();
  /** 진화 직후 흰 실루엣 세기(1→0, 깜빡임). */
  evolveGlow(id: string, now = this.now()): number {
    const t = this.evoAt.get(id);
    if (t === undefined) return 0;
    const p = (now - t) / 900;
    if (p >= 1) { this.evoAt.delete(id); return 0; }
    return p < 0.45 ? 1 : this.reduced ? 1 - p : Math.floor(p * 18) % 2 ? 1 - p : 1;
  }
  healed(at: V) {
    if (!this.enabled) return;
    this.radial({ x: at.x, y: at.y + 10 }, Math.max(4, Math.round(8 * this.pk)), 10, 34, 'star', ['#b6f08a', '#ffffff', '#4cc23a'], 3.2, 700, { g: -110, drag: 1.2 });
    this.busy(this.now() + 800);
  }
  /** 거점이 뚫림 — 붉은 충격파. */
  baseHit(at: V) {
    if (!this.enabled) return;
    sfx.play('leak');
    const t = this.now();
    this.addEffect({ kind: 'dome', x: at.x, y: at.y + 8, t0: t, dur: 480, color: '#ff4a3a', color2: '#ffd0c0', color3: '#5a1010', r0: 8, r1: 74, ang: 0, seed: 0, width: 6 });
    this.radial(at, Math.max(4, Math.round(9 * this.pk)), 80, 190, 'shard', ['#9fe8ff', '#ffffff', '#4aa8e8'], 4.4, 620, { g: 420, upBias: 100, spin: 9, floor: at.y + 18 });
    this.busy(t + 800);
  }
  private decal(kind: Decal['kind'], at: V, on: boolean, r: number) {
    if (!on || this.speed > 3 && Math.random() < 0.6) return;
    this.decals.push({ kind, x: at.x, y: at.y + 18, t0: this.now(), dur: 2600, r, seed: Math.random() * 100 });
    if (this.decals.length > 26) this.decals.splice(0, this.decals.length - 26);
  }
  setLift(id: string, v: number) { if (this.enabled) this.lifts.set(id, v); }
  lift(id: string) { return this.lifts.get(id) ?? 0; }

  /** 설정 「데미지 숫자 표시」 — 끄면 숫자(MISS 포함)를 띄우지 않는다. 설정 화면과 판 시작 때 맞춘다. */
  showNumbers = true;

  /** 떠오르는 도트 숫자 — 톡 튀어나와 26px 떠오르고 마지막 200ms에 사라진다. 최대 24개. */
  /** @param opts.key 맞는 쪽의 id — 같은 대상의 숫자가 0.2초 안에 이어지면 한 숫자에 더해 겹치지 않게 한다. */
  number(at: V, text: string, opts: { color?: string; size?: number; key?: string } = {}) {
    if (!this.enabled || !this.showNumbers) return;
    const t = this.now();
    const same = opts.key ? this.nums.find(n => n.key === opts.key && t - n.t0 < NUMBER_MERGE_MS) : undefined;
    if (same) {
      same.text = String(Number(same.text) + Number(text));
      if ((opts.size ?? 16) > same.size) { same.size = opts.size!; same.color = opts.color ?? same.color; }
      return;
    }
    const seq = this.numSeq++;
    // 같은 대상에 연달아 꽂히는 숫자가 한 점에 겹치지 않게 번호로 좌우를 벌린다.
    const jx = ((seq * 37) % 21) - 10, jy = ((seq * 53) % 9) - 4;
    this.nums.push({ key: opts.key, text, x: at.x + jx, y: at.y + jy, t0: t, dur: 600 / Math.min(this.mScale, 1.6), color: opts.color ?? '#ffffff', size: opts.size ?? 16 });
    if (this.nums.length > MAX_NUMBERS) this.nums.splice(0, this.nums.length - MAX_NUMBERS);
    this.busy(t + 700);
  }

  /**
   * 화면 흔들림 — 보스 처치·목숨 손실처럼 드문 사건에만. 900ms 안에는 다시 흔들지 않는다.
   * 피로: 요청이 4초 안쪽 간격으로 이어지면(적이 줄줄이 새는 중, 급소 연타) 두 번째는 절반 세기, 그 뒤로는
   *   요청이 4초 동안 끊길 때까지 흔들지 않는다 — 실측: 5배속으로 적이 샐 때 1초마다 흔들렸다. force 는 피로 무시(보스 처치).
   */
  shake(mag: number, dir?: V, force = false) {
    if (!this.enabled || this.reduced) return;
    const t = this.now();
    const calm = t - this.shakeReqT >= SHAKE_FATIGUE_MS;
    this.shakeReqT = t;
    if (t - this.shakeT0 < SHAKE_COOLDOWN_MS) return;
    if (!force) {
      const heat = calm ? 0 : this.shakeHeat + 1;
      if (heat >= 2) return;
      this.shakeHeat = heat;
      if (heat === 1) mag *= 0.5;
    }
    this.shakeT0 = t; this.shakeMag = mag;
    if (dir && (dir.x || dir.y)) { const d = Math.hypot(dir.x, dir.y); this.shakeX = dir.x / d; this.shakeY = dir.y / d; }
    else { const a = rnd(0, Math.PI * 2); this.shakeX = Math.cos(a); this.shakeY = Math.sin(a); }
    this.busy(t + SHAKE_MS + 40);
  }

  /** 기절 표시(회색·반투명)를 ms 동안 미룬다 — 날아오는 공격이 닿기 전에 먼저 쓰러져 보이지 않게. */
  deferFaint(id: string, ms: number) {
    if (!this.enabled) return;
    const until = this.now() + ms;
    this.faintHold.set(id, until);
    this.busy(until + 80);
  }
  faintHeld(id: string, now = this.now()): boolean {
    const u = this.faintHold.get(id);
    if (u === undefined) return false;
    if (now < u) return true;
    this.faintHold.delete(id);
    return false;
  }

  // ── 조회 ─────────────────────────────────────────────────────────────────
  /** 지금 움직임(돌진·힘 모으기 등)이 걸려 있는가. */
  acting(id: string): boolean { return this.motions.has(id); }

  /** 스프라이트 오프셋·스케일·섬광. 렌더 때마다 부른다. 움직임이 없으면 공용 상수를 돌려준다(바꾸지 말 것). */
  motion(id: string, now = this.now()): MotionOut {
    const list = this.motions.get(id);
    const ft = this.flashAt.get(id);
    if (!list && ft === undefined) return REST;
    const out: MotionOut = { dx: 0, dy: 0, sx: 1, sy: 1, flash: 0, white: false };
    if (ft !== undefined) {
      const el = now - ft;
      if (el >= 0 && el < FLASH_WHITE_MS) { out.flash = 1; out.white = true; }
      else if (el >= 0 && el < FLASH_WHITE_MS + FLASH_FADE_MS) out.flash = 1 - (el - FLASH_WHITE_MS) / FLASH_FADE_MS;
      else if (el >= FLASH_GAP_MS) this.flashAt.delete(id);
    }
    if (!list) return out;
    let alive = 0;
    for (const m of list) {
      const p = (now - m.t0) / m.dur;
      if (p < 0 || p >= 1) continue;
      alive++;
      if (m.kind === 'lunge') {
        // 살짝 움츠림(예비 동작) → 가속하며 찌름 → 잠깐 머묾 → 부드럽게 복귀
        let k: number;
        if (p < m.a) k = -0.19 * easeOut(p / m.a);
        else if (p < m.b) { const u = (p - m.a) / (m.b - m.a); k = -0.19 + 1.19 * u * u; }
        else if (p < m.c) k = 1;
        else k = 1 - easeInOut((p - m.c) / (1 - m.c));
        out.dx += m.ux * m.mag * k; out.dy += m.uy * m.mag * k;
        if (k < 0) { out.sx *= 1 + 0.25 * k; out.sy *= 1 - 0.2 * k; }
        else { const sq = p < m.c ? k : k * 0.6; out.sx *= 1 + 0.1 * sq; out.sy *= 1 - 0.08 * sq; }
      } else if (m.kind === 'recoil') {
        // 살짝 뒤로 → 부풀며 방출
        const k = p < 0.4 ? -easeOut(p / 0.4) : -(1 - easeOut((p - 0.4) / 0.6));
        out.dx += m.ux * m.mag * k; out.dy += m.uy * m.mag * k;
        const pulse = Math.sin(clamp01(p / 0.6) * Math.PI);
        out.sx *= 1 + 0.08 * pulse; out.sy *= 1 + 0.08 * pulse;
      } else if (m.kind === 'dodge') {
        const k = Math.sin(p * Math.PI);
        out.dx += m.ux * m.mag * k; out.dy += m.uy * m.mag * k;
      } else {
        // 피격: 뒤로 밀림 + 감쇠 진동 + 찌그러짐
        const o = hitOffset(m, p);
        out.dx += o.x; out.dy += o.y;
        const decay = (1 - p) * (1 - p);
        const sq = this.reduced ? 0.04 : 0.12;
        out.sx *= 1 + sq * decay; out.sy *= 1 - sq * decay;
      }
    }
    if (!alive) this.motions.delete(id);
    return out;
  }

  /** 마지막으로 바라본 방향(+1 오른쪽 / -1 왼쪽). */
  facing(id: string): number | undefined { return this.faces.get(id); }
  setFacing(id: string, dir: 1 | -1) { if (this.enabled) this.faces.set(id, dir); }

  /**
   * 걷는 출렁임 — 위치에서 바로 구한다(상태 없음, 멈추면 그 자리에서 멎는다).
   * 최대 2px 통통 + 세로 ±3%.
   */
  walkBob(id: string, x: number, y: number): { dy: number; sy: number } {
    if (this.reduced) return NO_BOB;
    const ph = (x + y) * Math.PI / 18 + idPhase(id);
    return { dy: -Math.abs(Math.sin(ph)) * 2, sy: 1 + 0.03 * Math.cos(ph * 2) };
  }

  /** 마비 떨림 — 400ms마다 80ms 동안 좌우 2px. */
  statusJitter(id: string, kind: string | undefined, now = this.now()): number {
    if (kind !== 'paralysis' || this.reduced) return 0;
    const ph = (now + idPhase(id) * 97) % 400;
    return ph < 80 ? (Math.floor(ph / 20) % 2 ? 2 : -2) : 0;
  }

  shakeOffset(now = this.now()): V {
    const p = (now - this.shakeT0) / SHAKE_MS;
    if (p >= 1 || p < 0) return ZERO;
    const a = this.shakeMag * (1 - p) * (1 - p) * Math.sin(p * Math.PI * 5);
    return { x: Math.round(this.shakeX * a * 2) / 2, y: Math.round(this.shakeY * a * 2) / 2 };
  }

  /** 아직 그릴 게 남았나(그리기 루프를 돌릴지 판단). */
  active(now = this.now()) {
    return now < this.busyUntil || this.particles.length > 0 || this.effects.length > 0 || this.shots.length > 0
      || this.corpses.length > 0 || this.nums.length > 0 || this.queue.length > 0 || this.decals.length > 0;
  }

  forget(id: string) {
    this.motions.delete(id); this.faces.delete(id); this.flashAt.delete(id); this.faintHold.delete(id); this.statusAt.delete(id);
    this.lifts.delete(id); this.evoAt.delete(id);
  }

  clear() {
    this.motions.clear(); this.faces.clear(); this.flashAt.clear(); this.faintHold.clear(); this.statusAt.clear();
    this.lifts.clear(); this.evoAt.clear();
    this.particles.length = 0; this.effects.length = 0; this.shots = []; this.corpses.length = 0; this.nums.length = 0;
    this.decals.length = 0; this.frameLights.length = 0;
    this.queue = []; this.trails.clear(); this.busyUntil = 0; this.shakeT0 = -1e9;
  }

  // ── 그리기 ───────────────────────────────────────────────────────────────
  /** 이번 프레임의 빛 — 돌려주고 비운다(그리는 쪽이 프레임마다 한 번 부른다). */
  takeLights(): FxLight[] { const l = this.frameLights; this.frameLights = []; return l; }
  private light(x: number, y: number, r: number, a: number, color: string) {
    if (this.frameLights.length < 40) this.frameLights.push({ x, y, r, a, color });
  }

  /**
   * 엔진이 소유한 투사체(싱글 TD) 하나 그리기. key로 꼬리 궤적을 기억한다.
   * 쏜 자리(타워 한가운데)에서 hidePx만큼 벗어난 뒤부터 그린다 — 몸 한가운데서 튀어나오지 않게.
   */
  drawProjectile(sf: PixelSurface, key: string, x: number, y: number, type: string, cls: MoveClass, big: boolean, now: number) {
    let tr = this.trails.get(key);
    if (!tr) { tr = { pts: [], seen: now, ox: x, oy: y, lx: x, ly: y, acc: 0 }; this.trails.set(key, tr); }
    tr.seen = now;
    const hidePx = cls === 'physical' ? 26 : 16;
    if (Math.hypot(x - tr.ox, y - tr.oy) < hidePx) { tr.lx = x; tr.ly = y; return; }
    const drops = this.advance(tr, x, y), s = big ? 1.35 : 1;
    paintShot(sf.buf, sf.k, tr.pts, x, y, type, fxPalette(type), cls, s, false, now);
    this.shed(type, tr, x, y, s, now, drops);
    this.light(x, y, 92 * s, 0.85, fxPalette(type)[0]);
  }

  /** 유닛 발밑에 깔리는 자국(그을음·물웅덩이·금…) — 유닛보다 먼저, 바닥 겹에 그린다. */
  drawDecals(sf: PixelSurface, now = this.now()) {
    let w = 0;
    for (const d of this.decals) {
      const p = (now - d.t0) / d.dur;
      if (p >= 1) continue;
      this.decals[w++] = d;
      if (p >= 0) paintDecal(sf.buf, sf.k, d, p);
    }
    this.decals.length = w;
  }

  /** 매 프레임: 큐 처리 + 효과/입자/자체 투사체/시체 갱신·그리기. 숫자는 overlay()가 blit 뒤에 그린다. */
  draw(sf: PixelSurface, now = this.now(), dtMs = 16) {
    const g = sf.buf, k = sf.k;
    // rAF 첫 프레임의 시각은 그 직전에 잰 performance.now() 보다 앞설 수 있다 — 음수 dt 로 입자가 뒤로 가지 않게.
    const dt = Math.max(0, Math.min(0.05, dtMs / 1000 || 0));
    // 예약 실행
    if (this.queue.length) {
      let anyDue = false;
      for (let i = 0; i < this.queue.length; i++) if (this.queue[i].at <= now) { anyDue = true; break; }
      if (anyDue) {
        const due = this.queue.filter(q => q.at <= now);
        this.queue = this.queue.filter(q => q.at > now);
        for (const q of due) q.fn();
      }
    }
    // 자체 투사체
    if (this.shots.length) {
      let anyDone = false;
      for (const s of this.shots) {
        const p = (now - s.t0) / s.dur;
        if (p >= 1) { if (!s.done) { s.done = true; anyDone = true; s.onArrive?.(); } continue; }
        const e = clamp01(p);
        const x = s.from.x + (s.to.x - s.from.x) * e;
        const y = s.from.y + (s.to.y - s.from.y) * e - Math.sin(e * Math.PI) * s.arc;
        const drops = this.advance(s.tr, x, y);
        const pal = fxPalette(s.type);
        paintShot(g, k, s.tr.pts, x, y, s.type, pal, s.cls, s.scale, s.dim, now);
        if (s.drops) this.shed(s.type, s.tr, x, y, s.scale, now, drops);
        this.light(x, y, 80 * s.scale, s.dim ? 0.4 : 0.8, pal[0]);
      }
      if (anyDone) this.shots = this.shots.filter(s => !s.done);
    }
    // 오래 안 그려진 꼬리·상태 기억 정리
    if (this.trails.size > 64) for (const [key, v] of this.trails) if (now - v.seen > 500) this.trails.delete(key);
    if (this.statusAt.size > 64) for (const [key, v] of this.statusAt) if (now - v.seen > 2000) this.statusAt.delete(key);

    // 시체 — 스프라이트라 기기 해상도 겹에 바로 그린다(이펙트는 그 위에 얹힌다)
    let w = 0;
    if (this.corpses.length) {
      for (let i = 0; i < this.corpses.length; i++) {
        const c = this.corpses[i];
        const p = (now - c.t0) / c.dur;
        if (p >= 1) continue;
        this.corpses[w++] = c;
        const whiteEnd = 0.25, u = p < whiteEnd ? 0 : (p - whiteEnd) / (1 - whiteEnd), e = easeOut(u), z = 1 - 0.35 * e;
        drawSprite(sf.main, c.sp, c.x + c.ux * 16 * e, c.y + c.uy * 8 * e - Math.sin(u * Math.PI) * 10, sf.dpu, {
          flip: c.flip, size: c.size, sx: z, sy: z, alpha: 1 - u * u, ms: now, white: this.reduced ? 0 : p < whiteEnd ? 1 : Math.max(0, 1 - u * 2.2),
        });
        sf.touch();
      }
      this.corpses.length = w;
    }

    // 효과(제자리 압축 — 프레임마다 새 배열을 만들지 않는다)
    const effs = this.effects;
    w = 0;
    for (let i = 0; i < effs.length; i++) {
      const f = effs[i];
      const p = (now - f.t0) / f.dur;
      if (p >= 1) continue;
      effs[w++] = f;
      if (p < 0) continue;
      paintEffect(g, k, f, p, now);
      const L = LIGHT_OF[f.kind];
      if (L) this.light(f.x, f.y, (L + f.r1) * (0.7 + 0.3 * (1 - p)), 1 - p, f.color2 ?? f.color);
    }
    effs.length = w;

    // 입자
    const ps = this.particles;
    const skip = ps.length > MAX_PARTICLES ? ps.length - MAX_PARTICLES : 0; // 한도 초과분은 가장 오래된 것부터 버린다
    w = 0;
    for (let i = skip; i < ps.length; i++) {
      const q = ps[i];
      const age = now - q.t0;
      if (age >= q.life) continue;
      ps[w++] = q;
      if (age < 0) continue;
      const dr = Math.exp(-q.drag * dt);
      q.vx *= dr; q.vy = q.vy * dr + q.g * dt;
      q.x += q.vx * dt; q.y += q.vy * dt; q.rot += q.vr * dt;
      if (q.floor !== undefined && q.y > q.floor && q.vy > 0) { q.y = q.floor; q.vy *= -0.42; q.vx *= 0.6; q.vr *= 0.5; }
      paintParticle(g, k, q, age / q.life);
    }
    ps.length = w;
    g.globalAlpha = 1;
  }

  /** 데미지 숫자 — 이펙트를 화면에 붙인(blit) 뒤, 맨 위에. */
  overlay(sf: PixelSurface, now = this.now()) {
    if (!this.nums.length) return;
    const ctx = sf.main;
    let w = 0;
    ctx.imageSmoothingEnabled = false;
    for (let i = 0; i < this.nums.length; i++) {
      const n = this.nums[i];
      const p = (now - n.t0) / n.dur;
      if (p >= 1) continue;
      this.nums[w++] = n;
      const el = now - n.t0, fadeFrom = 1 - 200 / n.dur;
      ctx.globalAlpha = p > fadeFrom ? clamp01(1 - (p - fadeFrom) / (1 - fadeFrom)) : 1;
      const y = n.y - 26 * easeOut(p);
      const cv = dotText(n.text, n.color);
      // 도트 한 칸을 정수 px 로 — 튀어나오는 순간만 한 단계 크게.
      const base = Math.max(1, Math.round((n.size / 9) * sf.dpu));
      const z = base + (!this.reduced && el < 70 ? 1 : 0);
      if (cv) {
        ctx.drawImage(cv, Math.round(n.x * sf.dpu - (cv.width * z) / 2), Math.round(y * sf.dpu - (cv.height * z) / 2), cv.width * z, cv.height * z);
      } else {
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
        ctx.font = `bold ${Math.round(n.size * sf.dpu)}px ${NUM_FONT}`;
        ctx.lineWidth = 3 * sf.dpu; ctx.strokeStyle = '#14101a'; ctx.strokeText(n.text, n.x * sf.dpu, y * sf.dpu);
        ctx.fillStyle = n.color; ctx.fillText(n.text, n.x * sf.dpu, y * sf.dpu);
      }
      sf.touch();
    }
    this.nums.length = w;
    ctx.globalAlpha = 1;
  }

  /**
   * 상태이상 표시 — 대상 위에 겹쳐 그린다(draw() 다음에 부른다). 화상·독은 250ms마다 입자 하나,
   * 마비는 400ms마다 작은 번개, 얼음은 얼음 덩어리, 잠듦은 z, 혼란은 도는 별.
   */
  status(sf: PixelSurface, key: string, x: number, y: number, kind: string, now: number, size = 64) {
    let st = this.statusAt.get(key);
    if (!st) { st = { last: 0, seen: now }; this.statusAt.set(key, st); }
    st.seen = now;
    const slow = this.reduced ? 2 : 1, g = sf.buf, k = sf.k;
    switch (kind) {
      case 'burn':
        if (now - st.last >= 130 * slow) {
          st.last = now;
          this.spawn({ x: x + rnd(-13, 13), y: y + rnd(-2, 16), vx: rnd(-8, 8), vy: rnd(-56, -30), g: -30, drag: 1, t0: now, life: 460, size: rnd(2.6, 4), color: ['#ffb020', '#ff7a1a', '#ffe066'][Math.floor(Math.random() * 3)], shape: 'ember', rot: 0, vr: 0, add: false });
        }
        this.light(x, y, 70, 0.35, '#ff7a1a');
        break;
      case 'poison':
        if (now - st.last >= 220 * slow) {
          st.last = now;
          this.spawn({ x: x + rnd(-13, 13), y: y + rnd(-4, 14), vx: rnd(-6, 6), vy: rnd(-34, -20), g: -10, drag: 1, t0: now, life: 640, size: rnd(2.6, 4), color: Math.random() < 0.5 ? '#a64ad6' : '#e0a8ff', shape: 'bubble', rot: 0, vr: 0, add: false });
        }
        break;
      case 'paralysis':
        if (now - st.last >= 300 * slow) {
          st.last = now;
          this.addEffect({ kind: 'bolt', x: x + rnd(-14, 14), y: y + rnd(-14, 12), t0: now, dur: 150, color: '#fffbd0', color2: '#ffd21a', r0: 2, r1: rnd(12, 20), ang: rnd(0, Math.PI * 2), seed: Math.random() * 1000 });
        }
        break;
      case 'freeze': paintFrozen(g, k, x, y, size, now); break;
      case 'sleep':
        for (let i = 0; i < 2; i++) {
          const ph = this.reduced ? 0.3 + i * 0.3 : ((now / 1300) + i * 0.5) % 1;
          const zx = Math.round((x + size * 0.24 + ph * 9) * k), zy = Math.round((y - size * 0.32 - ph * 18) * k), n = ph > 0.5 ? 5 : 4;
          g.globalAlpha = ph > 0.8 ? 0.5 : 1;
          for (const [o, col] of [[1, '#14101a'], [0, '#dfe8ff']] as const) {
            g.fillStyle = col;
            g.fillRect(zx + o, zy + o, n, 1); g.fillRect(zx + o, zy + n - 1 + o, n, 1);
            for (let q = 1; q < n - 1; q++) g.fillRect(zx + n - 1 - q + o, zy + q + o, 1, 1);
          }
          g.globalAlpha = 1;
        }
        break;
      case 'confusion':
        for (let i = 0; i < 3; i++) {
          const a = (this.reduced ? 0 : now / 260) + i * 2.094;
          twinkle(g, (x + Math.cos(a) * 16) * k, (y - size * 0.4 + Math.sin(a) * 5) * k, 2.6 * k, '#ffe066');
        }
        break;
    }
  }

  // ── 내부 ─────────────────────────────────────────────────────────────────
  private busy(until: number) { if (until > this.busyUntil) this.busyUntil = until; }

  private pushMotion(id: string, m: Motion) {
    const list = this.motions.get(id);
    if (!list) { this.motions.set(id, [m]); return; }
    // 같은 종류는 최신 것만 — 연타에도 진폭이 쌓여 튀지 않게. 끝난 것도 여기서 치운다.
    let w = 0;
    for (let i = 0; i < list.length; i++) {
      const x = list[i];
      if (x.kind !== m.kind && m.t0 - x.t0 < x.dur) list[w++] = x;
    }
    list.length = w;
    list.push(m);
  }

  private addEffect(f: Effect) {
    this.effects.push(f);
    if (this.effects.length > MAX_EFFECTS + 32) this.effects.splice(0, this.effects.length - MAX_EFFECTS);
  }

  private ring(at: V, color: string, r0: number, r1: number, dur: number, width = 2.5, delay = 0) {
    if (this.noRing) return;
    this.addEffect({ kind: 'ring', x: at.x, y: at.y, t0: this.now() + delay, dur, color, r0, r1, ang: 0, seed: 0, width });
  }

  private spawn(p: Particle) {
    this.particles.push(p);
    // 평소엔 draw()가 한도를 지킨다. 그리는 쪽이 멈춘 채 쌓일 때만 여기서 한꺼번에 자른다.
    if (this.particles.length > MAX_PARTICLES * 2) this.particles.splice(0, this.particles.length - MAX_PARTICLES);
  }

  private radial(at: V, n: number, v0: number, v1: number, shape: Particle['shape'], colors: string[], size: number, life: number,
    o: { g?: number; drag?: number; add?: boolean; upBias?: number; spin?: number; delay?: number; floor?: number } = {}) {
    const t = this.now() + (o.delay ?? 0);
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2), v = rnd(v0, v1);
      this.spawn({
        x: at.x + rnd(-4, 4), y: at.y + rnd(-4, 4),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.upBias ?? 0) * rnd(0.5, 1),
        g: o.g ?? 0, drag: o.drag ?? 1, t0: t, life: life * rnd(0.7, 1.15), size: size * rnd(0.7, 1.25),
        color: colors[i % colors.length], shape, rot: rnd(0, Math.PI * 2), vr: rnd(-1, 1) * (o.spin ?? 0), add: !!o.add, floor: o.floor,
      });
    }
  }


  /** 꼬리 궤적 갱신 + 이번 프레임에 떨굴 입자 기회 수(이동 거리 10px마다 한 번). */
  private advance(tr: Trail, x: number, y: number): number {
    const moved = Math.hypot(x - tr.lx, y - tr.ly);
    tr.lx = x; tr.ly = y;
    const last = tr.pts[tr.pts.length - 1];
    if (!last || Math.hypot(last.x - x, last.y - y) > 1.5) { tr.pts.push({ x, y }); if (tr.pts.length > 9) tr.pts.shift(); }
    tr.acc += moved;
    if (tr.acc < DROP_EVERY_PX) return 0;
    const n = Math.min(4, Math.floor(tr.acc / DROP_EVERY_PX));
    tr.acc -= n * DROP_EVERY_PX;
    if (tr.acc > DROP_EVERY_PX) tr.acc = 0;
    return n;
  }

  /** 투사체가 지나간 자리에 흩뿌리는 입자 — 10px 이동마다 한 번의 기회, 확률은 타입별(배속·모션 축소면 더 줄인다). */
  private shed(type: string, tr: Trail, x: number, y: number, s: number, now: number, drops: number) {
    const d = SHED[type];
    if (!d || !drops) return;
    const pal = fxPalette(type), n = tr.pts.length, prev = tr.pts[Math.max(0, n - 3)] ?? { x: x - 1, y };
    const ang = Math.atan2(y - prev.y, x - prev.x);
    for (let i = 0; i < drops; i++) {
      if (Math.random() >= d.p * this.pk) continue;
      this.spawn({ x: x + rnd(-4, 4), y: y + rnd(-4, 4), vx: -Math.cos(ang) * 20 + rnd(-18, 18), vy: -Math.sin(ang) * 20 + rnd(-18, 18), g: d.g ?? 0, drag: 2, t0: now, life: d.life, size: d.size * s, color: d.color ?? pal[Math.random() < 0.5 ? 0 : 1], shape: d.shape, rot: rnd(0, 6), vr: rnd(-4, 4), add: false });
    }
  }
}

/** 스스로 빛나는 이펙트 → 기본 빛 반지름. */
const LIGHT_OF: Partial<Record<EffectKind, number>> = { flash: 40, flame: 70, strike: 90, muzzle: 36, charge: 40, dome: 40, column: 70, orb: 30, burst: 30 };
const SHED: Record<string, { p: number; shape: Particle['shape']; size: number; life: number; g?: number; color?: string }> = {
  fire: { p: 0.8, shape: 'ember', size: 2.8, life: 360, g: -70 },
  dragon: { p: 0.7, shape: 'ember', size: 2.6, life: 340, g: -10 },
  water: { p: 0.5, shape: 'dot', size: 1.8, life: 340, g: 220 },
  grass: { p: 0.3, shape: 'leaf', size: 3.4, life: 460, g: 50 },
  electric: { p: 0.4, shape: 'spark', size: 1.8, life: 180 },
  ice: { p: 0.45, shape: 'star', size: 2, life: 380, g: 40 },
  psychic: { p: 0.3, shape: 'star', size: 2, life: 340 },
  fairy: { p: 0.6, shape: 'star', size: 2.2, life: 460, g: 30 },
  ghost: { p: 0.5, shape: 'smoke', size: 4.6, life: 380, g: -20, color: '#6e46aa' },
  dark: { p: 0.5, shape: 'smoke', size: 4.6, life: 380, g: -20, color: '#2a1a22' },
  ground: { p: 0.5, shape: 'smoke', size: 4, life: 300, g: -10, color: '#b08a58' },
  rock: { p: 0.25, shape: 'rock', size: 1.8, life: 320, g: 260 },
  poison: { p: 0.45, shape: 'dot', size: 2.2, life: 380, g: 200 },
  bug: { p: 0.4, shape: 'spark', size: 1.8, life: 240 },
  steel: { p: 0.35, shape: 'spark', size: 1.8, life: 200 },
  flying: { p: 0.2, shape: 'feather', size: 3, life: 480, g: 30 },
};

const ZERO: V = Object.freeze({ x: 0, y: 0 });
const NO_BOB = Object.freeze({ dy: 0, sy: 1 });

/** id → 0~2π 고정 위상(같은 줄의 적이 한 몸처럼 출렁이지 않게). */
const phaseCache = new Map<string, number>();
function idPhase(id: string): number {
  let v = phaseCache.get(id);
  if (v === undefined) {
    let h = 0;
    for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) | 0;
    v = (Math.abs(h) % 628) / 100;
    if (phaseCache.size > 2000) phaseCache.clear();
    phaseCache.set(id, v);
  }
  return v;
}

/** 피격 넉백 오프셋 — 이어받은 오프셋은 처음 18% 동안 풀리고, 새 넉백이 그만큼 차오른다. */
function hitOffset(m: Motion, p: number): V {
  const decay = (1 - p) * (1 - p);
  const rise = p < 0.18 ? easeOut(p / 0.18) : 1;
  const k = rise * decay;
  const wob = Math.sin(p * Math.PI * 5) * 0.35 * decay;
  const carry = 1 - rise;
  return {
    x: m.ox * carry + (m.ux * (k + wob) - m.uy * wob * 0.4) * m.mag,
    y: m.oy * carry + (m.uy * (k + wob) + m.ux * wob * 0.4) * m.mag,
  };
}

/** 싱글 TD 전용 인스턴스(GameManager가 발행, GameCanvas가 그림). 아레나는 화면마다 new CombatFx(). */
export const combatFx = new CombatFx();
