// src/game/render/spriteArt.ts
// ─────────────────────────────────────────────────────────────────────────────
// 전투 화면의 포켓몬 — 진짜 프레임 애니메이션 도트.
//
//  · 먼저 한 장짜리 스프라이트(1KB)를 바로 세우고, 같은 PokeAPI 저장소의 움직이는 판(평균 64KB GIF)이
//    도착하면 갈아 끼운다. 1~9세대 1,024종 + 폼 316개가 있고, 없거나 못 받으면 한 장짜리로 계속 간다.
//  · 발끝 맞춤: 불투명 칸의 맨 아래를 바닥선에 세운다 — 그림자와 발이 붙어야 땅을 딛고 선 것처럼 보인다.
//  · 또렷하게: 도트 한 칸을 화면의 정수 px 에 맞추고, 채도·대비를 올린 뒤 어두운 외곽선을 한 칸 두른다.
//    밝은 풀밭·눈밭 위에서도 실루엣이 떨어져 보인다.
// ─────────────────────────────────────────────────────────────────────────────
import { G, makeCanvas } from './pixel';
import { decodeGif, gifInfo } from './gif';

const isBrowser = typeof window !== 'undefined' && typeof document !== 'undefined';

/** 스프라이트 96칸 상자가 차지하는 월드 px. 타일(64)보다 크지만 상자 여백이 있어 몸은 대개 칸 안에 든다. */
export const UNIT_SIZE = 74;
export const BOSS_SIZE = 116;
/** 유닛 중심(타일 한가운데)에서 발끝까지. */
export const FOOT = 20;
export const BOSS_FOOT = 28;

interface Anim {
  sheet: HTMLCanvasElement; w: number; h: number; cols: number; ends: number[]; total: number;
  /** 몸이 실제로 차지하는 상자(프레임 중앙값) — GIF 는 동작 폭만큼 여백이 있어 판 크기로 재면 발이 뜬다. */
  body: { w: number; h: number; cx: number; foot: number };
}
export interface SpriteEntry {
  src: string; img: HTMLImageElement; ready: boolean; waiters: (() => void)[];
  /** 외곽선까지 두른 한 장짜리와 그 안에서 몸이 차지하는 칸. */
  still: { cv: HTMLCanvasElement; w: number; h: number } | null;
  anim: Anim | null; asked: boolean; used: number;
  /** 받기에 실패한 시각 — 잠시 뒤에만 다시 받는다. */
  failedAt?: number;
}
const sprites = new Map<string, SpriteEntry>();

/** 스프라이트를 한 번만 받아 둔다. 이미 받았으면 onReady 없이 바로 ready=true. */
export function loadSprite(src: string, onReady?: () => void): SpriteEntry | null {
  if (!isBrowser || !src) return null;
  let e = sprites.get(src);
  // 매 프레임 불리므로 실패 직후 바로 다시 받으면 초당 60번 요청하게 된다(오프라인·429)
  if (e?.failedAt !== undefined && performance.now() - e.failedAt > 8000) { sprites.delete(src); e = undefined; }
  if (!e) {
    const img = new window.Image();
    img.crossOrigin = 'Anonymous';
    const entry: SpriteEntry = { src, img, ready: false, waiters: [], still: null, anim: null, asked: false, used: 0 };
    e = entry;
    img.onload = () => { entry.ready = true; const w = entry.waiters; entry.waiters = []; w.forEach(f => f()); };
    // 실패하면 8초 뒤부터 다시 받는다(잠깐 끊긴 뒤 그 포켓몬이 계속 안 보이던 것)
    img.onerror = () => { entry.waiters = []; entry.failedAt = performance.now(); };
    img.src = src;
    sprites.set(src, entry);
  }
  if (onReady && !e.ready) e.waiters.push(onReady);
  return e;
}

