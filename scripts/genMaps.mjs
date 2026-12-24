// scripts/genMaps.mjs — 맵 배경 8장을 도트 SVG 로 그린다.  npm run gen:maps [id…]
//
// 경로(src/data/maps.ts)와 장애물 표(src/data/mapObstacles.ts), 파일 이름(backgroundImage)을 그대로 읽어 그리므로 그림과 판정이 어긋날 수 없다.
// 둘 중 하나를 고치면 이 스크립트만 다시 돌리면 된다. 그림은 480×320 도트(한 칸 = 32도트 = 게임 64px).
//
// 원칙: 바닥은 두 톤으로 조용하게, 또렷한 것은 장애물뿐, 새까만 외곽선은 쓰지 않는다(검은 테두리는 포켓몬의 것).
import { buildSync } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';

const W = 480, H = 320, T = 32;
const load = async entry => {
  const js = buildSync({ entryPoints: [entry], bundle: true, write: false, format: 'esm', platform: 'node' }).outputFiles[0].text;
  return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
};
const { MAPS } = await load('src/data/maps.ts');
const { obstacleTileSet } = await load('src/data/mapObstacles.ts');

// ─── 도트판 ──────────────────────────────────────────────────────────────────
let px;
/** 장애물이 칠한 도트 — 판정(장애물 표)과 그림이 맞는지 재는 데 쓴다. 바닥 장식·그늘은 0. */
let mark = new Uint8Array(W * H), solid = 0;
const at = (x, y) => (x >= 0 && y >= 0 && x < W && y < H ? px[y * W + x] : null);
const set = (x, y, c) => { x = Math.round(x); y = Math.round(y); if (c && x >= 0 && y >= 0 && x < W && y < H) { px[y * W + x] = c; mark[y * W + x] = solid; } };
const rect = (x, y, w, h, c) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) set(x + i, y + j, c); };
const h2 = (x, y = 0, s = 0) => { let n = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(s | 0, 1274126177); n = Math.imul(n ^ (n >>> 13), 1274126177); return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };
const noise = (x, y, s = 0) => {
  const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v);
  const m = (p, q, t) => p + (q - p) * t;
  return m(m(h2(i, j, s), h2(i + 1, j, s), a), m(h2(i, j + 1, s), h2(i + 1, j + 1, s), a), b);
};
const oval = (cx, cy, rx, ry, f) => {
  for (let y = Math.floor(cy - ry); y <= cy + ry; y++) for (let x = Math.floor(cx - rx); x <= cx + rx; x++) {
    const u = (x + 0.5 - cx) / rx, v = (y + 0.5 - cy) / ry; if (u * u + v * v <= 1) { const c = typeof f === 'string' ? f : f(x, y, u, v); set(x, y, c); }
  }
};
/** 글자 그림 → 도트. '.' 은 비운다. */
const stamp = (x, y, rows, pal, flip) => rows.forEach((r, j) => [...r].forEach((ch, i) => set(x + (flip ? r.length - 1 - i : i), y + j, pal[ch])));
/** 땅에 깔리는 그늘 — 밑색을 한 톤 눌러 준다. */
let shadeOf = {};
const flat = f => (...a) => { const s = solid; solid = 0; f(...a); solid = s; };
const shade = flat((cx, cy, rx, ry) => oval(cx, cy, rx, ry, (x, y) => shadeOf[at(x, y)] ?? at(x, y)));

