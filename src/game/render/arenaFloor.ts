// src/game/render/arenaFloor.ts
// 1:1 전투판 바닥 — 포켓몬 경기장을 도트로 한 번 그려 둔다(264칸 → 화면에서 2배).
import { G, R, ellipse, ring, hash, line, disc } from './pixel';

const N = 264, CELL = 44, E = 9;

/** mine = 내 진영이 왼쪽인가. 내 쪽은 푸른 기, 상대 쪽은 붉은 기가 돈다. */
export function paintArenaFloor(cv: HTMLCanvasElement, mineLeft: boolean) {
  cv.width = N; cv.height = N;
  const g = cv.getContext('2d') as G;
  // 잔디 — 맵과 같은 민트빛 두 톤 바둑판. 무늬는 바닥과 한 톤 차이로만 두어 포켓몬이 먼저 보이게 한다.
  for (let y = 0; y < N; y += CELL) for (let x = 0; x < N; x += CELL) {
    g.fillStyle = (x / CELL + y / CELL) % 2 ? '#98d6ab' : '#8fcfa3'; g.fillRect(x, y, CELL, CELL);
  }
  for (let i = 0; i < 70; i++) {
    const x = R(20 + hash(i * 3.1) * 222), y = R(20 + hash(i * 7.7) * 222);
    g.fillStyle = '#7fc095'; g.fillRect(x, y, 1, 2); g.fillRect(x + 1, y + 1, 1, 2); g.fillRect(x + 2, y, 1, 2);
  }
  // 진영 빛
  for (const [x, c] of [[0, mineLeft ? '#3a78ff' : '#ff4a3a'], [N / 2, mineLeft ? '#ff4a3a' : '#3a78ff']] as const) {
    g.fillStyle = c;
    for (let i = 0; i < N / 2; i += 2) { const d = x === 0 ? 1 - i / (N / 2) : i / (N / 2); g.globalAlpha = 0.02 + Math.floor(d * 5) * 0.025; g.fillRect(x + i, 0, 2, N); }
  }
  // 석회 줄 — 가장자리·중앙선·몬스터볼 원
  const chalk = (fn: () => void) => { g.globalAlpha = 0.35; g.fillStyle = '#4f8a68'; g.save(); g.translate(0, 1); fn(); g.restore(); g.globalAlpha = 0.85; g.fillStyle = '#f4ffe8'; fn(); g.globalAlpha = 1; };
  const c = N / 2, m = 16;
  chalk(() => {
    g.fillRect(m, m, N - 2 * m, 2); g.fillRect(m, N - m - 2, N - 2 * m, 2); g.fillRect(m, m, 2, N - 2 * m); g.fillRect(N - m - 2, m, 2, N - 2 * m);
    g.fillRect(c - 1, m, 2, c - m - 40); g.fillRect(c - 1, c + 40, 2, c - m - 40);
    ring(g, c, c, 40, 2); ring(g, c, c, 12, 2);
    g.fillRect(c - 40, c - 1, 28, 2); g.fillRect(c + 12, c - 1, 28, 2);
  });
  g.globalAlpha = 0.3; g.fillStyle = '#ffffff'; disc(g, c, c, 8); g.globalAlpha = 1;
  // 돌 테두리 — 벽돌 한 단씩, 안쪽으로 그늘
  g.globalAlpha = 0.3; g.fillStyle = '#10201a'; g.fillRect(E, E, N - 2 * E, 4); g.fillRect(E, E, 3, N - 2 * E); g.globalAlpha = 1;
  g.fillStyle = '#39405a'; g.fillRect(0, 0, N, E); g.fillRect(0, N - E, N, E); g.fillRect(0, 0, E, N); g.fillRect(N - E, 0, E, N);
  for (let i = 0; i < N; i += 12) {
    const t = ['#8a92ac', '#7c849e', '#989fb8'][Math.floor(hash(i) * 3)];
    for (const [x, y, w, h] of [[i + 1, 1, 10, 6], [i + 1, N - 7, 10, 6], [1, i + 1, 6, 10], [N - 7, i + 1, 6, 10]]) {
      g.fillStyle = '#565e7a'; g.fillRect(x, y, w, h); g.fillStyle = t; g.fillRect(x, y, w - 1, h - 1); g.fillStyle = '#c4cae0'; g.fillRect(x, y, w - 1, 1);
    }
  }
  // 네 귀퉁이 등불
  for (const [x, y] of [[8, 8], [N - 9, 8], [8, N - 9], [N - 9, N - 9]]) {
    g.globalAlpha = 0.25; g.fillStyle = '#ffd45a'; disc(g, x, y, 17); disc(g, x, y, 12); g.globalAlpha = 1;
    g.fillStyle = '#14101a'; disc(g, x, y, 8); g.fillStyle = '#b07a28'; disc(g, x, y, 7); g.fillStyle = '#ffd45a'; disc(g, x, y, 5); g.fillStyle = '#fffbe0'; ellipse(g, x - 1, y - 1, 2.4, 2);
    line(g, x - 6, y, x - 4, y, 1);
  }
}
