// src/game/render/fxPaint.ts
// ─────────────────────────────────────────────────────────────────────────────
// 전투 이펙트의 '그림' — combatFx 가 언제·어디서를 정하고, 여기서는 어떻게 보이는지만 그린다.
// 좌표는 월드 px 로 받아 버퍼 칸(k 배)으로 바꿔 그린다. 전부 정수 칸 채우기(pixel.ts)라 맵·스프라이트와 결이 같다.
//
// 색 규칙: 타입마다 [본색, 밝은색, 어두운색]. 덩어리는 어두운 테두리 → 본색 → 밝은색 → 흰 심 순서로 겹쳐
//          맵이 밝든 어둡든 형태가 읽힌다(예전엔 반투명 원·선뿐이라 밝은 풀밭에서 묻혔다).
// ─────────────────────────────────────────────────────────────────────────────
import { G, R, disc, ellipse, ring, line, taper, poly, rotPoly, zig, hash, glow, mix } from './pixel';

export interface V { x: number; y: number }
export type MoveClass = 'physical' | 'special';

export type Shape = 'dot' | 'spark' | 'leaf' | 'shard' | 'smoke' | 'bubble' | 'star' | 'rock' | 'ember' | 'feather' | 'coin' | 'petal';
export interface Particle {
  x: number; y: number; vx: number; vy: number; g: number; drag: number;
  t0: number; life: number; size: number; color: string; shape: Shape;
  rot: number; vr: number; add: boolean;
  /** 바닥 높이(월드 y) — 이 아래로 내려가면 한 번 튄다(바위·동전). */
  floor?: number;
}
export type EffectKind = 'ring' | 'flash' | 'slash' | 'claw' | 'bolt' | 'burst' | 'charge' | 'muzzle' | 'wind' | 'cross'
  | 'flame' | 'splash' | 'spikes' | 'strike' | 'swirl' | 'orb' | 'dome' | 'column' | 'chevrons';
export interface Effect {
  kind: EffectKind;
  x: number; y: number; t0: number; dur: number; color: string; color2?: string; color3?: string;
  r0: number; r1: number; ang: number; seed: number; width?: number;
  /** dome: 세로 눌림(기본 0.82). 작을수록 바닥에 눕는다. */ flat?: number;
 
}
export interface Decal { kind: 'scorch' | 'crack' | 'puddle' | 'frost' | 'goo' | 'dust'; x: number; y: number; t0: number; dur: number; r: number; seed: number }

export type Pal = readonly [string, string, string];
const WHITE = '#ffffff', INK = '#14101a';
const easeOut = (t: number) => 1 - (1 - t) * (1 - t);
const c01 = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
const TAU = Math.PI * 2;

const LEAF = [-1, 0.1, -0.35, -0.5, 0.45, -0.42, 1.05, 0, 0.4, 0.42, -0.4, 0.45] as const;
const SHARD = [1.25, 0, 0.15, 0.45, -0.85, 0, 0.15, -0.45] as const;
const ROCK = [-0.9, -0.35, -0.2, -1, 0.75, -0.65, 1, 0.25, 0.35, 0.95, -0.65, 0.75] as const;
const CRESCENT = [-0.2, -1.2, 0.75, -0.75, 1.1, 0, 0.75, 0.75, -0.2, 1.2, 0.35, 0.5, 0.45, 0, 0.35, -0.5] as const;
const star4 = (() => { const o: number[] = []; for (let i = 0; i < 8; i++) { const r = i % 2 ? 0.34 : 1, a = (i / 8) * TAU; o.push(Math.cos(a) * r, Math.sin(a) * r); } return o; })();
const star5 = (() => { const o: number[] = []; for (let i = 0; i < 10; i++) { const r = i % 2 ? 0.48 : 1, a = (i / 10) * TAU - Math.PI / 2; o.push(Math.cos(a) * r, Math.sin(a) * r); } return o; })();

/** 네 갈래 반짝임 — 십자 + 심. */
function twinkle(g: G, x: number, y: number, r: number, color: string) {
  x = R(x); y = R(y); const n = Math.max(1, R(r));
  g.fillStyle = color;
  g.fillRect(x - n, y, n * 2 + 1, 1); g.fillRect(x, y - n, 1, n * 2 + 1);
  if (n > 2) g.fillRect(x - 1, y - 1, 3, 3);
  g.fillStyle = WHITE; g.fillRect(x, y, 1, 1);
}

// ── 투사체 ────────────────────────────────────────────────────────────────────
/** 꼬리 궤적을 따라 굵기가 줄어드는 덩어리를 한 겹 깐다. */
function streak(g: G, k: number, pts: V[], hx: number, hy: number, r: number, from: number, wob: number, ph: number) {
  const n = pts.length;
  if (n < 2) { disc(g, hx, hy, r); return; }
  const start = Math.floor((n - 1) * from);
  for (let i = start; i < n - 1; i++) {
    const a = pts[i], b = pts[i + 1];
    const dx = (b.x - a.x) * k, dy = (b.y - a.y) * k, d = Math.hypot(dx, dy) || 1;
    const steps = Math.max(1, Math.ceil(d / Math.max(1, r * 0.55)));
    for (let s = 0; s < steps; s++) {
      const t = (i - start + s / steps) / (n - 1 - start || 1);
      const o = wob ? (hash(i * 3.1 + s * 1.7 + Math.floor(ph)) - 0.5) * 2 * wob * (1 - t) : 0;
      disc(g, a.x * k + dx * (s / steps) - (dy / d) * o, a.y * k + dy * (s / steps) + (dx / d) * o, r * (0.15 + 0.85 * t * t));
    }
  }
  disc(g, hx, hy, r);
}