// ─── 땅과 길 ─────────────────────────────────────────────────────────────────
const roadDist = (map, x, y) => {
  let best = 1e9;
  for (const p of map.paths) for (let i = 1; i < p.length; i++) {
    const ax = p[i - 1].x / 2, ay = p[i - 1].y / 2, bx = p[i].x / 2, by = p[i].y / 2;
    const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(x - ax - dx * t, y - ay - dy * t));
  }
  return best;
};
function ground(map, th) {
  const { g, road } = th;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    // 넓고 옅은 얼룩 하나 — 잔무늬는 tuft 가 드문드문 맡는다
    const n = noise(x / 46, y / 26, 3) * 0.75 + noise(x / 15, y / 9, 4) * 0.25;
    px[y * W + x] = n > 0.56 ? g[1] : g[0];
  }
  const R = 15.6, rd = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) rd[y * W + x] = roadDist(map, x + 0.5, y + 0.5) + (noise(x / 5, y / 5, 9) - 0.5) * (th.tidy ? 0 : 2.4);
  const [f0, f1] = th.fill ?? [0, 0]; // 나란한 길 셋이 붙은 맵 — 사이 이음새를 메운다
  const on = (x, y) => !th.bare && ((y >= f0 && y < f1) || x < 0 || x >= W || (y >= 0 && y < H && rd[y * W + x] < R) || ((y < 0 || y >= H) && rd[Math.max(0, Math.min(H - 1, y)) * W + x] < R));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!on(x, y)) { if (on(x, y - 1) || on(x - 1, y) || on(x + 1, y) || on(x, y + 1)) set(x, y, road.rim);
      else if (th.halo && [2, 3, 4].some(q => on(x, y - q) || on(x - q, y) || on(x + q, y) || on(x, y + q)) && (on(x, y - 3) || on(x - 3, y) || on(x + 3, y) || on(x, y + 3) || (x + y) % 4 < 2)) set(x, y, th.halo);
      continue;
    }
    const up = !on(x, y - 1) || !on(x, y - 2), side = !on(x - 1, y) || !on(x + 1, y) || !on(x, y + 1);
    let c = noise(x / 22, y / 10, 21) > 0.6 ? road.b : road.a;
    if (!road.slab && x % 12 === (Math.floor(y / 6) % 2) * 6 && y % 6 === 2 && h2(x, y, 33) > 0.45) { set(x, y, road.line); continue; }
    if (road.slab) {
      // 판석 — 한 칸에 두 장, 줄눈은 한 톤만 어둡게
      const row = Math.floor(y / 16), ox = x + (row % 2) * 8, j = ox % 16 === 0 || y % 16 === 0;
      c = j ? road.line : h2(Math.floor(ox / 16), row, 5) > 0.72 ? road.b : road.a;
    }
    if (up) c = road.top; else if (side) c = road.side;
    set(x, y, c);
  }
  th.isRoad = (x, y) => on(x, y);
}
const TUFT = ['a...a', '.a.a.'];
const FLOWER = ['.p.p.', 'ppopp', '.opo.', '..s..'];
/** 드문드문 — 칸마다 0~1개. 길과 장애물은 피한다. */
const sprinkle = flat((th, obs, seed, rate, draw) => {
  for (let ty = 0; ty < 20; ty++) for (let tx = 0; tx < 30; tx++) {
    if (h2(tx, ty, seed) > rate || obs.has(`${tx >> 1}-${ty >> 1}`)) continue;
    const x = tx * 16 + 3 + Math.floor(h2(tx, ty, seed + 1) * 8), y = ty * 16 + 4 + Math.floor(h2(tx, ty, seed + 2) * 7);
    let ok = true;
    for (let j = -1; j < 7; j++) for (let i = -1; i < 9; i++) if (th.isRoad(x + i, y + j)) ok = false;
    if (ok) draw(x, y, h2(tx, ty, seed + 3));
  }
});

// ─── 물건 ────────────────────────────────────────────────────────────────────
const GREEN = ['#24504a', '#3a7050', '#4f9058', '#74b860', '#a4dc78'];
const HEDGE = ['#28564c', '#3c7854', '#509460', '#68b06c', '#90cc84'];
const SNOWY = ['#344a5c', '#46685e', '#5c8468', '#c8d0ec', '#f4f4ff'];
/**
 * 줄지어 선 둥근 나무 — 밝은 모자 아래로 어두운 치마가 두 겹. 한 그루 한 그루가 똑같아야 숲이 벽으로 읽힌다
 * (본가 숲의 문법: 크기·자리를 흔들지 않는다). 가장자리는 잎 모양으로 오톨도톨하다.
 */
