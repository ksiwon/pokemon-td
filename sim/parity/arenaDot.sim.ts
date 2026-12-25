// sim/parity/arenaDot.sim.ts — 아레나 화상·독이 최대 체력과 상관없이 같은 비율로 들어가는가(감사 2026-12-25 B04).
// 예전엔 1/30초마다 max(1, floor(…))로 깎아, 체력 100은 3.3초 만에 쓰러지고 체력 700은 의도의 2/3만 받았다.
import { describe, it, expect } from 'vitest';
import { Unit, simulateTick, FPS, STATUS_SECONDS, DOT_PER_SECOND } from '../../src/game/arenaSim';
import { mulberry32 } from '../../src/utils/rng';

const mk = (id: string, team: 'my' | 'opp', x: number, maxHp: number, extra: Partial<Unit> = {}): Unit => ({
  id, team, x, y: 0, hp: maxHp, maxHp, atkCd: 1e9, fainted: false, isAtk: false, isHit: false,
  detail: { pokemonId: 1, name: id, level: 20, types: ['normal'], attack: 1, defense: 100, specialAttack: 1, specialDefense: 100, speed: 0, equippedMoves: [] },
  ...extra,
} as unknown as Unit);

const lost = (maxHp: number, type: 'burn' | 'poison'): number => {
  const turns = STATUS_SECONDS[type] * FPS;
  let us = [mk('my-0', 'my', 0, maxHp, { statusEffect: { type, turnsLeft: turns } }), mk('op-0', 'opp', 9999, 1e6)];
  const rng = mulberry32(1);
  for (let i = 0; i < turns; i++) us = simulateTick(us, 'L', rng, 1).units;
  return maxHp - us.find(u => u.id === 'my-0')!.hp;
};

describe('아레나 지속 피해', () => {
  for (const type of ['burn', 'poison'] as const) {
    it(`${type}: 최대 체력 20~5000에서 의도한 비율 그대로`, () => {
      const want = DOT_PER_SECOND[type]! * STATUS_SECONDS[type];
      const row: string[] = [];
      for (const hp of [20, 45, 100, 150, 240, 479, 480, 700, 1000, 2500, 5000]) {
        const got = lost(hp, type);
        row.push(`${hp}: ${(got / hp * 100).toFixed(0)}%`);
        expect(Number.isInteger(got)).toBe(true);
        expect(Math.abs(got - hp * want), `${type} maxHp=${hp}`).toBeLessThanOrEqual(1);
      }
      console.log(`[dot] ${type} 의도 ${(want * 100).toFixed(0)}% → ${row.join(' · ')}`);
    });
  }
});
