// src/game/render/ambience.ts
// 맵의 공기 — 날리는 잎·나비·반딧불·눈·모래·동굴 먼지·화로 불꽃. 상태 없이 시각에서 바로 자리를 구한다.
// (입자를 쌓아 두지 않으니 탭이 가려졌다 돌아와도 몰아치지 않고, 게임 배속과도 무관하다.)
import { G, R, disc, ellipse, rotPoly, hash, glow } from './pixel';
import type { MapTheme } from './mapThemes';

const W = 960, H = 640;
const LEAF = [-1, 0.1, -0.35, -0.5, 0.45, -0.42, 1.05, 0, 0.4, 0.42, -0.4, 0.45];
const wrap = (v: number, n: number) => ((v % n) + n) % n;

/** 바닥에 깔리는 것(새 그림자) — 유닛보다 먼저. */
export function paintGroundAmbience(g: G, k: number, th: MapTheme, t: number, night: number) {
  if (th.cloud <= 0 || th.weather === 'snow' || night > 0.5) return;
  // 가끔 지나가는 새 그림자 — 18초마다 한 무리
  const cyc = t / 18, n = Math.floor(cyc), p = (cyc - n) * 3.2;
  if (p > 1) return;
  const dir = hash(n) < 0.5 ? 1 : -1, y0 = 80 + hash(n + 5) * 420, flap = Math.sin(t * 9);
  g.globalAlpha = 0.14; g.fillStyle = '#101820';
  for (let i = 0; i < 3; i++) {
    const x = (dir > 0 ? -60 + p * 1100 - i * 34 : W + 60 - p * 1100 + i * 34) * k, y = (y0 + p * 120 + (i % 2 ? 20 : -6) * i) * k;
    const s = 11 * k, f = (0.55 + 0.35 * flap) * s;
    ellipse(g, x, y, s * 0.42, s * 0.2);
    for (let q = 1; q <= s; q++) { const w = Math.max(1, R(3 * k * (1 - q / s))); g.fillRect(R(x - q * 0.35 * dir), R(y - q * f / s), w + 1, 1); g.fillRect(R(x - q * 0.35 * dir), R(y + q * f / s), w + 1, 1); }
  }
  g.globalAlpha = 1;
}