/** 한 장짜리 주소 → 움직이는 판 주소. 공식 일러스트처럼 도트가 아닌 그림이면 undefined. */
export function animatedSpriteUrl(src: string): string | undefined {
  const m = /^(.*\/sprites\/pokemon)\/(\d+)\.png$/.exec(src);
  return m && m[2] !== '716' ? `${m[1]}/versions/generation-v/black-white/animated/${m[2]}.gif` : undefined;
}

/** 색을 진하게 — 채도 +22%, 대비 +10%. 흰색·검은색은 거의 그대로라 눈·이빨이 번지지 않는다. */
export function deepen(r: number, g: number, b: number): [number, number, number] {
  const l = r * 0.3 + g * 0.59 + b * 0.11;
  const f = (v: number) => { const s = l + (v - l) * 1.22; return Math.max(0, Math.min(255, Math.round((s - 128) * 1.1 + 124))); };
  return [f(r), f(g), f(b)];
}
/** 그림 둘레에 어두운 외곽선 한 칸. from = 이미 그려진 판(칸마다 여백 1칸이 있어야 한다). */
function outlined(from: HTMLCanvasElement): HTMLCanvasElement {
  const [ink, ig] = makeCanvas(from.width, from.height);
  ig.drawImage(from, 0, 0); ig.globalCompositeOperation = 'source-in'; ig.fillStyle = '#17111f'; ig.fillRect(0, 0, ink.width, ink.height);
  const [out, g] = makeCanvas(from.width, from.height);
  for (const [x, y] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) g.drawImage(ink, x, y);
  g.drawImage(from, 0, 0);
  return out;
}

function stillOf(e: SpriteEntry) {
  if (e.still || !e.ready) return e.still;
  const w = e.img.naturalWidth || 96, h = e.img.naturalHeight || 96;
  // 공식 일러스트(475px)로 대신한 종은 도트 크기로 줄여 쓴다.
  const z = Math.min(1, 96 / Math.max(w, h)), W = Math.round(w * z), H = Math.round(h * z);
  const [cv, g] = makeCanvas(W, H);
  g.imageSmoothingEnabled = z < 1; g.drawImage(e.img, 0, 0, W, H);
  let x0 = 0, y0 = 0, x1 = W - 1, y1 = H - 1;
  try {
    const im = g.getImageData(0, 0, W, H), d = im.data;
    x0 = W; y0 = H; x1 = -1; y1 = -1;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4; if (d[i + 3] < 40) continue;
      const c = deepen(d[i], d[i + 1], d[i + 2]); d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    g.putImageData(im, 0, 0);
    if (x1 < 0) { x0 = y0 = 0; x1 = W - 1; y1 = H - 1; }
  } catch { /* 픽셀을 못 읽으면 원본 색 그대로 */ }
  const bw = x1 - x0 + 1, bh = y1 - y0 + 1;
  const [cut, cg] = makeCanvas(bw + 2, bh + 2);
  cg.drawImage(cv, 1 - x0, 1 - y0);
  e.still = { cv: outlined(cut), w: bw + 2, h: bh + 2 };
  return e.still;
}

// ── 움직이는 판 받기 ─────────────────────────────────────────────────────────
// 한 번에 4개까지만 받고, 푸는 일은 4ms 씩 나눠 한다(한 마리에 10~20ms — 몰아 하면 프레임이 튄다).
const waiting: SpriteEntry[] = [];
let busy = 0;
const MAX_ANIMS = 44;
const saveData = () => !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;