function tree(tx, ty, pal = GREEN) {
  const x = tx * T + 16, y = ty * T;
  shade(x, y + 28, 15, 4);
  rect(x - 4, y + 23, 8, 7, '#5c4a44'); rect(x - 2, y + 23, 3, 6, '#8c7058'); rect(x - 5, y + 29, 10, 1, '#48403c');
  const tier = (cy, rx, ry, n, tone) => {
    const m = new Set();
    for (let j = -ry - 2; j <= ry + 2; j++) for (let i = -rx - 2; i < rx + 2; i++) {
      const u = (i + 0.5) / rx, v = j / ry, a = Math.atan2(v, u);
      if (Math.hypot(u, v) < 0.9 + 0.13 * Math.abs(Math.sin(a * n / 2))) m.add(`${i},${j}`);
    }
    for (const q of m) {
      const [i, j] = q.split(',').map(Number), e = !m.has(`${i - 1},${j}`) || !m.has(`${i + 1},${j}`) || !m.has(`${i},${j + 1}`) || !m.has(`${i},${j - 1}`);
      set(x + i, y + cy + j, e ? pal[0] : tone(i, j, Math.abs(i + 0.5)));
    }
  };
  // 잎 자국 — 좌우가 똑같은 짧은 빗금
  const leaf = (j, a) => (Math.round(a) + j * 2 + 40) % 6 < 2;
  tier(18, 15, 9, 14, (i, j, a) => (j > 4 ? pal[0] : leaf(j, a) ? pal[2] : pal[1]));
  tier(12, 14.5, 9, 14, (i, j, a) => (j > 5 ? pal[1] : leaf(j, a) ? pal[3] === '#c8d0ec' ? pal[1] : pal[3] : pal[2]));
  tier(6, 11.5, 9, 12, (i, j, a) => (j > 5 ? pal[2] : Math.hypot(i + 0.5, (j + 2) * 1.2) < 7.5 ? (leaf(j, a) && a > 2 ? pal[3] : pal[4]) : pal[3]));
}
function palm(tx, ty) {
  const x = tx * T + 15, y = ty * T;
  shade(x + 2, y + 28, 12, 4);
  for (let j = 0; j < 20; j++) { const b = Math.round(Math.sin(j / 9) * 2); rect(x - 2 + b, y + 28 - j, 5, 1, j % 4 === 0 ? '#7a5636' : '#a87c4c'); set(x - 2 + b, y + 28 - j, '#c89c64'); set(x + 3 + b, y + 28 - j, '#6a482e'); }
  for (const [dx, dy, up] of [[-15, 4, 5], [15, 4, 5], [-13, -4, 5], [13, -4, 5], [-7, 9, 3], [8, 9, 3], [0, -9, 0]]) for (let i = 0; i <= 18; i++) {
    const t = i / 18, fx = x + 2 + dx * t, fy = y + 9 + dy * t - Math.sin(t * 3.14) * up, w = Math.sin(Math.min(1, t + 0.18) * 3.14) * 3.4;
    for (let q = -w; q <= w; q++) set(fx, fy + q, q > w - 1.2 ? GREEN[0] : q < -w * 0.2 ? GREEN[4] : GREEN[3]);
  }
  oval(x + 1, y + 11, 2.4, 2.4, '#8a5a34'); oval(x + 5, y + 12, 2.2, 2.2, '#6e4428');
}
/** 키 큰 풀숲 — 배치할 수 있는 바닥이다. 그래서 땅과 한 톤 차이로만. */
const grass = flat((cells, p) => {
  const F = ['......bb........', '..b...ab...b....', '..ab..ab..bab...', '...ab.abb.ab....', '.b..abaabab..b..', 'bab..bacab..bab.', '..abb.bcb.bbab..', 'c..aabacbaabc..c', '.bc..bbcbb..cb..', 'babccabcbaccbab.', '...bab.c.bab....', '..bc.dbcbd.cb...', '.c.d..dcd..d.c..', '.....ddddd......'];
  for (const [tx, ty] of cells) for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) stamp(tx * T + i * 16, ty * T + j * 16 + 1, F, p);
});
function rock(tx, ty, pal, big = 1) {
  const x = tx * T + 16, y = ty * T + 17;
  shade(x + 1, y + 10, 14 * big, 5);
  const inside = (u, v) => Math.abs(u) ** 2.4 + Math.abs(v) ** 2.4 <= 1;
  for (let j = -11; j <= 11; j++) for (let i = -14; i <= 14; i++) {
    const u = i / (13 * big), v = j / 11; if (!inside(u, v)) continue;
    const e = !inside((i + 1) / (13 * big), v) || !inside((i - 1) / (13 * big), v) || !inside(u, (j + 1) / 11) || !inside(u, (j - 1) / 11);
    const l = -u * 0.55 - v * 0.9 + (h2(Math.floor((i + j) / 5), Math.floor((i - j) / 6), tx) - 0.5) * 0.45;
    set(x + i, y + j, pal[e ? 0 : l > 0.45 ? 4 : l > 0 ? 3 : l > -0.5 ? 2 : 1]);
  }
}
/** 절벽 — 윗면은 밝은 평지, 아래쪽 13도트는 결이 난 벽면. 본가 산길의 문법이다. */
function cliff(obs, pick, p, face = 13) {
  const inTile = (x, y) => { const tx = Math.max(0, Math.min(14, Math.floor(x / T))), ty = Math.max(0, Math.min(9, Math.floor(y / T))); return obs.has(`${tx}-${ty}`) && pick(tx, ty); };
  const m = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inTile(x, y)) continue;
    // 귀퉁이를 둥글린다 — 반지름 7 안에 빈 칸이 많으면 깎는다
    let out = 0; for (let a = 0; a < 12; a++) if (!inTile(x + Math.cos(a * 0.5236) * 7, y + Math.sin(a * 0.5236) * 7)) out++;
    if (out < 6 + (noise(x / 4, y / 4, 8) > 0.6 ? 0 : 1)) m[y * W + x] = 1;
  }
  const on = (x, y) => m[Math.max(0, Math.min(H - 1, y)) * W + Math.max(0, Math.min(W - 1, x))];
  flat(() => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!on(x, y)) for (let q = 1; q < 5; q++) if (on(x, y - q)) { set(x, y, shadeOf[at(x, y)]); break; } })();
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!on(x, y)) continue;
    let d = 99; for (let q = 1; q <= face + 1; q++) if (!on(x, y + q)) { d = q; break; }
    const e = !on(x - 1, y) || !on(x + 1, y), rib = ((x + (d > face / 2 ? 0 : 4)) % 8 + 8) % 8, low = d <= face ? (d > face / 2 ? d - face / 2 : d) : 0;
    let c;
    if (d === 1) c = p[0];
    else if (d <= face) c = e ? p[0] : d === face ? p[0] : rib === 0 || (low <= 1.5 && (rib < 2 || rib > 6)) ? p[0] : rib < 3 ? p[3] : rib < 6 ? p[2] : p[1];
    else c = !on(x, y - 1) || e ? p[0] : !on(x, y - 2) || d === face + 1 ? p[5] : x % 14 === (Math.floor(y / 7) % 2) * 7 && y % 7 === 3 && h2(x, y, 41) > 0.4 ? p[2] : p[4]; // 윗면은 한 톤
    set(x, y, c);
  }
}
/** 물 — 둥근 못(칸 집합). 가장자리는 밝은 물가 한 줄. */
const net = (x, y) => { const a = Math.abs(Math.sin((x + Math.sin(y / 5) * 4) / 8) + Math.cos((y + Math.sin(x / 7) * 3) / 4.5)); return a < 0.17 ? 2 : a > 1.97 && y % 3 === 0 ? 3 : 1; };
function water(cells, p, bank) {
  const has = (x, y) => cells.some(([a, b]) => Math.floor(x / T) === a && Math.floor(y / T) === b) || ((y < 0 || y >= H) && cells.some(([a, b]) => Math.floor(x / T) === a && b === (y < 0 ? 0 : 9))) || ((x < 0 || x >= W) && cells.some(([a, b]) => Math.floor(y / T) === b && a === (x < 0 ? 0 : 14)));
  const m = (x, y) => { let out = 0; for (let a = 0; a < 16; a++) if (!has(x + Math.cos(a * 0.3927) * 9, y + Math.sin(a * 0.3927) * 9)) out++; return has(x, y) && out < 9; };
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!has(x, y) || !m(x, y)) continue;
    let d = 9; for (let q = 1; q < 6 && d === 9; q++) if (!m(x - q, y) || !m(x + q, y) || !m(x, y - q) || !m(x, y + q)) d = q;
    const up = !m(x, y - 4) || !m(x, y - 5) || !m(x, y - 6);
    set(x, y, d === 1 ? bank[0] : d === 2 ? bank[1] : d === 3 ? p[3] : up ? p[0] : p[net(x, y)]);
  }
}
function crystal(tx, ty, p) {
  const x = tx * T + 16, y = ty * T + 25;
  shade(x, y + 1, 12, 4);
  for (const [dx, w, h, lean] of [[-7, 4, 12, -0.3], [7, 4, 14, 0.28], [0, 5, 23, 0]]) for (let j = 0; j < h; j++) {
    const hw = Math.max(0.6, j > h - w ? (h - j) * 1 : w);
    for (let i = -hw; i <= hw; i++) { const e = i <= -hw + 0.6 || i >= hw - 0.6 || j === 0; set(x + dx + i + j * lean, y - j, e ? p[0] : i < -hw * 0.2 ? p[3] : i < hw * 0.4 ? p[2] : p[1]); }
  }
}
function hedge(cells, flowers) {
  const has = (tx, ty) => cells.some(([a, b]) => a === tx && b === ty);
  for (const [tx, ty] of cells) {
    const x = tx * T, y = ty * T, l = has(tx - 1, ty) ? 0 : 2, r = has(tx + 1, ty) ? 0 : 2, u = has(tx, ty - 1) ? 0 : 3, d = has(tx, ty + 1) ? 0 : 2;
    if (d) rect(x + l, y + T - 2, T - l - r, 2, shadeOf[at(x + 1, y + T - 1)] ?? '#3f7a4a');
    for (let j = u; j < T - d; j++) for (let i = l; i < T - r; i++) {
      const e = (l && i === l) || (r && i === T - r - 1) || (u && j === u) || (d && j === T - d - 1), front = d && j > T - d - 11;
      const n = noise((x + i) / 3.4, (y + j) / 3, 17);
      set(x + i, y + j, HEDGE[e ? 0 : front ? (n > 0.55 ? 2 : 1) : (u && j < u + 3) || (d && j === T - d - 11) ? 4 : n > 0.64 ? 4 : 3]);
    }
    if (flowers && (tx + ty) % 2 === 0) for (const [fx, fy] of [[7, 8], [19, 12]]) stamp(x + fx, y + fy, ['.p.', 'pop', '.p.'], { p: flowers, o: '#fff0b0' });
  }
}
function pillar(tx, ty, p, broken) {
  const x = tx * T + 16, y = ty * T, top = broken ? 7 : 0;
  shade(x + 2, y + 27, 15, 5);
  oval(x, y + 26, 13, 5, p[0]); oval(x, y + 24, 12, 4.4, p[3]); oval(x, y + 23.4, 10, 3, p[2]);
  for (let i = -8; i < 8; i++) {
    const c = i === -8 || i === 7 ? p[0] : i % 4 === 0 ? p[1] : i < -3 ? p[4] : i < 3 ? p[3] : p[2], y0 = broken ? top + Math.abs(i + 3) + Math.floor(h2(i >> 1, tx, ty) * 3) : top + 3;
    for (let j = y0; j < 24 + Math.round(Math.sqrt(64 - (i + 0.5) ** 2) * 0.25); j++) set(x + i, y + j, j === y0 ? p[0] : j === y0 + 1 && broken ? p[4] : c);
  }
  if (!broken) { oval(x, y + top + 3, 10.5, 4.5, p[0]); oval(x, y + top + 2, 9.6, 3.6, p[4]); oval(x, y + top + 2, 6, 2, p[3]); }
}
function brazier(tx, ty, p) {
  const x = tx * T + 16, y = ty * T;
  shade(x + 1, y + 28, 11, 4);
  rect(x - 7, y + 24, 14, 5, p[0]); rect(x - 6, y + 25, 12, 3, p[3]); rect(x - 3, y + 17, 6, 8, p[0]); rect(x - 2, y + 17, 3, 8, p[3]);
  for (let j = 0; j < 6; j++) { const w = 10 - j; rect(x - w, y + 12 + j, w * 2, 1, j === 5 ? p[0] : p[2]); set(x - w, y + 12 + j, p[0]); set(x + w - 1, y + 12 + j, p[0]); }
  rect(x - 9, y + 11, 18, 2, '#5a3420'); rect(x - 7, y + 11, 14, 1, '#ff9a3a');
}
function cactus(tx, ty) {
  const x = tx * T + 16, y = ty * T, p = ['#2c5a3c', '#3f7f4a', '#5aa055', '#88c46a'];
  shade(x + 2, y + 28, 10, 4);
  const limb = (cx, y0, y1, w) => { for (let j = y0; j <= y1; j++) { const q = j === y0 || j === y1 ? w - 1 : w; for (let i = -q; i <= q; i++) set(cx + i, y + j, Math.abs(i) === q || j === y0 ? p[0] : i % 3 === 0 ? p[1] : i < 0 ? p[3] : p[2]); } };
  rect(x - 10, y + 15, 8, 4, p[1]); rect(x + 3, y + 12, 8, 4, p[1]);
  limb(x - 10, 7, 18, 3); limb(x + 11, 5, 15, 3); limb(x, 0, 29, 5);
}
function fence(tx, ty) { const x = tx * T, y = ty * T; rect(x, y + 25, T, 2, shadeOf[at(x, y)] ?? null); for (const j of [15, 20]) { rect(x, y + j, T, 3, '#c4ccd4'); rect(x, y + j + 2, T, 1, '#7c8894'); } for (let i = 1; i < T; i += 8) { rect(x + i, y + 10, 6, 16, '#7c8894'); rect(x + i + 1, y + 11, 4, 14, '#d4dce2'); rect(x + i + 1, y + 11, 2, 14, '#f8fcfc'); } }

