// src/game/render/pixel.ts
// ─────────────────────────────────────────────────────────────────────────────
// 도트 그리기 도구 — 전투 화면의 이펙트·바닥 장식·표식이 전부 이 도구로 그려진다.
//
// 원칙 둘:
//   ① 매끈한 곡선(arc·그라디언트)을 쓰지 않는다. 원·고리·선·다각형을 모두 정수 칸 채우기로 그린다.
//   ② 도트 한 칸은 화면에서 언제나 **정수 px** 이다. 그래서 낮은 해상도 버퍼(PixelSurface.buf)에 그린 뒤
//      정수배로 확대해 붙인다. 맵·스프라이트와 도트 굵기가 비슷하게 한 칸 ≒ 1.5 월드 px 로 잡는다.
// 순수 시각 코드다 — 엔진 난수·상태를 읽거나 바꾸지 않는다.
// ─────────────────────────────────────────────────────────────────────────────

export type G = CanvasRenderingContext2D;

/** 도트 한 칸의 목표 크기(월드 px). 실제 값은 화면 배율에 맞춰 정수 px 이 되도록 조금 달라진다. */
const TARGET_DOT = 1.5;

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, G] {
  const cv = document.createElement('canvas');
  cv.width = Math.max(1, Math.round(w)); cv.height = Math.max(1, Math.round(h));
  const g = cv.getContext('2d') as G;
  g.imageSmoothingEnabled = false;
  return [cv, g];
}

/**
 * 화면 한 겹 — 기기 해상도 캔버스(main) + 도트 버퍼(buf).
 * 월드 좌표 960×640(또는 아레나 528) → main 은 dpu(월드 1px 당 기기 px)배, buf 는 k 배.
 */
export class PixelSurface {
  readonly main: G;
  readonly buf: G;
  private bufCv: HTMLCanvasElement;
  /** 월드 px → 기기 px */
  dpu = 1;
  /** 도트 한 칸 = 기기 px 몇 개(정수) */
  dot = 1;
  /** 월드 px → 버퍼 칸 */
  k = 1;
  private dirtyMain = true;
  constructor(readonly canvas: HTMLCanvasElement, private W: number, private H: number) {
    this.main = canvas.getContext('2d') as G;
    [this.bufCv, this.buf] = makeCanvas(1, 1);
    this.resize(1);
  }
  /** 화면 배율이 바뀌면 부른다. 같은 값이면 아무 일도 없다. */
  resize(dpu: number) {
    // 메모리·채우기 비용 상한 — 월드의 2.5배(2400×1600)면 충분히 또렷하다.
    const d = Math.max(0.4, Math.min(2.5, dpu || 1));
    const w = Math.round(this.W * d), h = Math.round(this.H * d);
    if (this.canvas.width === w && this.canvas.height === h && this.dpu === d && this.bufCv.width > 1) return;
    this.dpu = d;
    this.canvas.width = w; this.canvas.height = h;
    this.dot = Math.max(1, Math.round(TARGET_DOT * d));
    this.k = d / this.dot;
    this.bufCv.width = Math.ceil(w / this.dot); this.bufCv.height = Math.ceil(h / this.dot);
    this.main.imageSmoothingEnabled = false; this.buf.imageSmoothingEnabled = false;
    this.dirtyMain = true;
  }
  clear() {
    if (this.dirtyMain) this.main.clearRect(0, 0, this.canvas.width, this.canvas.height);
    this.buf.clearRect(0, 0, this.bufCv.width, this.bufCv.height);
    this.dirtyMain = false;
  }
  /** 버퍼를 정수배로 확대해 화면에 붙이고 버퍼를 비운다. */
  blit() {
    this.main.imageSmoothingEnabled = false;
    this.main.drawImage(this.bufCv, 0, 0, this.bufCv.width * this.dot, this.bufCv.height * this.dot);
    this.buf.clearRect(0, 0, this.bufCv.width, this.bufCv.height);
    this.dirtyMain = true;
  }
  touch() { this.dirtyMain = true; }
}

// ── 정수 칸 도형 ─────────────────────────────────────────────────────────────
export const R = Math.round;