/** 공중에 떠 있는 것 — 유닛 위. */
export function paintAmbience(g: G, k: number, th: MapTheme, t: number, night: number) {
  const px = (x: number, y: number, w: number, h: number) => g.fillRect(R(x * k), R(y * k), w, h);
  // 화로 불꽃·불똥 — 그림 속 화로 위에 산 불꽃을 얹는다
  for (const [i, l] of th.lights.entries()) {
    if (!l.flame) {
      // 수정·룬 — 이따금 별처럼 반짝
      const ph = (t * 0.45 + hash(i * 3)) % 1;
      if (ph < 0.22) {
        const s = Math.sin((ph / 0.22) * Math.PI), n = Math.max(1, R(4 * k * s)), x = R((l.x + (hash(i + Math.floor(t * 0.45 + hash(i * 3))) - 0.5) * 40) * k), y = R((l.y + (hash(i * 7 + Math.floor(t * 0.45)) - 0.5) * 22) * k);
        g.fillStyle = l.color; g.fillRect(x - n, y, n * 2 + 1, 1); g.fillRect(x, y - n, 1, n * 2 + 1); g.fillStyle = '#ffffff'; g.fillRect(x, y, 1, 1);
      }
      continue;
    }
    const f = Math.floor(t * 11 + i * 3), small = l.r < 130;
    for (const [col, z] of [['#c0300a', 1], ['#ff7a1a', 0.76], ['#ffd040', 0.48], ['#fff6c0', 0.24]] as const) {
      g.fillStyle = col;
      const h = (small ? 13 : 20) * k * z;
      for (let q = 0; q < h * (0.85 + 0.3 * hash(f)); q++) {
        const v = q / h, w = Math.max(1, R((small ? 7 : 11) * k * z * Math.sin(Math.min(1, 0.25 + v * 0.9) * Math.PI)));
        g.fillRect(R(l.x * k + Math.sin(v * 4 + f * 0.9) * v * 2.4 - w / 2), R(l.y * k - q), w, 1);
      }
    }
    for (let j = 0; j < 4; j++) {
      const ph = (t * (0.5 + 0.2 * hash(j + i)) + hash(i * 9 + j)) % 1;
      if (ph > 0.85) continue;
      g.fillStyle = ph < 0.4 ? '#ffd040' : '#ff7a1a';
      px(l.x + Math.sin(ph * 7 + j * 2) * 9 + ph * 12, l.y - 12 - ph * 52, ph < 0.3 ? 2 : 1, 1);
    }
  }

  switch (th.weather) {
    case 'forest': case 'garden': case 'beach': {
      const day = 1 - night;
      if (day > 0.05) {
        // 날리는 잎(정원은 꽃잎)
        const n = Math.round(5 * day), cols = th.weather === 'garden' ? ['#ff9ac4', '#ffd0e4', '#ffffff'] : ['#d6f07a', '#8ecf4a', '#f0d060'];
        for (let i = 0; i < n; i++) {
          const v = 26 + hash(i) * 22, x = wrap(hash(i + 40) * W + t * v, W + 80) - 40;
          const y = wrap(hash(i + 80) * H + t * (9 + hash(i + 7) * 9), H + 60) - 30 + Math.sin(t * 1.3 + i * 2) * 14;
          g.fillStyle = cols[i % cols.length];
          rotPoly(g, x * k, y * k, Math.sin(t * 1.8 + i) * 1.4 + i, 3.6 * k, LEAF);
        }
        // 나비
        if (th.weather !== 'beach') for (let i = 0; i < 2; i++) {
          const a = t * 0.16 + i * 2.1, x = W * (0.5 + 0.42 * Math.sin(a * 1.3 + i)) + Math.sin(t * 2.2 + i) * 16, y = H * (0.5 + 0.4 * Math.cos(a + i * 1.7)) + Math.cos(t * 3.1 + i) * 9;
          const open = Math.floor(t * 9 + i) % 2, bx = R(x * k), by = R(y * k);
          g.fillStyle = '#2a2030'; g.fillRect(bx, by - 1, 1, 3);
          g.fillStyle = ['#ffd45a', '#ffffff', '#8ad0ff'][i];
          if (open) { g.fillRect(bx - 2, by - 2, 2, 2); g.fillRect(bx + 1, by - 2, 2, 2); g.fillRect(bx - 1, by, 1, 1); g.fillRect(bx + 1, by, 1, 1); }
          else { g.fillRect(bx - 1, by - 2, 1, 3); g.fillRect(bx + 1, by - 2, 1, 3); }
        }
      }
      if (night > 0.2) {
        // 반딧불
        for (let i = 0; i < 10; i++) {
          const x = hash(i + 11) * W + Math.sin(t * 0.5 + i * 1.7) * 42, y = hash(i + 31) * H + Math.cos(t * 0.37 + i * 2.3) * 30;
          const b = Math.max(0, Math.sin(t * (1 + hash(i)) + i * 2.4)) * night;
          if (b < 0.15) continue;
          glow(g, '#c8ff6a', x * k, y * k, 9 * k, b * 0.8);
          g.globalAlpha = b; g.fillStyle = '#f4ffb0'; g.fillRect(R(x * k), R(y * k), 1, 1); g.globalAlpha = 1;
        }
      }
      break;
    }
    case 'snow': {
      for (let i = 0; i < 44; i++) {
        const z = 0.4 + hash(i + 3) * 0.6, v = 26 + z * 46;
        const x = wrap(hash(i) * W + t * (14 + z * 16) + Math.sin(t * 0.9 + i) * 12, W + 20) - 10, y = wrap(hash(i + 90) * H + t * v, H + 20) - 10;
        // 하얀 눈밭 위에서도 보이게 그늘을 한 칸 붙인다
        const s = z > 0.8 ? 3 : z > 0.55 ? 2 : 1;
        if (s > 1) { g.fillStyle = 'rgba(70,100,150,0.45)'; px(x, y, s, s); }
        g.fillStyle = '#ffffff'; g.fillRect(R(x * k), R(y * k) - (s > 1 ? 1 : 0), s, s);
      }
      break;
    }
    case 'desert': {
      const gust = 0.5 + 0.5 * Math.sin(t * 0.35);
      for (let i = 0; i < 14; i++) {
        const v = 190 + hash(i) * 150, x = wrap(hash(i + 20) * W + t * v, W + 120) - 60, y = hash(i + 50) * H + Math.sin(t * 1.4 + i * 1.3) * 10;
        g.globalAlpha = (0.2 + 0.4 * hash(i + 2)) * (0.45 + 0.55 * gust) * (1 - night * 0.5);
        g.fillStyle = i % 3 ? '#fff0c4' : '#b87a34'; px(x, y, R((8 + hash(i + 9) * 22) * k), 1);
      }
      g.globalAlpha = 1;
      // 굴러가는 회전초
      const p = (t / 21) % 1;
      if (p < 0.45) {
        const q = p / 0.45, x = (-30 + q * 1020) * k, y = (H * (0.2 + 0.6 * hash(Math.floor(t / 21)))) * k - Math.abs(Math.sin(q * 26)) * 13 * k;
        const r = 9 * k; g.fillStyle = 'rgba(60,30,10,0.35)'; ellipse(g, x, (H * (0.2 + 0.6 * hash(Math.floor(t / 21)))) * k + r, r, r * 0.35);
        g.fillStyle = '#6a4420'; disc(g, x, y, r); g.fillStyle = '#b8823c';
        for (let i = 0; i < 9; i++) { const a = i * 0.7 + q * 26; g.fillRect(R(x + Math.cos(a) * r * 0.75), R(y + Math.sin(a) * r * 0.75), 2, 1); g.fillRect(R(x + Math.cos(a * 1.7) * r * 0.35), R(y + Math.sin(a * 1.7) * r * 0.35), 1, 2); }
      }
      break;
    }
    case 'cave': case 'ruins': {
      const col = th.weather === 'ruins' ? ['#c898ff', '#8a5ad0'] : ['#a8d8ff', '#d8b0a0'];
      for (let i = 0; i < 14; i++) {
        const ph = wrap(t * (0.05 + hash(i) * 0.05) + hash(i + 13), 1), x = hash(i + 4) * W + Math.sin(t * 0.6 + i * 2) * 22, y = hash(i + 70) * H - ph * 90;
        const a = Math.sin(ph * Math.PI);
        g.globalAlpha = a * 0.75; g.fillStyle = col[i % 2];
        px(x, y, i % 5 ? 1 : 2, i % 5 ? 1 : 2);
      }
      g.globalAlpha = 1;
      if (th.weather === 'cave') {
        // 천장에서 떨어지는 물방울
        for (let i = 0; i < 4; i++) {
          const ph = (t * 0.28 + i * 0.27) % 1, n = Math.floor(t * 0.28 + i * 0.27), x = (60 + hash(n + i * 11) * 840) * k, y = (80 + hash(n * 3 + i) * 500) * k;
          if (ph < 0.12) { g.fillStyle = '#bfe4ff'; g.fillRect(R(x), R(y - (1 - ph / 0.12) * 70 * k), 1, 3); }
          else if (ph < 0.24) { const q = (ph - 0.12) / 0.12; g.globalAlpha = 1 - q; g.fillStyle = '#bfe4ff'; for (let a = 0; a < 14; a++) g.fillRect(R(x + Math.cos(a * 0.45) * q * 9 * k), R(y + Math.sin(a * 0.45) * q * 4 * k), 1, 1); g.globalAlpha = 1; }
        }
      }
      break;
    }
  }
}
