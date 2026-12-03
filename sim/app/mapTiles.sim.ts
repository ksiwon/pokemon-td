// sim/app/mapTiles.sim.ts
// 맵 칸 규칙 회귀 테스트. 실행: npm run sim:maptiles
//
// 고정하는 계약:
//   1) 테라 칸 후보(spots)는 전부 실제로 포켓몬을 놓을 수 있는 칸이다
//      (길·장애물·입출구 금지 구역 위에 있으면 테라 효과를 받을 방법이 없다 — 2026-12 (12,3)·(3,3) 사고)
//   2) 시설 칸(프렌들리숍·콘테스트 홀)은 길과 장애물 위에 있지 않다
//   3) 장애물 칸은 15×10 판 안에 있다 — 배경 그림이 이 표에서 만들어지므로 표가 기준이다
//   4) 맵마다 배치 가능한 칸이 충분히 남는다(최소 40칸)
import { describe, it, expect } from 'vitest';
import { MAPS, getBuildableTiles, getFacilityTiles } from '../../src/data/maps';
import { obstacleTileSet } from '../../src/data/mapObstacles';

describe('맵 칸 규칙', () => {
  for (const map of MAPS) {
    const buildable = new Set(getBuildableTiles(map).map(t => `${t.x}-${t.y}`));

    it(`${map.id}: 테라 후보 칸은 모두 배치 가능`, () => {
      for (const tera of map.teraTiles ?? []) {
        for (const s of tera.spots) expect(buildable.has(`${s.x}-${s.y}`), `${tera.type} (${s.x},${s.y})`).toBe(true);
      }
    });

    it(`${map.id}: 시설 칸은 길·장애물 위가 아니다`, () => {
      const blocked = obstacleTileSet(map.id);
      const { shopTiles, contestTiles } = getFacilityTiles(map);
      expect(shopTiles.length + contestTiles.length).toBe(2);
      for (const t of [...shopTiles, ...contestTiles]) expect(blocked.has(`${t.x}-${t.y}`), `(${t.x},${t.y})`).toBe(false);
    });

    it(`${map.id}: 장애물 표가 있고 배치 칸이 40칸 이상`, () => {
      expect(obstacleTileSet(map.id).size).toBeGreaterThan(0);
      for (const k of obstacleTileSet(map.id)) {
        const [x, y] = k.split('-').map(Number);
        expect(x >= 0 && x < 15 && y >= 0 && y < 10, k).toBe(true);
      }
      expect(buildable.size).toBeGreaterThanOrEqual(40);
    });
  }
});