function askAnim(e: SpriteEntry) {
  if (e.asked) return;
  e.asked = true;
  if (saveData() || !animatedSpriteUrl(e.src)) return;
  waiting.push(e); pump();
}
function pump() {
  while (busy < 4 && waiting.length) {
    const e = waiting.shift() as SpriteEntry;
    busy++;
    fetchAnim(e).catch(() => { /* 못 받으면 한 장짜리로 계속 */ }).finally(() => { busy--; pump(); });
  }
}
async function fetchAnim(e: SpriteEntry) {
  const r = await fetch(animatedSpriteUrl(e.src) as string);
  if (!r.ok) return;
  const b = new Uint8Array(await r.arrayBuffer()), { w, h, frames } = gifInfo(b);
  if (!frames || w > 320 || h > 320) return;
  const cw = w + 2, ch = h + 2, cols = Math.max(1, Math.min(frames, Math.floor(2048 / cw))), rows = Math.ceil(frames / cols);
  if (rows * ch > 4096) return;
  const [sheet, g] = makeCanvas(cw * cols, ch * rows);
  const ends: number[] = []; let total = 0;
  const box: [number[], number[], number[], number[]] = [[], [], [], []];
  const it = decodeGif(b, deepen, (px, delay, n) => {
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0, i = 3; y < h; y++) for (let x = 0; x < w; x++, i += 4) if (px[i] > 40) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; }
    if (x1 >= 0) { box[0].push(x0); box[1].push(y0); box[2].push(x1); box[3].push(y1); }
    const im = g.createImageData(w, h); im.data.set(px);
    g.putImageData(im, (n % cols) * cw + 1, Math.floor(n / cols) * ch + 1);
    total += delay; ends.push(total);
  });
  await new Promise<void>((done, fail) => {
    const run = () => {
      try {
        const t = performance.now();
        while (performance.now() - t < 4) if (it.next().done) { done(); return; }
        setTimeout(run, 0);
      } catch (err) { fail(err); }
    };
    run();
  });
  const mid = (v: number[], d: number) => (v.length ? v.sort((p, q) => p - q)[v.length >> 1] : d);
  const [bx0, by0, bx1, by1] = [mid(box[0], 0), mid(box[1], 0), mid(box[2], w - 1), mid(box[3], h - 1)];
  e.anim = { sheet: outlined(sheet), w: cw, h: ch, cols, ends, total, body: { w: bx1 - bx0 + 3, h: by1 - by0 + 3, cx: (bx0 + bx1 + 3) / 2, foot: by1 + 3 } };
  // 오래 안 쓴 것부터 내려놓는다(한 마리 3MB 안팎) — 다시 나오면 다시 받는다.
  const live = [...sprites.values()].filter(s => s.anim);
  if (live.length > MAX_ANIMS) { 
    live.sort((p, q) => p.used - q.used);
    const old = live[0];
    // 지금 판에 나와 있는 종은 건드리지 않는다 — 내렸다 받기를 되풀이하게 된다
    if (performance.now() - old.used > 10000) { old.anim = null; old.asked = false; }
  }
}

/** 도트 한 칸 = 기기 px 몇. 정수에 가까우면 정수로 붙인다. */
function dotScale(world: number, dpu: number) {
  const want = (world * dpu) / 96, k = Math.max(1, Math.round(want));
  return Math.abs(k / want - 1) <= 0.17 ? k : want;
}

export interface SpriteDraw {
  flip?: boolean; sx?: number; sy?: number; white?: number; gray?: boolean; alpha?: number; size?: number;
  /** 애니메이션 시계(ms). 없으면 첫 장에 멈춘다. */
  ms?: number;
  /** 한 장짜리일 때 숨쉬기 위상(라디안) — 몸 위쪽만 한 칸 오르내린다. */
  breath?: number;
}
let scratch: [HTMLCanvasElement, G] | null = null;