export function disc(g: G, cx: number, cy: number, r: number) {
  cx = R(cx); cy = R(cy);
  if (r < 0.75) { g.fillRect(cx, cy, 1, 1); return; }
  const n = Math.floor(r), r2 = (r + 0.25) * (r + 0.25);
  for (let y = -n; y <= n; y++) {
    const h = Math.floor(Math.sqrt(Math.max(0, r2 - y * y)));
    g.fillRect(cx - h, cy + y, h * 2 + 1, 1);
  }
}
export function ellipse(g: G, cx: number, cy: number, rx: number, ry: number) {
  cx = R(cx); cy = R(cy);
  const n = Math.max(0, Math.floor(ry));
  for (let y = -n; y <= n; y++) {
    const t = 1 - (y * y) / ((ry + 0.25) * (ry + 0.25));
    const h = Math.floor(rx * Math.sqrt(Math.max(0, t)));
    g.fillRect(cx - h, cy + y, h * 2 + 1, 1);
  }
}
/** 고리 — gap(0~1)만큼 칸을 빼서 흩어지는 느낌을 낸다. ry 를 주면 바닥에 누운 고리. */
export function ring(g: G, cx: number, cy: number, r: number, w = 1, gap = 0, ry = r, phase = 0) {
  if (r < 1) { g.fillRect(R(cx), R(cy), 1, 1); return; }
  const n = Math.ceil(Math.PI * 2 * Math.max(r, ry) * 1.05);
  let lx = NaN, ly = NaN;
  for (let i = 0; i < n; i++) {
    if (gap > 0 && hash(i * 7.13 + 3.7) < gap) continue;
    const a = (i / n) * Math.PI * 2 + phase;
    const x = R(cx + Math.cos(a) * r - (w - 1) / 2), y = R(cy + Math.sin(a) * ry - (w - 1) / 2);
    if (x === lx && y === ly) continue;
    lx = x; ly = y;
    g.fillRect(x, y, w, w);
  }
}
/** 고리를 도막으로 — on 칸 그리고 off 칸 비운다(사거리 표시). */
export function dashRing(g: G, cx: number, cy: number, r: number, on: number, off: number, shift: number, w = 1) {
  const n = Math.ceil(Math.PI * 2 * r), per = on + off;
  // 도막 수를 원둘레에 맞춰 이음매가 튀지 않게
  const seg = Math.max(1, Math.round(n / per)), step = n / seg;
  for (let i = 0; i < n; i++) {
    if (((i + shift) % step + step) % step > (step * on) / per) continue;
    const a = (i / n) * Math.PI * 2;
    g.fillRect(R(cx + Math.cos(a) * r - (w - 1) / 2), R(cy + Math.sin(a) * r - (w - 1) / 2), w, w);
  }
}
export function line(g: G, x0: number, y0: number, x1: number, y1: number, w = 1) {
  const dx = x1 - x0, dy = y1 - y0;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  const o = (w - 1) / 2;
  for (let i = 0; i <= n; i++) { const t = i / n; g.fillRect(R(x0 + dx * t - o), R(y0 + dy * t - o), w, w); }
}
/** 끝으로 갈수록 가늘어지는 선(w0 → w1). */
export function taper(g: G, x0: number, y0: number, x1: number, y1: number, w0: number, w1: number) {
  const dx = x1 - x0, dy = y1 - y0;
  const n = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy))));
  for (let i = 0; i <= n; i++) {
    const t = i / n, w = Math.max(1, R(w0 + (w1 - w0) * t));
    g.fillRect(R(x0 + dx * t - (w - 1) / 2), R(y0 + dy * t - (w - 1) / 2), w, w);
  }
}
/** 볼록·오목 다각형을 줄 단위로 채운다. pts = [x,y,x,y…] */
export function poly(g: G, pts: number[]) {
  let y0 = Infinity, y1 = -Infinity;
  for (let i = 1; i < pts.length; i += 2) { if (pts[i] < y0) y0 = pts[i]; if (pts[i] > y1) y1 = pts[i]; }
  const n = pts.length / 2;
  for (let y = R(y0); y <= R(y1); y++) {
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ax = pts[i * 2], ay = pts[i * 2 + 1], bx = pts[j * 2], by = pts[j * 2 + 1];
      if ((ay <= y && by > y) || (by <= y && ay > y)) xs.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const a = R(xs[i]), b = R(xs[i + 1]);
      g.fillRect(a, y, Math.max(1, b - a), 1);
    }
  }
}
/** 회전한 다각형 — 모양 좌표(원점 기준)를 돌려서 채운다. */
export function rotPoly(g: G, cx: number, cy: number, ang: number, s: number, shape: readonly number[]) {
  const c = Math.cos(ang) * s, n = Math.sin(ang) * s;
  const out = new Array<number>(shape.length);
  for (let i = 0; i < shape.length; i += 2) {
    out[i] = cx + shape[i] * c - shape[i + 1] * n;
    out[i + 1] = cy + shape[i] * n + shape[i + 1] * c;
  }
  poly(g, out);
}
/** 번개 — seed 가 같으면 모양이 같다. */
export function zig(g: G, x0: number, y0: number, x1: number, y1: number, amp: number, seed: number, w: number) {
  const dx = x1 - x0, dy = y1 - y0, d = Math.hypot(dx, dy) || 1;
  const nx = -dy / d, ny = dx / d, n = Math.max(2, Math.round(d / 6));
  let px = x0, py = y0;
  for (let i = 1; i <= n; i++) {
    const t = i / n, o = i === n ? 0 : (hash(seed * 13.7 + i * 5.3) - 0.5) * 2 * amp;
    const x = x0 + dx * t + nx * o, y = y0 + dy * t + ny * o;
    line(g, px, py, x, y, w); px = x; py = y;
  }
}