export function paintShot(g: G, k: number, pts: V[], wx: number, wy: number, type: string, [c, l, d]: Pal, cls: MoveClass, s: number, dim: boolean, now: number) {
  const x = wx * k, y = wy * k, u = s * k;
  const prev = pts.length > 1 ? pts[Math.max(0, pts.length - 3)] : { x: wx - 1, y: wy };
  const ang = Math.atan2(wy - prev.y, wx - prev.x), ca = Math.cos(ang), sa = Math.sin(ang);
  const halo = (col: string, r: number, a = 0.9) => { if (!dim) glow(g, col, x, y, r * u, a); };
  /** 테두리 → 본색 → 밝은색 → 흰 심 */
  const body = (r: number, wob: number, ph: number, outline = d) => {
    g.globalAlpha = dim ? 0.7 : 1;
    g.fillStyle = outline; streak(g, k, pts, x, y, (r + 1.6) * u, 0, wob * u, ph);
    g.fillStyle = c; streak(g, k, pts, x, y, r * u, 0.12, wob * u, ph);
    g.fillStyle = l; streak(g, k, pts, x + ca * u, y + sa * u, r * 0.62 * u, 0.4, wob * 0.5 * u, ph);
    if (!dim) { g.fillStyle = WHITE; disc(g, x + ca * 1.5 * u, y + sa * 1.5 * u, r * 0.32 * u); }
    g.globalAlpha = 1;
  };
  const flick = Math.floor(now / 45);
  switch (type) {
    case 'fire': halo(c, 22); body(6.5, 4, flick); break;
    case 'dragon': {
      halo(c, 24); body(6.5, 2, flick);
      for (let i = 0; i < 2; i++) { const a = now / 70 + i * Math.PI; g.fillStyle = i ? '#9ad0ff' : l; disc(g, x + Math.cos(a) * 9 * u, y + Math.sin(a) * 9 * u, 1.8 * u); }
      break;
    }
    case 'water': {
      halo(c, 17, 0.6); body(6, 1, flick);
      g.fillStyle = WHITE; disc(g, x - sa * 2.5 * u + ca * u, y + ca * -2.5 * u + sa * u, 1.3 * u);
      break;
    }
    case 'poison': {
      const w = Math.sin(now / 55) * 1.2;
      body(6 + w, 2, flick);
      g.fillStyle = l; disc(g, x - 2 * u, y - 2 * u, 1.8 * u);
      break;
    }
    case 'grass': {
      halo(l, 14, 0.5);
      g.globalAlpha = dim ? 0.5 : 0.75; g.fillStyle = l; streak(g, k, pts, x, y, 1.6 * u, 0, 2 * u, 3); g.globalAlpha = 1;
      const r = now / 70;
      for (let i = 0; i < 3; i++) {
        const a = r + (i * TAU) / 3, px = x + Math.cos(a) * 6 * u, py = y + Math.sin(a) * 6 * u;
        g.fillStyle = d; rotPoly(g, px, py, a * 2, 7.4 * u, LEAF);
        g.fillStyle = i ? c : l; rotPoly(g, px, py, a * 2, 5.2 * u, LEAF);
      }
      break;
    }
    case 'electric': {
      const b = pts[0] ?? prev, sd = Math.floor(now / 40);
      halo(c, 22);
      g.fillStyle = d; zig(g, b.x * k, b.y * k, x, y, 6 * u, sd, Math.max(3, R(4.5 * u)));
      g.fillStyle = c; zig(g, b.x * k, b.y * k, x, y, 6 * u, sd, Math.max(2, R(3 * u)));
      g.fillStyle = l; zig(g, b.x * k, b.y * k, x, y, 6 * u, sd, 1);
      g.fillStyle = c; rotPoly(g, x, y, sd * 0.8, 9 * u, star4); g.fillStyle = WHITE; disc(g, x, y, 2.6 * u);
      break;
    }
    case 'ice': {
      halo(c, 18, 0.8);
      g.globalAlpha = 0.6; g.fillStyle = l; streak(g, k, pts, x, y, 1.8 * u, 0.2, 0, 0); g.globalAlpha = 1;
      for (const [o, z] of [[-6, 0.6], [6, 0.6], [0, 1]] as const) {
        const px = x - sa * o * u - ca * Math.abs(o) * 1.2 * u, py = y + ca * o * u - sa * Math.abs(o) * 1.2 * u;
        g.fillStyle = d; rotPoly(g, px, py, ang, 11 * z * u, SHARD);
        g.fillStyle = c; rotPoly(g, px, py, ang, 8.6 * z * u, SHARD);
        g.fillStyle = WHITE; line(g, px - ca * 3 * z * u, py - sa * 3 * z * u, px + ca * 6 * z * u, py + sa * 6 * z * u, 1);
      }
      break;
    }
    case 'psychic': case 'fairy': {
      halo(c, 22);
      if (type === 'psychic') {
        for (let i = 0; i < Math.min(3, pts.length); i++) {
          const q = pts[Math.max(0, pts.length - 1 - i * 3)], rr = (8 - i * 1.6 + Math.sin(now / 60 + i) * 1.2) * u;
          g.globalAlpha = 1 - i * 0.28; g.fillStyle = i ? c : l; ring(g, q.x * k, q.y * k, rr, i ? 1 : 2);
        }
        g.globalAlpha = 1; g.fillStyle = c; disc(g, x, y, 4 * u); g.fillStyle = WHITE; disc(g, x, y, 2 * u);
      } else {
        g.globalAlpha = 0.7; g.fillStyle = c; streak(g, k, pts, x, y, 2 * u, 0, 3 * u, flick); g.globalAlpha = 1;
        g.fillStyle = d; rotPoly(g, x, y, now / 130, 10.5 * u, star5);
        g.fillStyle = c; rotPoly(g, x, y, now / 130, 8.4 * u, star5);
        g.fillStyle = l; rotPoly(g, x, y, now / 130, 5 * u, star5);
        for (let i = 1; i < pts.length; i += 3) twinkle(g, pts[i].x * k + (hash(i + flick) - 0.5) * 8 * u, pts[i].y * k + (hash(i * 3 + flick) - 0.5) * 8 * u, 1.6 * u, l);
      }
      break;
    }
    case 'ghost': case 'dark': {
      const rim = type === 'dark' ? '#ff3b5c' : l;
      halo(type === 'dark' ? '#c02040' : c, 20, 0.7);
      g.globalAlpha = dim ? 0.6 : 0.9;
      g.fillStyle = rim; streak(g, k, pts, x, y, 8.2 * u, 0.1, 4 * u, flick);
      g.fillStyle = d; streak(g, k, pts, x, y, 7 * u, 0, 4 * u, flick);
      g.globalAlpha = 1; g.fillStyle = c; disc(g, x, y, 4.6 * u);
      // 두 눈
      g.fillStyle = type === 'dark' ? '#ff5c78' : WHITE;
      for (const o of [-2.4, 2.4]) disc(g, x + ca * 1.5 * u - sa * o * u, y + sa * 1.5 * u + ca * o * u, 1 * u);
      break;
    }
    case 'rock': case 'ground': {
      const big = type === 'rock' ? 8.5 : 6, a = now / 95;
      g.globalAlpha = 0.5; g.fillStyle = c; streak(g, k, pts, x, y, 3 * u, 0.2, 3 * u, flick); g.globalAlpha = 1;
      const lump = (px: number, py: number, r: number, aa: number) => {
        g.fillStyle = INK; rotPoly(g, px, py, aa, (r + 1.7) * u, ROCK);
        g.fillStyle = d; rotPoly(g, px, py, aa, r * u, ROCK);
        g.fillStyle = c; rotPoly(g, px - 0.8 * u, py - 1 * u, aa, r * 0.78 * u, ROCK);
        g.fillStyle = l; rotPoly(g, px - 1.8 * u, py - 2.2 * u, aa, r * 0.4 * u, ROCK);
      };
      lump(x, y, big, a);
      if (type === 'ground') { lump(x - ca * 9 * u - sa * 5 * u, y - sa * 9 * u + ca * 5 * u, 3.6, -a); lump(x - ca * 10 * u + sa * 5 * u, y - sa * 10 * u - ca * 5 * u, 3, a * 1.4); }
      break;
    }
    case 'flying': {
      for (let i = 2; i >= 0; i--) {
        const q = pts[Math.max(0, pts.length - 1 - i * 2)] ?? { x: wx, y: wy };
        g.globalAlpha = (dim ? 0.6 : 1) * (1 - i * 0.32);
        if (!i) { g.fillStyle = d; rotPoly(g, q.x * k - ca * u, q.y * k - sa * u, ang, 11.5 * u, CRESCENT); }
        g.fillStyle = i ? c : WHITE; rotPoly(g, (i ? q.x : wx) * k, (i ? q.y : wy) * k, ang, 9.6 * u, CRESCENT);
      }
      g.globalAlpha = 1;
      break;
    }
    case 'steel': {
      halo(l, 15, 0.8);
      g.globalAlpha = 0.6; g.fillStyle = l; streak(g, k, pts, x, y, 1.6 * u, 0.2, 0, 0); g.globalAlpha = 1;
      const a = now / 45;
      g.fillStyle = INK; rotPoly(g, x, y, a, 12.5 * u, star4);
      g.fillStyle = d; rotPoly(g, x, y, a, 10.5 * u, star4);
      g.fillStyle = l; rotPoly(g, x, y, a, 7 * u, star4);
      g.fillStyle = d; disc(g, x, y, 1.6 * u);
      break;
    }
    case 'bug': {
      halo(c, 14, 0.6);
      for (let i = 0; i < 4; i++) {
        const q = pts[Math.max(0, pts.length - 1 - i * 2)] ?? { x: wx, y: wy }, a = now / 60 + i * 1.7;
        const px = q.x * k + Math.cos(a) * 4 * u, py = q.y * k + Math.sin(a) * 4 * u;
        g.fillStyle = d; disc(g, px, py, 3.6 * u); g.fillStyle = i % 2 ? c : l; disc(g, px, py, 2.3 * u);
      }
      break;
    }
    default: {
      // 격투·노말 물리 = 속도선을 끄는 충격 덩어리
      if (cls === 'physical') {
        g.globalAlpha = dim ? 0.5 : 0.9; g.fillStyle = l;
        for (let i = -1; i <= 1; i++) {
          const o = i * 5.5 * u, len = (i ? 16 : 24) * u;
          taper(g, x - ca * 7 * u - sa * o, y - sa * 7 * u + ca * o, x - ca * (7 * u + len) - sa * o, y - sa * (7 * u + len) + ca * o, 2 * u, 1);
        }
        g.globalAlpha = 1; halo(c, 16, 0.7);
        g.fillStyle = d; disc(g, x, y, 7.4 * u); g.fillStyle = c; disc(g, x, y, 5.8 * u);
        g.fillStyle = l; disc(g, x + ca * u, y + sa * u - u, 3.8 * u); g.fillStyle = WHITE; disc(g, x + ca * 2 * u, y + sa * 2 * u - u, 1.8 * u);
      } else { halo(l, 16, 0.7); body(5.4, 1, flick); }
    }
  }
}

