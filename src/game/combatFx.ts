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
// draw()는 캔버스 변환이 단위행렬이라고 가정한다(두 화면 모두 그렇다).
// ─────────────────────────────────────────────────────────────────────────────

export interface V { x: number; y: number }
export type MoveClass = 'physical' | 'special';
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
interface Particle {
  x: number; y: number; vx: number; vy: number; g: number; drag: number;
  t0: number; life: number; size: number; color: string;
  shape: 'dot' | 'spark' | 'leaf' | 'shard' | 'smoke' | 'bubble' | 'star' | 'rock' | 'ember' | 'feather';
  rot: number; vr: number; add: boolean;
}
interface Effect {
  kind: 'ring' | 'flash' | 'slash' | 'claw' | 'bolt' | 'burst' | 'charge' | 'muzzle' | 'wind' | 'cross';
  x: number; y: number; t0: number; dur: number; color: string; color2?: string;
  r0: number; r1: number; ang: number; seed: number; width?: number;
}
interface Trail { pts: V[]; seen: number; ox: number; oy: number; lx: number; ly: number; acc: number }
interface Shot {
  from: V; to: V; t0: number; dur: number; type: string; cls: MoveClass; arc: number;
  scale: number; dim: boolean; drops: boolean;
  tr: Trail; onArrive?: () => void; done?: boolean;
}
interface Corpse { sp: SpriteEntry; x: number; y: number; ux: number; uy: number; size: number; flip: boolean; t0: number; dur: number }
interface Num { text: string; x: number; y: number; t0: number; dur: number; color: string; size: number }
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