/** 값이 같으면 결과가 같은 0~1 — 모양의 흐트러짐에만 쓴다. */
export function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

// ── 도트 빛무리 ───────────────────────────────────────────────────────────────
// 그라디언트 대신 네 단계 띠 + 바둑판 디더. 색·반지름마다 한 번만 굽는다.
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
const glows = new Map<string, HTMLCanvasElement>();
export function glowSprite(color: string, r: number): HTMLCanvasElement {
  const rr = Math.max(2, Math.min(60, R(r)));
  const key = color + rr;
  let cv = glows.get(key);
  if (!cv) {
    const n = rr * 2 + 1;
    let g: G; [cv, g] = makeCanvas(n, n);
    const [cr, cg, cb] = rgb(color);
    const im = g.createImageData(n, n);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const d = Math.hypot(x - rr, y - rr) / rr;
      if (d >= 1) continue;
      const v = (1 - d) * (1 - d) * 5 + (BAYER[(y & 3) * 4 + (x & 3)] / 16 - 0.5) * 0.9;
      const a = Math.max(0, Math.min(4, R(v))) / 4;
      if (a <= 0) continue;
      const i = (y * n + x) * 4;
      im.data[i] = cr; im.data[i + 1] = cg; im.data[i + 2] = cb; im.data[i + 3] = a * 150;
    }
    g.putImageData(im, 0, 0);
    if (glows.size > 260) glows.clear();
    glows.set(key, cv);
  }
  return cv;
}
export function glow(g: G, color: string, x: number, y: number, r: number, a = 1) {
  if (r < 2 || a <= 0.02) return;
  const sp = glowSprite(color, r), h = (sp.width - 1) / 2;
  const op = g.globalCompositeOperation, ga = g.globalAlpha;
  g.globalCompositeOperation = 'lighter'; g.globalAlpha = ga * Math.min(1, a);
  g.drawImage(sp, R(x) - h, R(y) - h);
  g.globalCompositeOperation = op; g.globalAlpha = ga;
}