// ─── 맵마다 ──────────────────────────────────────────────────────────────────
const MEADOW = { g: ['#8ecca2', '#98d4ac'], tuft: '#74b48c', halo: '#b0e4b8', road: { a: '#dcca92', b: '#e4d4a0', line: '#c2ac72', top: '#bca468', side: '#ccb67e', rim: '#c4d49c' }, dark: '#6ca88c' };
const ROCK = ['#5c5a6c', '#75748a', '#918fa4', '#b0afc0', '#d0d0dc'];
const TALL = { a: '#a8dcac', b: '#6cb088', c: '#569a76', d: '#7cbc94' };
const flowers = (th, obs, cols, rate = 0.05) => sprinkle(th, obs, 60, rate, (x, y, r) => stamp(x, y, FLOWER, { p: cols[Math.floor(r * cols.length)], o: '#fff2b4', s: th.tuft }));
const split = obs => [...obs].map(k => k.split('-').map(Number)).sort((a, b) => a[1] - b[1] || a[0] - b[0]);

const DRAW = {
  easiest_straight: [MEADOW, (th, obs) => {
    flowers(th, obs, ['#f6f4ff', '#f7b6c6'], 0.035);
    grass([[1, 2], [2, 2], [3, 2], [2, 3], [3, 3], [9, 7], [10, 7], [11, 7], [12, 7], [10, 8], [11, 8]], TALL);
    for (const [x, y] of split(obs)) if (y === 3) rock(x, y, ROCK); else if (y === 7 && x < 4) fence(x, y); else tree(x, y);
  }],
  easy_loop: [{ ...MEADOW, tidy: true, road: { a: '#d8c894', b: '#e2d4a4', line: '#c0ae78', top: '#907858', side: '#a89068', rim: '#7c6850', slab: true } }, (th, obs) => {
    const c = split(obs), edge = ([x, y]) => y === 0 || y === 9 || x === 0 || x === 14, mid = ([x, y]) => x >= 6 && x <= 8 && y >= 4 && y <= 5;
    for (const [x, y] of c.filter(edge)) tree(x, y, HEDGE);
    hedge(c.filter(q => !edge(q) && !mid(q)), '#f3a9bd');
    const cx = 7.5 * T, cy = 5 * T, s = ['#77788a', '#9a9bab', '#bdbdca', '#dcdce4'];
    shade(cx + 2, cy + 5, 47, 31);
    oval(cx, cy, 46, 31, s[0]); oval(cx, cy, 45, 30, s[3]); oval(cx, cy + 2, 45, 28, s[2]); oval(cx, cy, 39, 24, s[0]);
    oval(cx, cy + 1, 38, 23, (x, y, u, v) => (v < -0.74 ? '#4474d0' : ['#4474d0', '#5c94e8', '#74aaf0', '#b0dcfc'][net(x, y)]));
    oval(cx, cy + 3, 13, 9, s[0]); oval(cx, cy + 1, 12, 8, s[3]); rect(cx - 3, cy - 14, 6, 14, s[1]); rect(cx - 2, cy - 14, 2, 14, s[3]); oval(cx, cy - 14, 8, 4, s[0]); oval(cx, cy - 15, 7, 3, '#b0dcfc');
  }],
  extreme_aggro_shortcut: [{ ...MEADOW, road: { a: '#ece0ac', b: '#f4eabc', line: '#d2c088', top: '#ccb87c', side: '#dccc98', rim: '#ccd8a4' } }, (th, obs) => {
    // 북쪽 바다. 메뉴 풍경판에서는 화면 위쪽에 걸리도록 넓힌다
    const top = th.bare ? 134 : 22, sand = th.bare ? 16 : 6;
    for (let y = 0; y < top + sand + 8; y++) for (let x = 0; x < W; x++) {
      const s = top + noise(x / 26, 1, 2) * 5, d = s - y;
      if (d > 0) set(x, y, d < 2 ? '#f8fcff' : d < 5 ? '#b0dcfc' : ['#4474d0', '#5c94e8', '#74aaf0', '#b0dcfc'][net(x, y)]);
      else if (d > -sand) set(x, y, d > -2 || d < 1 - sand ? '#e0cc98' : '#f0e0b4');
    }
    if (th.bare) {
      for (let y = 6; y < 10; y++) for (const x of y % 2 ? [0, 14] : [0, 1, 13, 14]) palm(x, y);
      grass([[2, 6], [3, 6], [2, 7], [3, 7], [11, 5], [12, 5], [11, 6], [12, 6], [4, 9], [5, 9], [6, 9], [9, 9], [10, 9]], TALL);
      return;
    }
    flowers(th, obs, ['#ffd27a', '#f7b6c6'], 0.04);
    grass([[3, 6], [4, 6], [3, 7], [4, 7], [5, 7], [9, 2], [10, 2], [10, 3]], TALL);
    water([[7, 3], [6, 4], [7, 4], [8, 4]], ['#4474d0', '#5c94e8', '#74aaf0', '#b0dcfc'], ['#c9b48c', '#f0e0b4']);
    for (const [x, y] of split(obs)) if (y > 0 && !(x >= 6 && x <= 8 && y <= 4)) (y === 9 && x > 3 && x < 12 ? rock(x, y, ROCK) : palm(x, y));
  }],
  hard_straight_wide: [{ ...MEADOW, fill: [108, 180] }, (th, obs) => {
    flowers(th, obs, ['#ffe07a', '#f6f4ff'], 0.05);
    grass([[4, 1], [5, 1], [6, 1], [5, 2], [6, 2], [4, 7], [5, 7], [6, 7], [5, 8], [6, 8], [7, 8]], TALL);
    for (const [x, y] of split(obs)) if ((x === 9 && y === 1) || (x === 13 && y === 6)) rock(x, y, ROCK); else tree(x, y);
  }],
  medium_multi_s: [{ g: ['#88949a', '#909ca2'], tuft: null, dark: '#6c787e', road: { a: '#b8ae98', b: '#c0b7a2', line: '#9c927e', top: '#8e8472', side: '#a89e88', rim: '#747e82' } }, (th, obs) => {
    sprinkle(th, obs, 70, 0.07, (x, y) => stamp(x, y, ['.bb.', 'baac', 'cccc'], { a: '#a8b2b6', b: '#98a4a8', c: '#707c82' }));
    const pool = [[7, 9], [8, 9]], cry = { '2-0': 0, '10-0': 1, '14-1': 0, '0-5': 1, '14-6': 1, '0-8': 0, '10-8': 0 };
    cliff(obs, (x, y) => !(y === 9 && (x === 7 || x === 8)), ['#443e3c', '#5e554c', '#7a6e60', '#a0927c', '#5c5a58', '#a89a84']);
    water(pool, ['#34588c', '#4878ac', '#5c90c4', '#8cbcdc'], ['#5e554c', '#a0927c']);
    for (const [k, v] of Object.entries(cry)) { const [x, y] = k.split('-').map(Number); crystal(x, y, v ? ['#6a4a94', '#9468c4', '#bc94e4', '#e6d0fa'] : ['#35608c', '#4e90c8', '#84c0ec', '#d0ecff']); }
  }],
  medium_merge: [{ g: ['#f0dc8c', '#f4e29a'], tuft: null, dark: '#d0b46c', halo: '#f8ecb4', road: { a: '#e4b878', b: '#eac286', line: '#cc9c5c', top: '#c09050', side: '#d4a666', rim: '#d8bc78' } }, (th, obs) => {
    sprinkle(th, obs, 71, 0.16, (x, y) => stamp(x, y, ['..aaaaa..', 'aa.....aa'], { a: '#e2c874' }));
    const oasis = [[9, 1], [10, 1], [11, 1], [10, 2]], isO = (x, y) => oasis.some(([a, b]) => a === x && b === y);
    cliff(obs, (x, y) => !isO(x, y), ['#7a5444', '#98694e', '#b2825c', '#d0a074', '#dcb67c', '#ecd094']);
    water(oasis, ['#4474d0', '#5c94e8', '#74aaf0', '#b0dcfc'], ['#7aa858', '#a4c870']);
    for (const [x, y] of [[1, 0], [13, 1], [1, 9], [13, 8]]) if (obs.has(`${x}-${y}`)) cactus(x, y);
  }],
  hard_dual_path: [{ g: ['#dedef0', '#e6e6f6'], tuft: null, dark: '#b6b6d4', road: { a: '#c0c4dc', b: '#c8cce2', line: '#a8aecc', top: '#989ec0', side: '#b0b6d2', rim: '#d0d2e8' } }, (th, obs) => {
    sprinkle(th, obs, 72, 0.12, (x, y) => stamp(x, y, ['.aaaa.', 'a....a'], { a: '#cecee4' }));
    const ice = [[7, 0], [7, 9]];
    for (const [x, y] of split(obs)) if (!ice.some(([a, b]) => a === x && b === y)) tree(x, y, SNOWY);
    for (const [ix, iy] of ice) rock(ix, iy, ['#6a7c98', '#8a9cb8', '#b4c6dc', '#dce8f4', '#fafdff']);
  }],
  extreme_central: [{ g: ['#8d80a6', '#9588ae'], tuft: null, dark: '#6e6288', tidy: true, road: { a: '#bdb0cc', b: '#c6bad4', line: '#a698b8', top: '#8c7ea4', side: '#a698b8', rim: '#75688f', slab: true } }, (th, obs) => {
    // 바닥 판석 — 줄눈만 아주 옅게
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (!th.isRoad(x, y) && ((x + (Math.floor(y / 32) % 2) * 16) % 32 === 0 || y % 32 === 0)) set(x, y, '#83769c');
    const p = ['#4a3f62', '#63567c', '#7e7096', '#a294b6', '#c4b8d2'];
    cliff(obs, (x, y) => y === 0 || y === 9, ['#4a3f62', '#5c5076', '#6c5f88', '#8a7ca2', '#6f628a', '#9486ac']);
    const fire = ['2-1', '12-1', '2-8', '12-8'];
    for (const [x, y] of split(obs)) if (y > 0 && y < 9) { if (fire.includes(`${x}-${y}`)) brazier(x, y, p); else pillar(x, y, p, (x + y) % 3 === 0); }
    // 가운데 문장
    const cx = 7.5 * T, cy = 4.5 * T + 0; for (const [r, c] of [[23, '#a698b8'], [21, '#cdc2da'], [15, '#a698b8'], [14, '#bdb0cc']]) oval(cx, cy, r, r, c);
  }],
};