// ── 스프라이트 캐시 — 기절 연출(시체)과 피격 흰 실루엣이 같이 쓴다 ─────────────────
export interface SpriteEntry { img: HTMLImageElement; ready: boolean; sil: HTMLCanvasElement | null; waiters: (() => void)[] }
const sprites = new Map<string, SpriteEntry>();
/** 탭이 가려져 있나 — 그 동안은 그리기 루프(rAF)가 돌지 않는다. */
const hiddenTab = () => isBrowser && typeof document !== 'undefined' && document.hidden;
/** 스프라이트를 한 번만 받아 둔다. 이미 받았으면 onReady 없이 바로 ready=true. */
export function loadSprite(src: string, onReady?: () => void): SpriteEntry | null {
  if (!isBrowser || !src) return null;
  let e = sprites.get(src);
  if (!e) {
    const img = new window.Image();
    img.crossOrigin = 'Anonymous';
    const entry: SpriteEntry = { img, ready: false, sil: null, waiters: [] };
    e = entry;
    img.onload = () => { entry.ready = true; const w = entry.waiters; entry.waiters = []; w.forEach(f => f()); };
    // 실패하면 캐시에서 뺀다 — 다음 loadSprite 가 다시 받는다(잠깐 끊긴 뒤 그 포켓몬이 계속 안 보이던 것)
    img.onerror = () => { entry.waiters = []; if (sprites.get(src) === entry) sprites.delete(src); };
    img.src = src;
    sprites.set(src, entry);
  }
  if (onReady && !e.ready) e.waiters.push(onReady);
  return e;
}
/** 스프라이트의 흰 실루엣(피격 섬광용). 처음 한 번만 만든다. */
export function spriteSilhouette(e: SpriteEntry | null): HTMLCanvasElement | null {
  if (!e || !e.ready) return null;
  if (!e.sil) {
    const w = e.img.naturalWidth || 64, h = e.img.naturalHeight || 64;
    const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
    const g = cv.getContext('2d');
    if (!g) return null;
    g.drawImage(e.img, 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    e.sil = cv;
  }
  return e.sil;
}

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
    const s = (opts.scale ?? 1) * (opts.crit ? 1.35 : 1) * ((opts.eff ?? 1) >= 2 ? 1.3 : (opts.eff ?? 1) < 1 ? 0.75 : 1);
    const [c, l, k] = fxPalette(type);
    const ang = opts.from ? Math.atan2(at.y - opts.from.y, at.x - opts.from.x) : rnd(0, Math.PI * 2);
    const pk = this.pk;
    const P = (n: number) => Math.max(1, Math.round(n * s * pk));
    this.noRing = !!opts.plain;

    switch (type) {
      case 'fire':
        this.radial(at, P(14), 60, 170, 'ember', [l, c, '#ffb020'], 3.2 * s, 420, { g: -60, add: true });
        this.radial(at, P(4), 15, 40, 'smoke', ['rgba(80,70,70,0.55)'], 9 * s, 650, { g: -40 });
        this.ring(at, c, 6, 30 * s, 220); break;
      case 'water':
        this.radial(at, P(14), 70, 170, 'dot', [l, c, '#ffffff'], 2.6 * s, 520, { g: 420, upBias: 90 });
        this.ring(at, l, 4, 30 * s, 300, 3); this.ring(at, c, 4, 20 * s, 240); break;
      case 'grass':
        this.radial(at, P(9), 50, 130, 'leaf', [c, l, k], 5 * s, 620, { g: 30, drag: 2.5, spin: 9 }); break;
      case 'electric':
        if (!this.noRing) for (let i = 0; i < P(6); i++) this.addEffect({ kind: 'bolt', x: at.x, y: at.y, t0: t + rnd(0, 60), dur: 150, color: l, color2: c, r0: 4, r1: rnd(20, 34) * s, ang: rnd(0, Math.PI * 2), seed: Math.random() * 1000 });
        this.radial(at, P(8), 90, 200, 'spark', [l, c], 2 * s, 220, { add: true, drag: 4 });
        this.ring(at, l, 4, 26 * s, 160); break;
      case 'ice':
        this.radial(at, P(11), 60, 160, 'shard', [l, c, '#ffffff'], 5 * s, 480, { g: 140, drag: 1.5, spin: 6 });
        this.ring(at, '#e8ffff', 6, 32 * s, 300, 3); break;
      case 'fighting':
        if (!this.noRing) this.addEffect({ kind: 'burst', x: at.x, y: at.y, t0: t, dur: 200, color: l, color2: c, r0: 10, r1: 40 * s, ang, seed: 8 });
        this.ring(at, '#ffffff', 8, 38 * s, 220, 4);
        this.radial(at, P(6), 80, 160, 'spark', [l, '#ffffff'], 2.2 * s, 200, { add: true, drag: 5 }); break;
      case 'poison':
        this.radial(at, P(9), 20, 80, 'bubble', [l, c], 4 * s, 700, { g: -70, drag: 1.2 });
        this.radial(at, P(6), 60, 130, 'dot', [c, k], 3 * s, 400, { g: 300 }); break;
      case 'ground':
        this.radial(at, P(6), 20, 60, 'smoke', ['rgba(170,130,80,0.6)'], 10 * s, 700, { g: -15 });
        this.radial(at, P(9), 70, 170, 'rock', [c, k, l], 3.4 * s, 520, { g: 520, upBias: 110, spin: 8 }); break;
      case 'flying':
        if (!this.noRing) for (let i = 0; i < 3; i++) this.addEffect({ kind: 'wind', x: at.x, y: at.y, t0: t + i * 50, dur: 260, color: '#ffffff', color2: c, r0: 6, r1: (18 + i * 8) * s, ang: ang + (i - 1) * 0.7, seed: i });
        this.radial(at, P(6), 50, 120, 'feather', ['#ffffff', l], 4.5 * s, 640, { g: 40, drag: 2.2, spin: 5 }); break;
      case 'psychic':
        for (let i = 0; i < 3; i++) this.ring(at, i % 2 ? l : c, 4, (22 + i * 10) * s, 320, 3, i * 70);
        this.radial(at, P(6), 40, 100, 'star', [l], 2.6 * s, 380, { add: true, drag: 2 }); break;
      case 'bug':
        this.radial(at, P(10), 60, 150, 'spark', [l, c], 2 * s, 300, { drag: 3 });
        this.ring(at, c, 4, 22 * s, 200); break;
      case 'rock':
        this.radial(at, P(10), 70, 180, 'rock', [c, k, l], 4.4 * s, 560, { g: 560, upBias: 120, spin: 7 });
        this.radial(at, P(4), 15, 45, 'smoke', ['rgba(150,140,120,0.55)'], 10 * s, 600, { g: -10 }); break;
      case 'ghost':
        this.radial(at, P(8), 15, 55, 'smoke', ['rgba(110,70,170,0.6)', 'rgba(50,25,80,0.6)'], 9 * s, 700, { g: -35 });
        this.ring(at, l, 4, 26 * s, 280, 2); break;
      case 'dragon':
        this.radial(at, P(12), 70, 190, 'ember', [l, c, '#9ad0ff'], 3.2 * s, 450, { g: -20, add: true, drag: 1.5 });
        this.ring(at, c, 6, 36 * s, 260, 4); break;
      case 'dark':
        if (!this.noRing) this.addEffect({ kind: 'cross', x: at.x, y: at.y, t0: t, dur: 220, color: '#1a0f14', color2: '#ff3b5c', r0: 0, r1: 26 * s, ang, seed: 0 });
        this.radial(at, P(8), 30, 90, 'smoke', ['rgba(30,18,24,0.7)'], 7 * s, 520, { g: -20 }); break;
      case 'steel':
        this.radial(at, P(12), 120, 260, 'spark', ['#ffffff', l, '#ffe9a0'], 2 * s, 240, { add: true, drag: 5, g: 200 });
        this.ring(at, '#ffffff', 4, 28 * s, 180, 3); break;
      case 'fairy':
        this.radial(at, P(11), 40, 120, 'star', [l, c, '#ffffff'], 3.2 * s, 600, { add: true, drag: 2, g: -20, spin: 4 });
        this.ring(at, l, 4, 26 * s, 260); break;
      default:
        this.radial(at, P(8), 70, 150, 'star', ['#ffffff', l], 2.6 * s, 320, { add: true, drag: 3 });
        this.ring(at, '#ffffff', 6, 26 * s, 200, 3);
    }

    // 물리기: 타격 자국(할퀴기 / 베기) — 격투·땅·바위는 위에서 따로 표현.
    if (!opts.plain && cls === 'physical' && type !== 'fighting' && type !== 'ground' && type !== 'rock') {
      const claw = type === 'normal' || type === 'dark' || type === 'dragon' || type === 'bug' || type === 'ghost';
      this.addEffect({ kind: claw ? 'claw' : 'slash', x: at.x, y: at.y, t0: t, dur: 190, color: '#ffffff', color2: c, r0: 0, r1: 26 * s, ang: ang + Math.PI / 2 + rnd(-0.35, 0.35), seed: 0 });
    }
    if (opts.crit) {
      this.addEffect({ kind: 'burst', x: at.x, y: at.y, t0: t, dur: 240, color: '#fff6b0', color2: '#ffffff', r0: 12, r1: 46 * s, ang: rnd(0, 6), seed: 10 });
    }
    if (opts.aoeRadius && opts.aoeRadius > 20) {
      this.addEffect({ kind: 'ring', x: at.x, y: at.y, t0: t, dur: 380, color: c, r0: 10, r1: opts.aoeRadius, ang: 0, seed: 0, width: 5 });
      const n = Math.max(4, Math.round(Math.min(18, opts.aoeRadius / 6) * pk));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        this.spawn({ x: at.x + Math.cos(a) * opts.aoeRadius * 0.85, y: at.y + Math.sin(a) * opts.aoeRadius * 0.85, vx: Math.cos(a) * 30, vy: Math.sin(a) * 30 - 20, g: 0, drag: 2, t0: t, life: 420, size: 3, color: l, shape: type === 'grass' ? 'leaf' : type === 'water' ? 'bubble' : 'ember', rot: a, vr: 3, add: true });
      }
    }
    this.noRing = false;
    this.busy(t + 700);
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
  faint(at: V) {
    if (!this.enabled) return;
    const pk = this.pk;
    this.radial(at, Math.max(3, Math.round(10 * pk)), 20, 70, 'smoke', ['rgba(240,240,240,0.75)', 'rgba(200,200,210,0.7)'], 11, 620, { g: -25, drag: 1.5 });
    this.radial(at, Math.max(2, Math.round(6 * pk)), 50, 110, 'star', ['#ffffff'], 2.4, 400, { add: true, drag: 2.5 });
    this.busy(this.now() + 700);
  }

  /**
   * 기절한 적의 마지막 모습 — 엔진은 그 프레임에 적을 지우므로 이 캔버스가 대신 그린다.
   * 60ms 하얗게 → 맞은 방향으로 10px 밀리며 0.6배로 줄고 사라짐(240ms), 120ms에 연기.
   */
  corpse(src: string | undefined, at: V, from: V | undefined, opts: { size?: number; flip?: boolean } = {}) {
    if (!this.enabled) return;
    const sp = src ? loadSprite(src) : null;
    const t = this.now();
    if (!sp || !sp.ready) { this.faint(at); return; }
    let ux = 0, uy = -1;
    if (from) { const dx = at.x - from.x, dy = at.y - from.y, d = Math.hypot(dx, dy) || 1; ux = dx / d; uy = dy / d; }
    const dur = this.scaleMs(240);
    this.corpses.push({ sp, x: at.x, y: at.y, ux, uy, size: opts.size ?? 64, flip: !!opts.flip, t0: t, dur });
    const p = { x: at.x, y: at.y };
    this.later(dur * 0.5, () => this.faint({ x: p.x + ux * 6, y: p.y + uy * 6 }));
    this.busy(t + dur + 700);
  }

  /** 떠오르는 숫자 — 톡 튀어나와(0.6→1.25→1, 120ms) 26px 떠오르고 마지막 200ms에 사라진다. 최대 24개. */
  /** 설정 「데미지 숫자 표시」 — 끄면 숫자(MISS 포함)를 띄우지 않는다. 설정 화면과 판 시작 때 맞춘다. */
  showNumbers = true;

  number(at: V, text: string, opts: { color?: string; size?: number } = {}) {
    if (!this.enabled || !this.showNumbers) return;
    const t = this.now();
    const seq = this.numSeq++;
    // 같은 대상에 연달아 꽂히는 숫자가 한 점에 겹치지 않게 번호로 좌우를 벌린다.
    const jx = ((seq * 37) % 21) - 10, jy = ((seq * 53) % 9) - 4;
    this.nums.push({ text, x: at.x + jx, y: at.y + jy, t0: t, dur: 600 / Math.min(this.mScale, 1.6), color: opts.color ?? '#ffffff', size: opts.size ?? 16 });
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
      || this.corpses.length > 0 || this.nums.length > 0 || this.queue.length > 0;
  }

  forget(id: string) {
    this.motions.delete(id); this.faces.delete(id); this.flashAt.delete(id); this.faintHold.delete(id); this.statusAt.delete(id);
  }

  clear() {
    this.motions.clear(); this.faces.clear(); this.flashAt.clear(); this.faintHold.clear(); this.statusAt.clear();
    this.particles.length = 0; this.effects.length = 0; this.shots = []; this.corpses.length = 0; this.nums.length = 0;
    this.queue = []; this.trails.clear(); this.busyUntil = 0; this.shakeT0 = -1e9;
  }

  // ── 그리기 ───────────────────────────────────────────────────────────────
  /**
   * 엔진이 소유한 투사체(싱글 TD) 하나 그리기. key로 꼬리 궤적을 기억한다.
   * 쏜 자리(타워 한가운데)에서 hidePx만큼 벗어난 뒤부터 그린다 — 몸 한가운데서 튀어나오지 않게.
   */
  drawProjectile(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, type: string, cls: MoveClass, big: boolean, now: number) {
    let tr = this.trails.get(key);
    if (!tr) { tr = { pts: [], seen: now, ox: x, oy: y, lx: x, ly: y, acc: 0 }; this.trails.set(key, tr); }
    tr.seen = now;
    const hidePx = cls === 'physical' ? 26 : 16;
    if (Math.hypot(x - tr.ox, y - tr.oy) < hidePx) { tr.lx = x; tr.ly = y; return; }
    const drops = this.advance(tr, x, y);
    this.paintShot(ctx, tr.pts, x, y, type, cls, big ? 1.35 : 1, false, now, drops);
  }

  /** 매 프레임: 큐 처리 + 효과/입자/자체 투사체/시체/숫자 갱신·그리기. */
  draw(ctx: CanvasRenderingContext2D, now = this.now(), dtMs = 16) {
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
        this.paintShot(ctx, s.tr.pts, x, y, s.type, s.cls, s.scale, s.dim, now, s.drops ? drops : 0);
      }
      if (anyDone) this.shots = this.shots.filter(s => !s.done);
    }
    // 오래 안 그려진 꼬리·상태 기억 정리
    if (this.trails.size > 64) for (const [k, v] of this.trails) if (now - v.seen > 500) this.trails.delete(k);
    if (this.statusAt.size > 64) for (const [k, v] of this.statusAt) if (now - v.seen > 2000) this.statusAt.delete(k);

    // 효과(제자리 압축 — 프레임마다 새 배열을 만들지 않는다)
    const effs = this.effects;
    let w = 0;
    for (let i = 0; i < effs.length; i++) {
      const f = effs[i];
      const p = (now - f.t0) / f.dur;
      if (p >= 1) continue;
      effs[w++] = f;
      if (p >= 0) this.paintEffect(ctx, f, p);
    }
    effs.length = w;

    // 시체
    if (this.corpses.length) {
      w = 0;
      for (let i = 0; i < this.corpses.length; i++) {
        const c = this.corpses[i];
        const p = (now - c.t0) / c.dur;
        if (p >= 1) continue;
        this.corpses[w++] = c;
        this.paintCorpse(ctx, c, p);
      }
      this.corpses.length = w;
    }

    // 입자 — 갱신 + 일반 합성 그리기, 이어서 가산 합성만 한 번에(입자마다 합성 모드를 바꾸지 않는다).
    const ps = this.particles;
    const skip = ps.length > MAX_PARTICLES ? ps.length - MAX_PARTICLES : 0; // 한도 초과분은 가장 오래된 것부터 버린다
    let adds = 0;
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
      if (q.add) adds++; else paintParticle(ctx, q, age / q.life);
    }
    ps.length = w;
    if (adds) {
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < ps.length; i++) {
        const q = ps[i];
        if (!q.add) continue;
        const age = now - q.t0;
        if (age >= 0) paintParticle(ctx, q, age / q.life);
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    ctx.globalAlpha = 1;

    // 숫자(맨 위)
    if (this.nums.length) {
      w = 0;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      for (let i = 0; i < this.nums.length; i++) {
        const n = this.nums[i];
        const p = (now - n.t0) / n.dur;
        if (p >= 1) continue;
        this.nums[w++] = n;
        const el = now - n.t0;
        const pop = el < 70 ? 0.6 + 0.65 * (el / 70) : el < 120 ? 1.25 - 0.25 * ((el - 70) / 50) : 1;
        const fadeFrom = 1 - 200 / n.dur;
        ctx.globalAlpha = p > fadeFrom ? clamp01(1 - (p - fadeFrom) / (1 - fadeFrom)) : 1;
        const y = n.y - 26 * easeOut(p);
        ctx.font = `bold ${Math.round(n.size * (this.reduced ? 1 : pop))}px ${NUM_FONT}`;
        ctx.lineWidth = 3; ctx.strokeStyle = '#14101a';
        ctx.strokeText(n.text, n.x, y);
        ctx.fillStyle = n.color;
        ctx.fillText(n.text, n.x, y);
      }
      this.nums.length = w;
      ctx.globalAlpha = 1;
    }
  }

  /**
   * 상태이상 표시 — 대상 위에 겹쳐 그린다(draw() 다음에 부른다). 화상·독은 250ms마다 입자 하나,
   * 마비는 400ms마다 작은 번개, 얼음은 얼음 결정, 잠듦은 z, 혼란은 도는 별.
   */
  status(ctx: CanvasRenderingContext2D, key: string, x: number, y: number, kind: string, now: number, size = 64) {
    let st = this.statusAt.get(key);
    if (!st) { st = { last: 0, seen: now }; this.statusAt.set(key, st); }
    st.seen = now;
    const slow = this.reduced ? 2 : 1;
    switch (kind) {
      case 'burn':
        if (now - st.last >= 250 * slow) {
          st.last = now;
          this.spawn({ x: x + rnd(-10, 10), y: y + rnd(-6, 10), vx: rnd(-8, 8), vy: rnd(-50, -30), g: -30, drag: 1, t0: now, life: 420, size: rnd(2.2, 3.2), color: Math.random() < 0.5 ? '#ffb020' : '#ff7a1a', shape: 'ember', rot: 0, vr: 0, add: true });
        }
        break;
      case 'poison':
        if (now - st.last >= 250 * slow) {
          st.last = now;
          this.spawn({ x: x + rnd(-10, 10), y: y + rnd(-4, 10), vx: rnd(-6, 6), vy: rnd(-34, -20), g: -10, drag: 1, t0: now, life: 600, size: rnd(2.4, 3.6), color: Math.random() < 0.5 ? '#a64ad6' : '#e0a8ff', shape: 'bubble', rot: 0, vr: 0, add: false });
        }
        break;
      case 'paralysis':
        if (now - st.last >= 400 * slow) {
          st.last = now;
          this.addEffect({ kind: 'bolt', x: x + rnd(-8, 8), y: y + rnd(-10, 6), t0: now, dur: 130, color: '#fffbd0', color2: '#ffd21a', r0: 2, r1: rnd(10, 16), ang: rnd(0, Math.PI * 2), seed: Math.random() * 1000 });
        }
        break;
      case 'freeze': {
        const r = size * 0.4;
        ctx.save();
        ctx.translate(x, y);
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
          const px = Math.cos(a) * r * 0.86, py = Math.sin(a) * r * 1.05;
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = 'rgba(150,225,255,0.34)'; ctx.fill();
        ctx.strokeStyle = 'rgba(240,255,255,0.85)'; ctx.lineWidth = 1.5; ctx.stroke();
        ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(-r * 0.4, -r * 0.55); ctx.lineTo(-r * 0.1, -r * 0.2); ctx.moveTo(-r * 0.5, -r * 0.2); ctx.lineTo(-r * 0.35, 0); ctx.stroke();
        ctx.restore();
        break;
      }
      case 'sleep': {
        ctx.save();
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (let i = 0; i < 2; i++) {
          const ph = this.reduced ? 0.3 + i * 0.3 : ((now / 1300) + i * 0.5) % 1;
          ctx.globalAlpha = 1 - ph;
          ctx.font = `bold ${Math.round(9 + ph * 6)}px ${NUM_FONT}`;
          const zx = x + size * 0.22 + ph * 8, zy = y - size * 0.3 - ph * 16;
          ctx.lineWidth = 2.5; ctx.strokeStyle = '#14101a'; ctx.strokeText('z', zx, zy);
          ctx.fillStyle = '#dfe8ff'; ctx.fillText('z', zx, zy);
        }
        ctx.restore();
        break;
      }
      case 'confusion': {
        ctx.save();
        ctx.fillStyle = '#ffe066';
        for (let i = 0; i < 3; i++) {
          const a = (this.reduced ? 0 : now / 260) + i * 2.094;
          ctx.save();
          ctx.translate(x + Math.cos(a) * 12, y - size * 0.36 + Math.sin(a) * 4);
          star(ctx, 3.6, 1.4, 4); ctx.fill();
          ctx.restore();
        }
        ctx.restore();
        break;
      }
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
    o: { g?: number; drag?: number; add?: boolean; upBias?: number; spin?: number } = {}) {
    const t = this.now();
    for (let i = 0; i < n; i++) {
      const a = rnd(0, Math.PI * 2), v = rnd(v0, v1);
      this.spawn({
        x: at.x + rnd(-4, 4), y: at.y + rnd(-4, 4),
        vx: Math.cos(a) * v, vy: Math.sin(a) * v - (o.upBias ?? 0) * rnd(0.5, 1),
        g: o.g ?? 0, drag: o.drag ?? 1, t0: t, life: life * rnd(0.7, 1.15), size: size * rnd(0.7, 1.25),
        color: colors[i % colors.length], shape, rot: rnd(0, Math.PI * 2), vr: rnd(-1, 1) * (o.spin ?? 0), add: !!o.add,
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

  /** 투사체 몸체 + 꼬리(타입별). drops = 이번 프레임의 꼬리 입자 기회 수. */
  private paintShot(ctx: CanvasRenderingContext2D, trail: V[], x: number, y: number, type: string, cls: MoveClass, s: number, dim: boolean, now: number, drops: number) {
    const [c, l, k] = fxPalette(type);
    const prev = trail.length > 1 ? trail[trail.length - 2] : { x: x - 1, y };
    const ang = Math.atan2(y - prev.y, x - prev.x);
    const energy = !dim && type !== 'rock' && type !== 'ground' && type !== 'poison' && type !== 'dark';

    // 꼬리 — 가늘어지는 선(에너지 계열은 가산 합성)
    if (trail.length > 1 && type !== 'electric') {
      ctx.save();
      if (energy) ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const am = dim ? 0.55 : 1;
      for (let i = 1; i < trail.length; i++) {
        const t = i / trail.length;
        ctx.strokeStyle = i > trail.length - 3 ? l : c;
        ctx.globalAlpha = (0.15 + 0.5 * t) * am;
        ctx.lineWidth = (cls === 'physical' ? 3 : 5) * s * t;
        ctx.beginPath(); ctx.moveTo(trail[i - 1].x, trail[i - 1].y); ctx.lineTo(trail[i].x, trail[i].y); ctx.stroke();
      }
      ctx.restore();
    }

    // 지나간 자리에 흩뿌리는 입자 — 10px 이동마다 한 번의 기회, 확률은 타입별(배속·모션 축소면 더 줄인다)
    const pk = this.pk;
    const drop = (chance: number, shape: Particle['shape'], col: string, col2: string | null, size: number, life: number, g = 0, add = true) => {
      for (let i = 0; i < drops; i++) {
        if (Math.random() >= chance * pk) continue;
        this.spawn({ x: x + rnd(-3, 3), y: y + rnd(-3, 3), vx: -Math.cos(ang) * 20 + rnd(-15, 15), vy: -Math.sin(ang) * 20 + rnd(-15, 15), g, drag: 2, t0: now, life, size, color: col2 && Math.random() < 0.5 ? col2 : col, shape, rot: rnd(0, 6), vr: rnd(-4, 4), add });
      }
    };
    const halo = (color: string, r: number) => { if (!dim) glow(ctx, color, r); };

    ctx.save();
    ctx.translate(x, y);
    switch (type) {
      case 'fire': {
        halo(c, 13 * s);
        ctx.rotate(ang);
        ctx.fillStyle = c; blob(ctx, 7 * s, 0.75, now / 60);
        ctx.fillStyle = l; blob(ctx, 4 * s, 0.7, now / 45);
        drop(0.7, 'ember', c, l, 2.6 * s, 320, -60);
        break;
      }
      case 'water': {
        ctx.rotate(ang);
        halo(c, 10 * s);
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, 8 * s, 5 * s, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = l; ctx.beginPath(); ctx.ellipse(2 * s, -1.5 * s, 3 * s, 1.6 * s, 0, 0, Math.PI * 2); ctx.fill();
        drop(0.4, 'bubble', l, null, 2.2 * s, 380, -20, false);
        break;
      }
      case 'grass': {
        halo(c, 9 * s);
        const r = now / 70;
        for (let i = 0; i < 3; i++) {
          const a = r + (i * Math.PI * 2) / 3;
          ctx.save(); ctx.translate(Math.cos(a) * 5 * s, Math.sin(a) * 5 * s); ctx.rotate(a * 2);
          ctx.fillStyle = i ? c : l; leaf(ctx, 5 * s); ctx.restore();
        }
        break;
      }
      case 'electric': {
        ctx.restore(); ctx.save();
        const back = trail[0] ?? prev;
        if (!dim) ctx.globalCompositeOperation = 'lighter';
        zig(ctx, back.x, back.y, x, y, 5 * s, Math.floor(now / 40), c, 4 * s);
        zig(ctx, back.x, back.y, x, y, 3 * s, Math.floor(now / 40) + 7, l, 1.8 * s);
        ctx.translate(x, y); halo(l, 12 * s);
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(0, 0, 3.5 * s, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'ice': {
        halo(c, 10 * s);
        ctx.rotate(ang);
        ctx.fillStyle = l; ctx.strokeStyle = c; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(10 * s, 0); ctx.lineTo(0, 4 * s); ctx.lineTo(-7 * s, 0); ctx.lineTo(0, -4 * s); ctx.closePath(); ctx.fill(); ctx.stroke();
        drop(0.35, 'star', '#ffffff', null, 1.8 * s, 300);
        break;
      }
      case 'psychic': {
        if (!dim) ctx.globalCompositeOperation = 'lighter';
        const ph = (now / 220) % 1;
        for (let i = 0; i < 2; i++) {
          const r = (4 + ((ph + i * 0.5) % 1) * 9) * s;
          ctx.globalAlpha = 1 - ((ph + i * 0.5) % 1);
          ctx.strokeStyle = i ? l : c; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        }
        ctx.globalAlpha = 1; ctx.fillStyle = l; ctx.beginPath(); ctx.arc(0, 0, 3 * s, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'ghost': case 'dark': {
        ctx.rotate(ang);
        const wob = Math.sin(now / 50) * 2;
        ctx.fillStyle = k; ctx.globalAlpha = 0.85;
        ctx.beginPath(); ctx.moveTo(7 * s, 0); ctx.quadraticCurveTo(0, -8 * s, -12 * s, wob); ctx.quadraticCurveTo(0, 8 * s, 7 * s, 0); ctx.fill();
        ctx.globalAlpha = 1; ctx.fillStyle = c; ctx.beginPath(); ctx.arc(1, 0, 5.5 * s, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = type === 'dark' ? '#ff3b5c' : l; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(1, 0, 5.5 * s, 0, Math.PI * 2); ctx.stroke();
        drop(0.4, 'smoke', type === 'ghost' ? 'rgba(110,70,170,0.5)' : 'rgba(30,18,24,0.55)', null, 5 * s, 380, -10, false);
        break;
      }
      case 'rock': case 'ground': {
        ctx.rotate(now / 90);
        ctx.fillStyle = c; ctx.strokeStyle = k; ctx.lineWidth = 1.5;
        poly(ctx, (type === 'rock' ? 7 : 5) * s, 6, 0.3); ctx.fill(); ctx.stroke();
        ctx.fillStyle = l; ctx.beginPath(); ctx.arc(-1.5 * s, -1.5 * s, 1.8 * s, 0, Math.PI * 2); ctx.fill();
        if (type === 'ground') drop(0.4, 'smoke', 'rgba(170,130,80,0.45)', null, 4 * s, 300, -10, false);
        break;
      }
      case 'poison': {
        const wob = 1 + Math.sin(now / 60) * 0.15;
        ctx.fillStyle = c; ctx.beginPath(); ctx.ellipse(0, 0, 6.5 * s * wob, 6.5 * s / wob, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = l; ctx.beginPath(); ctx.arc(-2 * s, -2 * s, 2 * s, 0, Math.PI * 2); ctx.fill();
        drop(0.35, 'dot', c, null, 2.2 * s, 360, 160, false);
        break;
      }
      case 'flying': {
        ctx.rotate(ang);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3 * s; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(-4 * s, 0, 9 * s, -1.1, 1.1); ctx.stroke();
        ctx.strokeStyle = c; ctx.lineWidth = 1.5 * s; ctx.beginPath(); ctx.arc(-8 * s, 0, 9 * s, -0.9, 0.9); ctx.stroke();
        break;
      }
      case 'steel': {
        halo('#ffffff', 9 * s);
        ctx.rotate(now / 40);
        ctx.fillStyle = c; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1;
        star(ctx, 8 * s, 3 * s, 4); ctx.fill(); ctx.stroke();
        break;
      }
      case 'fairy': {
        halo(c, 12 * s);
        ctx.rotate(now / 120);
        ctx.fillStyle = l; star(ctx, 7 * s, 3 * s, 5); ctx.fill();
        drop(0.55, 'star', l, '#ffffff', 2 * s, 420);
        break;
      }
      case 'dragon': {
        halo(c, 14 * s);
        ctx.rotate(ang);
        ctx.fillStyle = c; blob(ctx, 7.5 * s, 0.7, now / 50);
        ctx.fillStyle = l; blob(ctx, 3.5 * s, 0.7, now / 40);
        drop(0.6, 'ember', c, l, 2.4 * s, 300, -10);
        break;
      }
      case 'fighting': default: {
        // 물리 타격(주먹·몸통 박치기 등)은 속도선이 있는 혜성
        ctx.rotate(ang);
        if (cls === 'physical') {
          ctx.strokeStyle = l; ctx.lineWidth = 1.5; ctx.globalAlpha = dim ? 0.5 : 0.8;
          for (let i = -1; i <= 1; i++) { ctx.beginPath(); ctx.moveTo(-6 * s, i * 4 * s); ctx.lineTo(-18 * s, i * 4 * s); ctx.stroke(); }
          ctx.globalAlpha = 1;
        }
        halo(c, 10 * s);
        ctx.fillStyle = c; ctx.beginPath(); ctx.arc(0, 0, 6 * s, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = l; ctx.beginPath(); ctx.arc(1.5 * s, -1.5 * s, 3 * s, 0, Math.PI * 2); ctx.fill();
        if (type === 'bug') drop(0.4, 'spark', l, null, 1.6 * s, 220);
      }
    }
    ctx.restore();
  }

  private paintCorpse(ctx: CanvasRenderingContext2D, c: Corpse, p: number) {
    const whiteEnd = 0.25; // 60 / 240
    const u = p < whiteEnd ? 0 : (p - whiteEnd) / (1 - whiteEnd);
    const e = easeOut(u);
    const s = 1 - 0.4 * e;
    const half = c.size / 2;
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 1 - u * u;
    ctx.translate(c.x + c.ux * 10 * e, c.y + c.uy * 10 * e + half);
    ctx.scale((c.flip ? -1 : 1) * s, s);
    ctx.drawImage(c.sp.img, -half, -c.size, c.size, c.size);
    if (!this.reduced) {
      const white = p < whiteEnd ? 1 : Math.max(0, 1 - u * 3);
      if (white > 0) {
        const sil = spriteSilhouette(c.sp);
        if (sil) { ctx.globalAlpha = (1 - u * u) * white; ctx.drawImage(sil, -half, -c.size, c.size, c.size); }
      }
    }
    ctx.restore();
  }

  private paintEffect(ctx: CanvasRenderingContext2D, f: Effect, p: number) {
    ctx.save();
    ctx.translate(f.x, f.y);
    switch (f.kind) {
      case 'ring': {
        const r = f.r0 + (f.r1 - f.r0) * easeOut(p);
        ctx.globalAlpha = (1 - p) * 0.9; ctx.strokeStyle = f.color; ctx.lineWidth = (f.width ?? 2.5) * (1 - p * 0.6);
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        break;
      }
      case 'flash': {
        const r = f.r0 + (f.r1 - f.r0) * easeOut(p);
        ctx.globalAlpha = 1 - p;
        glow(ctx, '#ffffff', r, 0.85);
        break;
      }
      case 'charge': {
        ctx.globalCompositeOperation = 'lighter';
        const r = f.r0 + (f.r1 - f.r0) * easeOut(p);
        ctx.globalAlpha = 0.4 + 0.6 * p; ctx.strokeStyle = f.color; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        glow(ctx, f.color2 ?? f.color, 6 + 8 * p);
        break;
      }
      case 'muzzle': {
        // 총구 섬광 — 이미 떠난 투사체 뒤에서 퍼지며 사라진다
        ctx.globalCompositeOperation = 'lighter';
        const r = f.r0 + (f.r1 - f.r0) * easeOut(p);
        ctx.globalAlpha = 1 - p;
        glow(ctx, f.color2 ?? f.color, r * 1.3);
        ctx.strokeStyle = f.color; ctx.lineWidth = 2.5 * (1 - p) + 0.5;
        ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
        break;
      }
      case 'slash': case 'claw': {
        ctx.rotate(f.ang);
        const lines = f.kind === 'claw' ? CLAW_LINES : SLASH_LINES;
        const grow = clamp01(p / 0.4), fade = 1 - clamp01((p - 0.4) / 0.6);
        ctx.globalAlpha = fade; ctx.lineCap = 'round';
        for (const off of lines) {
          ctx.strokeStyle = f.color2 ?? f.color; ctx.lineWidth = 5;
          ctx.beginPath(); ctx.moveTo(-f.r1, off - f.r1 * 0.25); ctx.quadraticCurveTo(0, off + f.r1 * 0.15, -f.r1 + 2 * f.r1 * grow, off - f.r1 * 0.25 + 0.5 * f.r1 * 0.25 * grow); ctx.stroke();
          ctx.strokeStyle = f.color; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(-f.r1, off - f.r1 * 0.25); ctx.quadraticCurveTo(0, off + f.r1 * 0.15, -f.r1 + 2 * f.r1 * grow, off - f.r1 * 0.25 + 0.5 * f.r1 * 0.25 * grow); ctx.stroke();
        }
        break;
      }
      case 'cross': {
        const grow = clamp01(p / 0.35), fade = 1 - clamp01((p - 0.35) / 0.65);
        ctx.rotate(f.ang); ctx.globalAlpha = fade; ctx.lineCap = 'round';
        for (const a of CROSS_ANGLES) {
          ctx.save(); ctx.rotate(a);
          ctx.strokeStyle = f.color2 ?? f.color; ctx.lineWidth = 6; ctx.beginPath(); ctx.moveTo(-f.r1, 0); ctx.lineTo(-f.r1 + 2 * f.r1 * grow, 0); ctx.stroke();
          ctx.strokeStyle = f.color; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(-f.r1, 0); ctx.lineTo(-f.r1 + 2 * f.r1 * grow, 0); ctx.stroke();
          ctx.restore();
        }
        break;
      }
      case 'burst': {
        // 방사형 충격선(만화식 '퍽')
        ctx.globalAlpha = 1 - p; ctx.strokeStyle = f.color; ctx.lineWidth = 3 * (1 - p) + 1; ctx.lineCap = 'round';
        const n = f.seed || 8;
        ctx.beginPath();
        for (let i = 0; i < n; i++) {
          const a = f.ang + (i / n) * Math.PI * 2;
          const r0 = f.r0 + (f.r1 - f.r0) * 0.35 * easeOut(p), r1 = f.r0 + (f.r1 - f.r0) * easeOut(p) * (i % 2 ? 0.75 : 1);
          ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0); ctx.lineTo(Math.cos(a) * r1, Math.sin(a) * r1);
        }
        ctx.stroke();
        break;
      }
      case 'bolt': {
        ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = 1 - p;
        const ex = Math.cos(f.ang) * f.r1, ey = Math.sin(f.ang) * f.r1;
        zig(ctx, 0, 0, ex, ey, 4, Math.floor(f.seed), f.color2 ?? f.color, 3);
        zig(ctx, 0, 0, ex, ey, 4, Math.floor(f.seed), f.color, 1.2);
        break;
      }
      case 'wind': {
        ctx.rotate(f.ang); ctx.globalAlpha = 1 - p;
        const r = f.r0 + (f.r1 - f.r0) * easeOut(p);
        ctx.strokeStyle = f.color; ctx.lineWidth = 3; ctx.lineCap = 'round';
        ctx.beginPath(); ctx.arc(0, 0, r, -0.9 + p * 2, 0.6 + p * 2); ctx.stroke();
        ctx.strokeStyle = f.color2 ?? f.color; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(0, 0, r * 0.7, -0.6 + p * 2.4, 0.8 + p * 2.4); ctx.stroke();
        break;
      }
    }
    ctx.restore();
  }
}

const ZERO: V = Object.freeze({ x: 0, y: 0 });
const NO_BOB = Object.freeze({ dy: 0, sy: 1 });
const CLAW_LINES = [-6, 0, 6];
const SLASH_LINES = [0];
const CROSS_ANGLES = [Math.PI / 4, -Math.PI / 4];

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

/** 입자 하나 — 합성 모드는 호출부가 묶어서 정한다. 회전 없는 모양은 변환 없이 그린다. */
function paintParticle(ctx: CanvasRenderingContext2D, q: Particle, p: number) {
  const a = q.shape === 'smoke' ? (1 - p) * 0.9 : 1 - p * p;
  if (a <= 0.02) return;
  ctx.globalAlpha = a;
  ctx.fillStyle = q.color;
  const sz = q.size;
  switch (q.shape) {
    case 'smoke': ctx.beginPath(); ctx.arc(q.x, q.y, sz * (0.6 + p * 0.9), 0, Math.PI * 2); ctx.fill(); return;
    case 'ember': ctx.beginPath(); ctx.arc(q.x, q.y, sz * (1 - p * 0.6), 0, Math.PI * 2); ctx.fill(); return;
    case 'dot': ctx.beginPath(); ctx.arc(q.x, q.y, sz, 0, Math.PI * 2); ctx.fill(); return;
    case 'bubble':
      ctx.strokeStyle = q.color; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.arc(q.x, q.y, sz * (0.8 + p * 0.4), 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = a * 0.25; ctx.fill(); return;
    case 'spark': {
      const sp = Math.hypot(q.vx, q.vy) || 1;
      const len = Math.min(14, 2 + sp * 0.05);
      ctx.strokeStyle = q.color; ctx.lineWidth = sz; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x - (q.vx / sp) * len, q.y - (q.vy / sp) * len); ctx.stroke();
      return;
    }
  }
  // 회전하는 모양
  const cs = Math.cos(q.rot), sn = Math.sin(q.rot);
  ctx.setTransform(cs, sn, -sn, cs, q.x, q.y);
  switch (q.shape) {
    case 'leaf': leaf(ctx, sz); break;
    case 'feather': ctx.beginPath(); ctx.ellipse(0, 0, sz, sz * 0.35, 0, 0, Math.PI * 2); ctx.fill(); break;
    case 'shard': ctx.beginPath(); ctx.moveTo(sz, 0); ctx.lineTo(0, sz * 0.4); ctx.lineTo(-sz * 0.6, 0); ctx.lineTo(0, -sz * 0.4); ctx.closePath(); ctx.fill(); break;
    case 'rock': poly(ctx, sz, 5, 0.35); ctx.fill(); break;
    case 'star': star(ctx, sz * 1.4, sz * 0.5, 4); ctx.fill(); break;
  }
  ctx.setTransform(1, 0, 0, 1, 0, 0);
}

// ── 도형 헬퍼 ────────────────────────────────────────────────────────────────
/** 빛무리 스프라이트 — 색마다 한 번만 그라디언트를 굽고 이후엔 drawImage(프레임마다 그라디언트를 만들지 않는다). */
const glowSprites = new Map<string, HTMLCanvasElement>();
const GLOW_PX = 64;
function glowSprite(color: string, a0: number): HTMLCanvasElement | null {
  const key = color + '|' + a0;
  let cv = glowSprites.get(key);
  if (!cv) {
    cv = document.createElement('canvas'); cv.width = cv.height = GLOW_PX;
    const g = cv.getContext('2d');
    if (!g) return null;
    const h = GLOW_PX / 2;
    const gr = g.createRadialGradient(h, h, 0, h, h, h);
    gr.addColorStop(0, hexA(color, a0)); gr.addColorStop(1, hexA(color, 0));
    g.fillStyle = gr; g.fillRect(0, 0, GLOW_PX, GLOW_PX);
    glowSprites.set(key, cv);
  }
  return cv;
}
function glow(ctx: CanvasRenderingContext2D, color: string, r: number, a0 = 0.55) {
  const sp = glowSprite(color, a0);
  if (!sp) return;
  const op = ctx.globalCompositeOperation;
  ctx.globalCompositeOperation = 'lighter';
  ctx.drawImage(sp, -r, -r, r * 2, r * 2);
  ctx.globalCompositeOperation = op;
}
function hexA(c: string, a: number) {
  if (c.startsWith('#') && c.length === 7) {
    const n = parseInt(c.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  return c;
}
/** 꼬리가 뒤로 늘어진 불꽃 덩어리(진행 방향 +x). */
function blob(ctx: CanvasRenderingContext2D, r: number, tail: number, ph: number) {
  ctx.beginPath();
  for (let i = 0; i <= 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    const back = Math.max(0, -Math.cos(a));
    const rr = r * (1 + back * tail * (1.4 + 0.4 * Math.sin(ph + i))) ;
    const x = Math.cos(a) * rr, y = Math.sin(a) * r * (1 - back * 0.35);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  }
  ctx.closePath(); ctx.fill();
}
function leaf(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath(); ctx.moveTo(-s, 0); ctx.quadraticCurveTo(0, -s * 0.7, s, 0); ctx.quadraticCurveTo(0, s * 0.7, -s, 0); ctx.fill();
}
function star(ctx: CanvasRenderingContext2D, ro: number, ri: number, n: number) {
  ctx.beginPath();
  for (let i = 0; i < n * 2; i++) {
    const r = i % 2 ? ri : ro, a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
    i ? ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r) : ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath();
}
/** 울퉁불퉁 다각형(바위). 모양은 고정 — 회전으로만 움직인다. */
function poly(ctx: CanvasRenderingContext2D, r: number, n: number, jag: number) {
  ctx.beginPath();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, rr = r * (1 - jag * ((i * 7919) % 5) / 5);
    i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  ctx.closePath();
}
/** 번개 지그재그(seed가 같으면 모양이 같다 — 프레임마다 깜빡이게 seed를 바꿔 부른다). */
function zig(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, amp: number, seed: number, color: string, w: number) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d, ny = dx / d;
  const n = Math.max(3, Math.round(d / 9));
  let s = seed * 9301 + 49297;
  const r = () => { s = (s * 9301 + 49297) % 233280; return s / 233280 - 0.5; };
  ctx.strokeStyle = color; ctx.lineWidth = w; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(x0, y0);
  for (let i = 1; i < n; i++) { const t = i / n, o = r() * 2 * amp; ctx.lineTo(x0 + dx * t + nx * o, y0 + dy * t + ny * o); }
  ctx.lineTo(x1, y1); ctx.stroke();
}

/** 싱글 TD 전용 인스턴스(GameManager가 발행, GameCanvas가 그림). 아레나는 화면마다 new CombatFx(). */
export const combatFx = new CombatFx();