// ── 색 ───────────────────────────────────────────────────────────────────────
const rgbCache = new Map<string, [number, number, number]>();
export function rgb(c: string): [number, number, number] {
  let v = rgbCache.get(c);
  if (!v) {
    if (c.startsWith('#') && c.length === 7) { const n = parseInt(c.slice(1), 16); v = [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
    else { const m = c.match(/[\d.]+/g); v = m ? [Number(m[0]), Number(m[1]), Number(m[2])] : [255, 255, 255]; }
    rgbCache.set(c, v);
  }
  return v;
}
/** a → b 로 t(0~1)만큼 섞은 색. */
export function mix(a: string, b: string, t: number): string {
  const p = rgb(a), q = rgb(b);
  const f = (i: 0 | 1 | 2) => R(p[i] + (q[i] - p[i]) * t).toString(16).padStart(2, '0');
  return `#${f(0)}${f(1)}${f(2)}`;
}

// ── 도트 글자(숫자·표식) ──────────────────────────────────────────────────────
// 글꼴을 캔버스에 작게 찍으면 가장자리가 번진다. 숫자는 5×7, 레벨은 3×5 를 직접 찍는다.
const BIG: Record<string, string> = {
  '0': '01110110111101111011110111101101110', '1': '01100111000110001100011000110011110',
  '2': '01110110110001100110011001100011111', '3': '01110110110001100110000111101101110',
  '4': '00110011101011010110111110011000110', '5': '11111110001111000011000111101101110',
  '6': '01110110001111011011110111101101110', '7': '11111000110011000110011000110001100',
  '8': '01110110111101101110110111101101110', '9': '01110110111101101111000110001101110',
  M: '10001110111111110101101011000110001', I: '01111001100011000110001100011001111',
  S: '01110110111100001110000111101101110', L: '11000110001100011000110001100011111',
  V: '10001100011000110001110110111000100', U: '11011110111101111011110111101101110',
  P: '11110110111101111110110001100011000', E: '11111110001100011110110001100011111',
  G: '01110110111100011011110111101101111', '+': '00000001000010011111001000010000000',
  '-': '00000000000000011111000000000000000', '!': '01100011000110001100011000000001100',
  '.': '00000000000000000000000000110001100', x: '00000000001000101010001000101010001',
};
const SMALL: Record<string, string> = {
  '0': '111101101101111', '1': '010110010010111', '2': '111001111100111', '3': '111001111001111', '4': '101101111001001',
  '5': '111100111001111', '6': '111100111101111', '7': '111001001010010', '8': '111101111101111', '9': '111101111001111',
};
const textCache = new Map<string, HTMLCanvasElement>();
/** 외곽선 두른 도트 글자 — 위 두 줄은 밝게, 아래 두 줄은 어둡게 물들여 덩어리감을 준다. */
export function dotText(text: string, color: string): HTMLCanvasElement | null {
  const key = text + color;
  let cv = textCache.get(key);
  if (cv) return cv;
  const chars = [...text];
  if (chars.some(c => c !== ' ' && !BIG[c])) return null;
  let g: G; [cv, g] = makeCanvas(chars.length * 6 + 1, 10);
  const hi = mix(color, '#ffffff', 0.55), lo = mix(color, '#14101a', 0.28);
  const stamp = (ox: number, oy: number, fill?: string) => chars.forEach((c, n) => {
    const m = BIG[c]; if (!m) return;
    for (let i = 0; i < 35; i++) if (m[i] === '1') {
      const y = (i / 5) | 0;
      g.fillStyle = fill ?? (y < 2 ? hi : y > 4 ? lo : color);
      g.fillRect(1 + n * 6 + (i % 5) + ox, 1 + y + oy, 1, 1);
    }
  });
  for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1], [0, 2], [1, 2]]) stamp(x, y, '#14101a');
  stamp(0, 0);
  if (textCache.size > 900) textCache.clear();
  textCache.set(key, cv);
  return cv;
}
/** 작은 숫자(3×5)를 현재 fillStyle 로 찍는다. 반환 = 폭(칸). */
export function smallNum(g: G, n: number, x: number, y: number, px: number): number {
  const s = String(n);
  for (let c = 0; c < s.length; c++) {
    const m = SMALL[s[c]]; if (!m) continue;
    for (let i = 0; i < 15; i++) if (m[i] === '1') g.fillRect(x + (c * 4 + (i % 3)) * px, y + ((i / 3) | 0) * px, px, px);
  }
  return s.length * 4 - 1;
}
export const smallNumWidth = (n: number) => String(n).length * 4 - 1;