// ── 순간 이펙트 ───────────────────────────────────────────────────────────────
export function paintEffect(g: G, k: number, f: Effect, p: number, now: number) {
  const x = f.x * k, y = f.y * k, r0 = f.r0 * k, r1 = f.r1 * k;
  const c = f.color, l = f.color2 ?? f.color, d = f.color3 ?? INK;
  const rad = r0 + (r1 - r0) * easeOut(p);
  g.globalAlpha = 1;
  switch (f.kind) {
    case 'ring': {
      const w = Math.max(1, R((f.width ?? 2.5) * k * (1 - p * 0.7)));
      g.fillStyle = c;
      ring(g, x, y, rad, w, p > 0.4 ? (p - 0.4) * 1.55 : 0, rad, f.seed);
      if (w > 1 && p < 0.55) { g.fillStyle = mix(c, WHITE, 0.6); ring(g, x, y, Math.max(1, rad - w), 1); }
      break;
    }
    case 'flash': {
      // 흰 번쩍임 — 원판 두 칸 뒤 갈래로 터진다
      if (p < 0.45) { g.fillStyle = l; disc(g, x, y, rad * 0.72); g.fillStyle = WHITE; disc(g, x, y, rad * 0.5); }
      g.fillStyle = WHITE;
      const n = 6;
      for (let i = 0; i < n; i++) {
        const a = f.ang + (i / n) * TAU, a0 = rad * (0.35 + 0.5 * p), a1 = rad * (i % 2 ? 0.95 : 1.25);
        taper(g, x + Math.cos(a) * a0, y + Math.sin(a) * a0, x + Math.cos(a) * a1, y + Math.sin(a) * a1, Math.max(1, 3 * k * (1 - p)), 1);
      }
      break;
    }
    case 'burst': {
      // 만화식 타격 별 — 톱니 별이 커졌다가 속이 비며 사라진다
      const n = f.seed || 8, pts: number[] = [], pin: number[] = [];
      for (let i = 0; i < n * 2; i++) {
        const a = f.ang + (i / (n * 2)) * TAU, rr = i % 2 ? rad * 0.46 : rad * (0.8 + 0.35 * hash(i + f.t0 % 97));
        pts.push(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
        pin.push(x + Math.cos(a) * rr * 0.68, y + Math.sin(a) * rr * 0.68);
      }
      if (p < 0.5) { g.fillStyle = l; poly(g, pts); g.fillStyle = c; poly(g, pin); if (p < 0.25) { g.fillStyle = WHITE; disc(g, x, y, rad * 0.3); } }
      else {
        g.fillStyle = c;
        for (let i = 0; i < pts.length; i += 4) {
          const q = (p - 0.5) * 2;
          line(g, x + (pts[i] - x) * (0.55 + q * 0.5), y + (pts[i + 1] - y) * (0.55 + q * 0.5), x + (pts[i] - x) * (1.05 + q * 0.2), y + (pts[i + 1] - y) * (1.05 + q * 0.2), q < 0.5 ? 2 : 1);
        }
      }
      break;
    }
    case 'charge': {
      const rr = r0 + (r1 - r0) * p;
      glow(g, c, x, y, (10 + 14 * p) * k, 0.4 + p * 0.6);
      g.fillStyle = l;
      for (let i = 0; i < 8; i++) { const a = (i / 8) * TAU + p * 2.2; taper(g, x + Math.cos(a) * rr * 1.35, y + Math.sin(a) * rr * 1.35, x + Math.cos(a) * rr * 0.8, y + Math.sin(a) * rr * 0.8, 1, 2); }
      g.fillStyle = c; disc(g, x, y, (2 + 4 * p) * k); g.fillStyle = WHITE; disc(g, x, y, (1 + 2 * p) * k);
      break;
    }
    case 'muzzle': {
      glow(g, c, x, y, rad * 1.6, 1 - p);
      g.fillStyle = l; ring(g, x, y, rad, p < 0.4 ? 2 : 1, p * 0.8);
      if (p < 0.4) { g.fillStyle = WHITE; disc(g, x, y, rad * 0.5); }
      break;
    }
    case 'slash': case 'claw': {
      // 초승달 자국 — 왼쪽에서 오른쪽으로 그어지고, 다 그어지면 꼬리부터 사라진다
      const head = c01(p / 0.35), tail = c01((p - 0.4) / 0.6);
      const ca = Math.cos(f.ang), sa = Math.sin(f.ang);
      const offs = f.kind === 'claw' ? [-8, 0, 8] : [0];
      const w = (f.kind === 'claw' ? 4 : 6) * k * (1 - tail * 0.5);
      for (const pass of [0, 1, 2]) {
        g.fillStyle = pass === 0 ? d : pass === 1 ? l : c;
        for (const o of offs) {
          const n = Math.ceil(r1 * 2);
          for (let i = Math.floor(n * tail); i <= n * head; i++) {
            const t = i / n, e = Math.sin(t * Math.PI);
            const lx = (t * 2 - 1) * r1, ly = o * k + e * r1 * 0.3 - r1 * 0.12;
            const ww = Math.max(1, R(w * e * (pass === 0 ? 1.45 : pass === 1 ? 1 : 0.5)));
            if (pass === 2 && e < 0.3) continue;
            g.fillRect(R(x + lx * ca - ly * sa - ww / 2), R(y + lx * sa + ly * ca - ww / 2), ww, ww);
          }
        }
      }
      break;
    }
    case 'cross': {
      const head = c01(p / 0.3), tail = c01((p - 0.4) / 0.6);
      for (const [i, a] of [Math.PI / 4, -Math.PI / 4].entries()) {
        const h = c01(head * 2 - i * 0.6); if (h <= 0) continue;
        const ca = Math.cos(f.ang + a), sa = Math.sin(f.ang + a);
        const a0 = -r1 + 2 * r1 * tail, a1 = -r1 + 2 * r1 * h;
        if (a1 <= a0) continue;
        g.fillStyle = l; taper(g, x + ca * a0, y + sa * a0, x + ca * a1, y + sa * a1, 5 * k, 2 * k);
        g.fillStyle = c; taper(g, x + ca * a0, y + sa * a0, x + ca * a1, y + sa * a1, 2.4 * k, 1);
      }
      break;
    }
    case 'bolt': {
      const ex = x + Math.cos(f.ang) * r1, ey = y + Math.sin(f.ang) * r1, sd = f.seed + Math.floor(p * 3);
      if (p > 0.7 && hash(sd) < 0.5) break;
      g.fillStyle = l; zig(g, x, y, ex, ey, 5 * k, sd, 2);
      g.fillStyle = c; zig(g, x, y, ex, ey, 5 * k, sd, 1);
      break;
    }
    case 'strike': {
      // 하늘에서 내리꽂는 번개 — 깜빡이며 두 번 친다
      const beat = Math.floor(p * 5); if (beat === 2) break;
      const sd = f.seed + (beat > 2 ? 9 : 0), w = Math.max(1, R((beat > 2 ? 3 : 5) * k));
      const tx = x + (hash(sd) - 0.5) * 30 * k, ty = y - r1;
      glow(g, c, x, y, 34 * k, 1 - p);
      g.fillStyle = d; zig(g, tx, ty, x, y, 11 * k, sd, w + 2);
      g.fillStyle = c; zig(g, tx, ty, x, y, 11 * k, sd, w);
      g.fillStyle = WHITE; zig(g, tx, ty, x, y, 11 * k, sd, Math.max(1, w - 2));
      g.fillStyle = l;
      for (let i = 0; i < 4; i++) { const a = (i / 4) * TAU + sd; zig(g, x, y, x + Math.cos(a) * 20 * k, y + Math.sin(a) * 9 * k, 3 * k, sd + i, 1); }
      break;
    }
    case 'wind': {
      const n = Math.ceil(rad * 2.2), sp = p * 2.4;
      for (let i = 0; i < n; i++) {
        const t = i / n, a = f.ang - 1 + t * 2 + sp, w = Math.max(1, R(3 * k * Math.sin(t * Math.PI) * (1 - p * 0.6)));
        g.fillStyle = t > 0.6 ? c : l;
        if (p > 0.55 && hash(i + 1) < (p - 0.55) * 2) continue;
        g.fillRect(R(x + Math.cos(a) * rad), R(y + Math.sin(a) * rad), w, w);
      }
      break;
    }
    case 'flame': {
      // 불기둥 — 혀 여러 갈래가 솟았다가 꺼진다
      const n = Math.max(3, R(f.seed)), t = Math.floor(now / 50);
      const rise = Math.sin(c01(p * 1.15) * Math.PI);
      for (const [pass, col, z] of [[0, d, 1.25], [1, c, 1], [2, l, 0.6], [3, WHITE, 0.26]] as const) {
        g.fillStyle = col;
        for (let i = 0; i < n; i++) {
          const o = (i / (n - 1) - 0.5) * 2, hgt = r1 * (1.5 - Math.abs(o) * 0.75) * rise * (0.75 + 0.5 * hash(i + t));
          const bw = r1 * 0.42 * z * (1 - p * 0.4);
          const steps = Math.max(2, Math.ceil(hgt * z));
          for (let q = 0; q < steps; q++) {
            const v = q / steps, w = bw * (1 - v) * (1 - v * 0.3);
            const sx = Math.sin(v * 5 + t + i * 2) * 1.6 * v * k * 2;
            const ww = Math.max(1, R(w)); g.fillRect(R(x + o * r1 * 0.62 + sx - ww / 2), R(y + r1 * 0.3 - q), ww, 1);
          }
        }
        if (pass === 0 && p > 0.85) break;
      }
      break;
    }
    case 'splash': {
      // 물기둥 왕관
      const up = Math.sin(c01(p * 1.05) * Math.PI);
      g.fillStyle = l; ring(g, x, y + r1 * 0.25, rad, p < 0.4 ? 2 : 1, p * 0.7, rad * 0.45);
      for (let i = 0; i < 7; i++) {
        const o = (i / 6 - 0.5) * 2, h = r1 * (1.25 - Math.abs(o) * 0.55) * up * (0.8 + 0.4 * hash(i + f.seed));
        const bx = x + o * r1 * (0.5 + p * 0.35), by = y + r1 * 0.25;
        g.fillStyle = d; taper(g, bx, by, bx + o * h * 0.35, by - h - 1, 5 * k, 2);
        g.fillStyle = c; taper(g, bx, by, bx + o * h * 0.35, by - h, 3.6 * k, 1);
        g.fillStyle = l; if (p < 0.75) disc(g, bx + o * h * 0.35, by - h, 1.6 * k);
      }
      break;
    }
    case 'spikes': {
      // 바닥에서 솟는 얼음 기둥 → 끝에서 깨진다
      const grow = c01(p / 0.18), fade = c01((p - 0.72) / 0.28);
      g.globalAlpha = 1 - fade * fade;
      const n = 5;
      for (let i = 0; i < n; i++) {
        const o = [-1, 1, -0.5, 0.55, 0][i], h = r1 * [0.75, 0.7, 1.15, 1.05, 1.5][i] * grow * (1 - fade * 0.4), w = r1 * 0.26;
        const bx = x + o * r1 * 0.72, by = y + r1 * 0.42 - Math.abs(o) * 2 * k, tx = bx + o * h * 0.45, ty = by - h;
        g.fillStyle = d; poly(g, [bx - w - 1, by + 1, tx, ty - 2, bx + w + 1, by + 1]);
        g.fillStyle = c; poly(g, [bx - w, by, tx, ty, bx + w, by]);
        g.fillStyle = l; poly(g, [bx - w, by, tx, ty, bx - w * 0.1, by]);
        g.fillStyle = WHITE; line(g, bx - w * 0.5, by - h * 0.25, tx, ty + 1, 1);
      }
      break;
    }
    case 'swirl': {
      // 소용돌이 — 잎·용의 기운이 감아 올라간다
      for (let arm = 0; arm < 3; arm++) for (let i = 0; i < 16; i++) {
        const t = i / 16, a = f.ang + (arm * TAU) / 3 + t * 3.4 + p * 5, rr = rad * (0.25 + t * 0.8);
        if (hash(i + arm * 17) < p * p) continue;
        g.fillStyle = i % 4 === 0 ? WHITE : t > 0.55 ? l : c;
        const w = Math.max(1, R(3.4 * k * (1 - p) * (0.5 + t)));
        g.fillRect(R(x + Math.cos(a) * rr), R(y + Math.sin(a) * rr * 0.72), w, w);
      }
      break;
    }
    case 'orb': {
      // 안으로 빨아들이는 어둠 — 원판이 줄며 가장자리만 빛난다
      const rr = r1 * (p < 0.2 ? p / 0.2 : 1 - easeOut((p - 0.2) / 0.8));
      g.fillStyle = l; disc(g, x, y, rr + 1.5); g.fillStyle = d; disc(g, x, y, rr);
      g.fillStyle = c;
      for (let i = 0; i < 9; i++) { const a = i * 0.7 + p * 5, q = r1 * (1.5 - p * 1.3) * (0.8 + 0.4 * hash(i)); line(g, x + Math.cos(a) * q, y + Math.sin(a) * q, x + Math.cos(a) * q * 0.75, y + Math.sin(a) * q * 0.75, 1); }
      break;
    }
    case 'dome': {
      // 광역 충격파 — 바닥에 누운 고리 두 겹 + 번지는 먼지 점
      const w = Math.max(1, R((f.width ?? 5) * k * (1 - p)));
      const q = f.flat ?? 0.82;
      g.fillStyle = d; ring(g, x, y + 1, rad, w + 1, p * 0.8, rad * q);
      g.fillStyle = c; ring(g, x, y, rad, w, p * 0.75, rad * q);
      g.fillStyle = l; ring(g, x, y, rad * 0.8, 1, 0.35 + p * 0.6, rad * 0.8 * q, p);
      if (p < 0.35) { g.globalAlpha = 0.28 * (1 - p / 0.35); g.fillStyle = l; ellipse(g, x, y, rad, rad * q); }
      break;
    }
    case 'column': {
      // 레벨업·진화의 빛기둥 — 위로 갈수록 성긴 세로 줄
      const h = r1 * 2.4, big = r0 > 18 * k, on = (big ? 1 : 0.5) * (p < 0.15 ? p / 0.15 : 1 - c01((p - 0.55) / 0.45));
      for (let i = -R(r0); i <= R(r0); i++) {
        const e = 1 - Math.abs(i) / (r0 + 1), hh = h * (0.45 + 0.55 * e) * (0.7 + 0.3 * hash(i + Math.floor(now / 60)));
        for (let q = 0; q < hh; q += 2) {
          if (hash(i * 3.3 + q * 0.7) > on * (1 - q / hh) * 1.25) continue;
          g.fillStyle = e > 0.75 ? WHITE : e > 0.4 ? l : c; g.fillRect(R(x) + i, R(y - q), 1, 2);
        }
      }
      g.fillStyle = l; ring(g, x, y, r0 * (1 + p * 0.9), 1, p * 0.8, r0 * (1 + p * 0.9) * 0.4);
      break;
    }
    case 'chevrons': {
      // 위로 오르는 꺾쇠(능력 상승)
      for (let i = 0; i < 3; i++) {
        const q = c01(p * 1.5 - i * 0.22); if (q <= 0 || q >= 1) continue;
        const yy = y + r1 * 0.5 - q * r1 * 1.7, w = 5 * k;
        g.fillStyle = d; line(g, x - w, yy + w * 0.7 + 1, x, yy + 1, 2); line(g, x, yy + 1, x + w, yy + w * 0.7 + 1, 2);
        g.fillStyle = q < 0.5 ? l : c; line(g, x - w, yy + w * 0.7, x, yy, 2); line(g, x, yy, x + w, yy + w * 0.7, 2);
      }
      break;
    }
  }
  g.globalAlpha = 1;
}

// ── 입자 ─────────────────────────────────────────────────────────────────────
export function paintParticle(g: G, k: number, q: Particle, p: number) {
  const x = q.x * k, y = q.y * k, z = q.size * k;
  switch (q.shape) {
    case 'smoke': {
      // 연기 — 세 단계로 옅어지는 덩어리(반투명 원이 아니라 가장자리가 갉아먹힌 원판)
      const r = z * (0.6 + p * 0.8);
      g.globalAlpha = p < 0.35 ? 0.85 : p < 0.7 ? 0.5 : 0.25; g.fillStyle = q.color; disc(g, x, y, r);
      if (r > 2.5 && p < 0.6) { g.globalAlpha *= 0.5; g.fillStyle = WHITE; disc(g, x - r * 0.3, y - r * 0.35, r * 0.45); }
      g.globalAlpha = 1; return;
    }
    case 'ember': {
      const r = z * (1 - p * 0.75); g.fillStyle = q.color; disc(g, x, y, r);
      if (p < 0.4 && r > 1.4) { g.fillStyle = WHITE; disc(g, x, y, r * 0.4); }
      return;
    }
    case 'dot': g.fillStyle = q.color; disc(g, x, y, p > 0.75 ? z * 0.5 : z); return;
    case 'bubble': {
      const r = Math.max(1, z * (0.8 + p * 0.5)); g.fillStyle = q.color;
      if (p > 0.85) { for (let i = 0; i < 4; i++) g.fillRect(R(x + Math.cos(i * 1.57) * r * 1.4), R(y + Math.sin(i * 1.57) * r * 1.4), 1, 1); return; }
      ring(g, x, y, r); g.fillStyle = WHITE; g.fillRect(R(x - r * 0.4), R(y - r * 0.4), 1, 1); return;
    }
    case 'spark': {
      const sp = Math.hypot(q.vx, q.vy) || 1, len = Math.min(16, 3 + sp * 0.07) * k * (1 - p * 0.6);
      g.fillStyle = q.color; taper(g, x, y, x - (q.vx / sp) * len, y - (q.vy / sp) * len, Math.max(1, z * 0.9), 1); return;
    }
    case 'star':
      if (p > 0.6 && Math.floor(p * 20) % 2) return; // 끝에서 깜빡인다
      twinkle(g, x, y, z * 1.25 * (1 - p * 0.4), q.color); return;
    case 'leaf': case 'petal': g.fillStyle = q.color; if (p < 0.9) rotPoly(g, x, y, q.rot, Math.max(1.5, z), LEAF); return;
    case 'feather':
      g.fillStyle = q.color; if (p < 0.9) rotPoly(g, x, y, Math.sin(q.rot) * 0.9, Math.max(1.6, z * 1.1), LEAF); return;
    case 'shard':
      if (p > 0.7 && Math.floor(p * 24) % 2) return;
      g.fillStyle = q.color; rotPoly(g, x, y, q.rot, Math.max(1.5, z), SHARD); return;
    case 'rock':
      g.fillStyle = INK; rotPoly(g, x, y, q.rot, z + 1.1, ROCK); g.fillStyle = q.color; rotPoly(g, x, y, q.rot, z, ROCK); return;
    case 'coin': {
      const w = Math.abs(Math.cos(q.rot)), r = z * 1.15;
      if (p > 0.8 && Math.floor(p * 30) % 2) return;
      g.fillStyle = '#7a4a10'; ellipse(g, x, y, r * w + 1, r + 1);
      g.fillStyle = '#ffc83a'; ellipse(g, x, y, r * w, r);
      g.fillStyle = '#fff2b0'; ellipse(g, x - 0.6 * w, y - 0.6, r * w * 0.45, r * 0.5);
      return;
    }
  }
}

// ── 바닥 자국 ─────────────────────────────────────────────────────────────────
export function paintDecal(g: G, k: number, d: Decal, p: number) {
  const x = d.x * k, y = d.y * k, r = d.r * k;
  // 옅어질 때 반투명 대신 칸을 빼며 사라진다
  const a = 0.62 * (p < 0.6 ? 1 : 1 - (p - 0.6) / 0.4);
  g.globalAlpha = a;
  const blob = (col: string, z: number, sq = 0.5) => { g.fillStyle = col; for (let i = 0; i < 5; i++) ellipse(g, x + (hash(d.seed + i) - 0.5) * r * 0.9, y + (hash(d.seed + i * 3) - 0.5) * r * 0.4, r * z * (0.55 + 0.4 * hash(d.seed + i * 7)), r * z * sq * (0.55 + 0.4 * hash(d.seed + i * 7))); };
  switch (d.kind) {
    case 'scorch': blob('#2a1a18', 1); blob('#120c10', 0.6); if (p < 0.35) { g.globalAlpha = 1 - p / 0.35; g.fillStyle = '#ff7a1a'; for (let i = 0; i < 9; i++) g.fillRect(R(x + (hash(d.seed + i * 9) - 0.5) * r * 1.6), R(y + (hash(d.seed + i * 5) - 0.5) * r * 0.8), 1, 1); } break;
    case 'puddle': blob('#2a62c0', 0.9); g.globalAlpha = a * 0.9; blob('#6ab4ff', 0.5); break;
    case 'goo': blob('#5e1f86', 0.9); blob('#a64ad6', 0.55); break;
    case 'frost':
      g.fillStyle = '#e8ffff';
      for (let i = 0; i < 9; i++) { const t = (i / 9) * TAU + d.seed, z = r * (0.7 + 0.5 * hash(d.seed + i)); line(g, x, y, x + Math.cos(t) * z, y + Math.sin(t) * z * 0.5, 1); }
      g.globalAlpha = a * 0.6; blob('#9fe8ff', 0.8); break;
    case 'dust': blob('#a88858', 0.9); break;
    case 'crack':
      g.globalAlpha = Math.min(1, a * 1.3); g.fillStyle = '#20161a';
      for (let i = 0; i < 6; i++) {
        const t = (i / 6) * TAU + d.seed, z = r * (0.8 + 0.5 * hash(d.seed + i)), mx = x + Math.cos(t) * z * 0.5 + (hash(i + d.seed) - 0.5) * 4, my = y + Math.sin(t) * z * 0.28;
        taper(g, x, y, mx, my, 2, 1); line(g, mx, my, x + Math.cos(t + 0.25) * z, y + Math.sin(t + 0.25) * z * 0.5, 1);
      }
      break;
  }
  g.globalAlpha = 1;
}
/** 얼음에 갇힌 덩어리 — 스프라이트 위에 겹친다. */
export function paintFrozen(g: G, k: number, wx: number, wy: number, size: number, now: number) {
  const x = wx * k, y = wy * k, w = size * 0.42 * k, h = size * 0.46 * k;
  const p = [x - w, y + h, x - w * 1.05, y - h * 0.3, x - w * 0.45, y - h, x + w * 0.35, y - h * 0.85, x + w, y - h * 0.35, x + w * 1.02, y + h];
  g.globalAlpha = 0.42; g.fillStyle = '#8fdcff'; poly(g, p);
  g.globalAlpha = 0.95; g.fillStyle = '#e8ffff';
  for (let i = 0; i < p.length; i += 2) { const j = (i + 2) % p.length; line(g, p[i], p[i + 1], p[j], p[j + 1], 1); }
  g.globalAlpha = 0.7; g.fillStyle = WHITE;
  line(g, x - w * 0.6, y - h * 0.1, x - w * 0.2, y - h * 0.6, 2); line(g, x - w * 0.6, y + h * 0.3, x - w * 0.4, y + h * 0.05, 1);
  g.globalAlpha = 1;
  const t = (now / 900) % 1; if (t < 0.3) twinkle(g, x + w * 0.5, y - h * 0.5, 3 * Math.sin((t / 0.3) * Math.PI), WHITE);
}
export { twinkle };