/** 발끝(footX, footY — 월드 px)에 세워 그린다. g 는 기기 해상도 캔버스(변환 없음), dpu = 월드 1px 당 기기 px. */
export function drawSprite(g: G, e: SpriteEntry | null, footX: number, footY: number, dpu: number, o: SpriteDraw = {}) {
  if (!e) return;
  askAnim(e); e.used = performance.now();
  const a = e.anim, st = a ? null : stillOf(e);
  if (!a && !st) return;
  let src: HTMLCanvasElement, fx = 0, fy = 0, w: number, h: number;
  if (a) {
    let n = 0;
    if (o.ms !== undefined && a.total > 0) { const t = o.ms % a.total; let lo = 0, hi = a.ends.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (a.ends[m] > t) hi = m; else lo = m + 1; } n = lo; }
    src = a.sheet; w = a.w; h = a.h; fx = (n % a.cols) * w; fy = Math.floor(n / a.cols) * h;
  } else { const s = st as NonNullable<typeof st>; src = s.cv; w = s.w; h = s.h; }

  const white = o.white ?? 0;
  if (white > 0.02 || o.gray) {
    // 피격 섬광·기절 회색 — 작은 임시 캔버스에서 물들여 옮긴다
    scratch ??= makeCanvas(330, 330);
    const [cv, s] = scratch;
    s.globalCompositeOperation = 'source-over'; s.globalAlpha = 1; s.clearRect(0, 0, w, h); s.drawImage(src, fx, fy, w, h, 0, 0, w, h);
    if (o.gray) { s.globalCompositeOperation = 'saturation'; s.fillStyle = '#808080'; s.fillRect(0, 0, w, h); s.globalCompositeOperation = 'multiply'; s.fillStyle = '#9a9cac'; s.fillRect(0, 0, w, h); s.globalCompositeOperation = 'destination-in'; s.drawImage(src, fx, fy, w, h, 0, 0, w, h); }
    if (white > 0.02) { s.globalCompositeOperation = 'source-atop'; s.globalAlpha = Math.min(1, white); s.fillStyle = '#ffffff'; s.fillRect(0, 0, w, h); }
    src = cv; fx = fy = 0;
  }
  const z = dotScale(o.size ?? UNIT_SIZE, dpu);
  const sx = o.sx ?? 1, sy = o.sy ?? 1, plain = Math.abs(sx - 1) < 0.004 && Math.abs(sy - 1) < 0.004;
  const dw = Math.round(w * z), dh = Math.round(h * z);
  g.globalAlpha = o.alpha ?? 1;
  g.setTransform((o.flip ? -1 : 1) * (plain ? 1 : sx), 0, 0, plain ? 1 : sy, Math.round(footX * dpu), Math.round(footY * dpu));
  g.imageSmoothingEnabled = z < 0.98;
  const X = a ? -Math.round(a.body.cx * z) : -Math.round(dw / 2), Y = (a ? -Math.round(a.body.foot * z) : -dh) + Math.round(z);
  if (!a && o.breath !== undefined && !o.gray) {
    // 한 장짜리 — 위 절반은 한 칸, 머리는 두 칸까지 따로 오르내려 숨 쉬는 것처럼
    const b = Math.sin(o.breath), up = b > 0.25 ? 1 : 0, head = b > 0.7 ? 1 : 0;
    const c1 = Math.round(h * 0.34), c2 = Math.round(h * 0.68), q = Math.max(1, Math.round(z));
    g.drawImage(src, fx, fy + c2, w, h - c2, X, Y + Math.round(c2 * z), dw, dh - Math.round(c2 * z));
    g.drawImage(src, fx, fy + c1, w, c2 - c1, X, Y + Math.round(c1 * z) - up * q, dw, Math.round(c2 * z) - Math.round(c1 * z) + up * q);
    g.drawImage(src, fx, fy, w, c1, X, Y - (up + head) * q, dw, Math.round(c1 * z) + head * q);
  } else g.drawImage(src, fx, fy, w, h, X, Y, dw, dh);
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.globalAlpha = 1; g.imageSmoothingEnabled = false;
}

/** 몸 크기(월드 px) — 그림자 폭·체력바 높이를 정한다. */
export function bodySize(e: SpriteEntry | null, world = UNIT_SIZE): { w: number; h: number } {
  const b = e?.anim?.body ?? (e ? stillOf(e) : null);
  return b ? { w: (b.w / 96) * world, h: (b.h / 96) * world } : { w: world * 0.6, h: world * 0.7 };
}
