// src/game/render/gif.ts
// GIF 해독기 — 움직이는 도트 스프라이트를 캔버스에서 우리 시계로 돌리기 위한 것.
// <img> 의 GIF 는 캔버스에 그리면 첫 장만 찍히고, ImageDecoder 는 브라우저를 가린다. 필요한 만큼만 직접 푼다.

export interface GifFrame { delay: number }
export interface GifInfo { w: number; h: number; frames: number }

/** 장면 수와 크기만 훑는다(지도 크기를 먼저 정하려고). */
export function gifInfo(b: Uint8Array): GifInfo {
  if (b[0] !== 0x47 || b[1] !== 0x49 || b[2] !== 0x46) throw new Error('GIF 가 아니다');
  let n = 0;
  walk(b, { image: () => { n++; } });
  return { w: b[6] | (b[7] << 8), h: b[8] | (b[9] << 8), frames: n };
}

interface Img { x: number; y: number; w: number; h: number; pal: Uint8Array; interlace: boolean; min: number; at: number; delay: number; clear: number; dispose: number }
function walk(b: Uint8Array, on: { image: (i: Img) => void }) {
  const gct = b[10] & 0x80 ? 3 << ((b[10] & 7) + 1) : 0, global = b.subarray(13, 13 + gct);
  let p = 13 + gct, delay = 100, clear = -1, dispose = 0;
  const skip = () => { while (p < b.length && b[p]) p += b[p] + 1; p++; };
  while (p < b.length) {
    const c = b[p++];
    if (c === 0x21) {
      const kind = b[p++];
      if (kind === 0xf9) {
        const f = b[p + 1]; dispose = (f >> 2) & 7; clear = f & 1 ? b[p + 4] : -1;
        const d = b[p + 2] | (b[p + 3] << 8); delay = d <= 1 ? 100 : d * 10; // 브라우저와 같은 규칙
      }
      skip();
    } else if (c === 0x2c) {
      const x = b[p] | (b[p + 1] << 8), y = b[p + 2] | (b[p + 3] << 8), w = b[p + 4] | (b[p + 5] << 8), h = b[p + 6] | (b[p + 7] << 8), f = b[p + 8];
      p += 9;
      let pal: Uint8Array = global;
      if (f & 0x80) { const n = 3 << ((f & 7) + 1); pal = b.subarray(p, p + n); p += n; }
      const min = b[p++];
      on.image({ x, y, w, h, pal, interlace: !!(f & 0x40), min, at: p, delay, clear, dispose });
      skip(); delay = 100; clear = -1; dispose = 0;
    } else break; // 0x3b = 끝
  }
}

function lzw(b: Uint8Array, at: number, min: number, out: Uint8Array) {
  const CLEAR = 1 << min, END = CLEAR + 1;
  const prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
  for (let i = 0; i < CLEAR; i++) suffix[i] = i;
  let size = min + 1, next = END + 1, prev = -1, first = 0, bits = 0, acc = 0, o = 0, p = at, left = b[p++];
  while (left && o < out.length) {
    if (bits < size) {
      acc |= b[p++] << bits; bits += 8;
      if (--left === 0) left = b[p++];
      if (bits < size) continue;
    }
    for (;;) {
      if (bits < size) break;
      let code = acc & ((1 << size) - 1); acc >>= size; bits -= size;
      if (code === CLEAR) { size = min + 1; next = END + 1; prev = -1; continue; }
      if (code === END) return;
      if (code > next || (prev < 0 && code > END)) return; // 깨진 자료 — 여기까지 푼 것만 쓴다
      if (prev < 0) { out[o++] = first = suffix[code]; prev = code; continue; }
      const cur = code; let s = 0;
      if (code >= next) { stack[s++] = first; code = prev; }
      while (code > END) { stack[s++] = suffix[code]; code = prefix[code]; }
      first = suffix[code]; stack[s++] = first;
      while (s && o < out.length) out[o++] = stack[--s];
      if (next < 4096) { prefix[next] = prev; suffix[next] = first; next++; if (next === 1 << size && size < 12) size++; }
      prev = cur;
    }
  }
}

/**
 * 한 장씩 풀어 emit 한다. rgba 는 재사용되는 버퍼(w×h×4) — 받은 쪽이 바로 옮겨 적어야 한다.
 * tint = 팔레트 색을 미리 손보는 함수(칸마다가 아니라 색마다 한 번이라 싸다).
 */
export function* decodeGif(b: Uint8Array, tint: (r: number, g: number, b: number) => [number, number, number], emit: (rgba: Uint8ClampedArray, delay: number, n: number) => void): Generator<void> {
  const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8);
  const list: Img[] = [];
  walk(b, { image: i => { list.push(i); } });
  let px: Uint8ClampedArray = new Uint8ClampedArray(W * H * 4), keep: Uint8ClampedArray | null = null;
  const pals = new Map<Uint8Array, Uint8Array>();
  for (let n = 0; n < list.length; n++) {
    const f = list[n], idx = new Uint8Array(f.w * f.h);
    if (f.clear >= 0) idx.fill(f.clear);
    lzw(b, f.at, f.min, idx);
    let pal = pals.get(f.pal);
    if (!pal) { pal = new Uint8Array(f.pal.length); for (let i = 0; i + 2 < pal.length; i += 3) { const t = tint(f.pal[i], f.pal[i + 1], f.pal[i + 2]); pal[i] = t[0]; pal[i + 1] = t[1]; pal[i + 2] = t[2]; } pals.set(f.pal, pal); }
    if (f.dispose === 3) keep = px.slice();
    const rows: number[] = [];
    if (f.interlace) for (const [s, d] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let y = s; y < f.h; y += d) rows.push(y);
    for (let r = 0; r < f.h; r++) {
      const y = f.interlace ? rows[r] : r;
      for (let x = 0; x < f.w; x++) {
        const c = idx[r * f.w + x]; if (c === f.clear) continue;
        const o = ((f.y + y) * W + f.x + x) * 4;
        px[o] = pal[c * 3]; px[o + 1] = pal[c * 3 + 1]; px[o + 2] = pal[c * 3 + 2]; px[o + 3] = 255;
      }
    }
    emit(px, f.delay, n);
    if (f.dispose === 2) for (let y = f.y; y < f.y + f.h; y++) px.fill(0, (y * W + f.x) * 4, (y * W + f.x + f.w) * 4);
    else if (f.dispose === 3 && keep) { px = keep; keep = null; }
    yield;
  }
}