// ─── 도트 → SVG ──────────────────────────────────────────────────────────────
/** 같은 색 네모를 크게 묶어 색마다 path 하나로. 어떤 배율에서도 또렷하다. */
function toSvg() {
  const used = new Uint8Array(W * H), by = new Map(), count = new Map();
  for (const c of px) count.set(c, (count.get(c) ?? 0) + 1);
  const base = [...count].sort((a, b) => b[1] - a[1])[0][0];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = px[y * W + x]; if (used[y * W + x] || c === base) continue;
    let w = 1; while (x + w < W && px[y * W + x + w] === c && !used[y * W + x + w]) w++;
    let h = 1; grow: while (y + h < H) { for (let i = 0; i < w; i++) if (px[(y + h) * W + x + i] !== c || used[(y + h) * W + x + i]) break grow; h++; }
    for (let j = 0; j < h; j++) used.fill(1, (y + j) * W + x, (y + j) * W + x + w);
    let l = by.get(c); if (!l) by.set(c, (l = { d: '', x: 0, y: 0 }));
    l.d += `${l.d ? 'm' : 'M'}${x - l.x}${l.d && y - l.y < 0 ? '' : ' '}${y - l.y}h${w}v${h}h-${w}z`; l.x = x; l.y = y;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="960" viewBox="0 0 ${W} ${H}" shape-rendering="crispEdges"><path fill="${base}" d="M0 0h${W}v${H}h-${W}z"/>${[...by].map(([c, l]) => `<path fill="${c}" d="${l.d}"/>`).join('')}</svg>\n`;
}

/** 장애물 칸은 채워져 보이고(25% 이상), 놓을 수 있는 칸은 비어 보이는지(침범 15% 이하). 어긋나면 실패로 끝낸다. */
function audit(map, obs, th) {
  for (let ty = 0; ty < 10; ty++) for (let tx = 0; tx < 15; tx++) {
    let n = 0; for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) n += mark[(ty * T + j) * W + tx * T + i];
    const q = n / (T * T), o = obs.has(`${tx}-${ty}`), road = th.isRoad(tx * T + 16, ty * T + 16);
    if (o ? q < 0.25 : !road && q > 0.15) { console.error(`  ✗ ${map.id} (${tx},${ty}) ${o ? '장애물 칸인데 비어 보인다' : '놓을 수 있는 칸을 그림이 덮는다'} ${Math.round(q * 100)}%`); process.exitCode = 1; }
  }
}
function paint(map, bare) {
  const [base, draw] = DRAW[map.id], th = { ...base, bare }, all = [...obstacleTileSet(map.id)];
  const obs = new Set(all.filter(k => { const [x, y] = k.split('-').map(Number); return bare || roadDist(map, x * T + 16, y * T + 16) > 8; }));
  px = new Array(W * H).fill(th.g[0]);
  shadeOf = { [th.g[0]]: th.dark, [th.g[1]]: th.dark, [th.tuft ?? '-']: th.dark, [th.road.a]: th.road.line, [th.road.b]: th.road.line, [th.road.rim]: th.dark, [th.dark]: th.dark, [th.road.line]: th.road.line };
  ground(map, th);
  if (th.tuft) sprinkle(th, obs, 50, 0.11, (x, y) => stamp(x, y, TUFT, { a: th.tuft }));
  mark.fill(0); solid = 1; draw(th, obs); solid = 0;
  if (!bare) audit(map, obs, th);
  return toSvg();
}
const save = (file, svg) => { writeFileSync(file, svg); console.log(`${file.padEnd(58)} ${(svg.length / 1024).toFixed(0)}KB  (gzip ${(gzipSync(svg).length / 1024).toFixed(0)}KB)`); };

const only = process.argv.slice(2);
/** 메뉴 뒤에 까는 풍경판 — 길을 뺀 같은 맵. */
const SCENERY = ['extreme_aggro_shortcut', 'medium_merge', 'medium_multi_s'];
mkdirSync('public/images/maps', { recursive: true }); mkdirSync('public/images/backdrops', { recursive: true });
for (const map of MAPS) {
  if (only.length && !only.includes(map.id)) continue;
  if (!DRAW[map.id]) { console.error(`그리는 법이 없는 맵: ${map.id}`); process.exitCode = 1; continue; }
  save(`public${map.backgroundImage}`, paint(map, false));
  if (SCENERY.includes(map.id)) save(`public/images/backdrops/${map.id}-v2.svg`, paint(map, true));
}
