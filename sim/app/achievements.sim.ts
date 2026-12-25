// sim/app/achievements.sim.ts
// 달성할 수 없던 업적 20종(감사 B06)이 실제 게임 코드로 열리는지. 조건에 못 미치면 안 열리는지도 본다.
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/achievements.sim.ts
import { describe, it, expect, beforeEach } from 'vitest';
import { GameManager } from '../../src/game/GameManager';
import { useGameStore } from '../../src/store/gameStore';
import { achievementService } from '../../src/services/AchievementService';
import { saveService } from '../../src/services/SaveService';
import { MAPS } from '../../src/data/maps';
import { nextMono, newRunLog } from '../../src/game/runLog';
import type { GamePokemon } from '../../src/types/game';

const store = () => useGameStore.getState();
const got = (id: string) => saveService.load().achievements.find(a => a.id === id)?.unlocked === true;
const mon = (i: number, pokemonId: number, types: string[], x: Partial<GamePokemon> = {}) => ({
  id: `t${i}`, pokemonId, basePokemonId: pokemonId, name: `m${i}`, displayName: `m${i}`, level: 10, experience: 0,
  currentHp: 100, maxHp: 100, baseAttack: 50, attack: 50, defense: 50, specialAttack: 50, specialDefense: 50, speed: 50,
  types, position: { x: 32, y: 32 + i * 64 }, equippedMoves: [], rejectedMoves: [], isFainted: false, sprite: '', range: 3, sellValue: 10,
  kills: 0, damageDealt: 0, targetEnemyId: null, ...x,
} as unknown as GamePokemon);

/** 웨이브 하나를 막 끝낸 상태를 만들고 엔진의 정산을 돌린다. */
async function finishWave(patch: object) {
  useGameStore.setState({ currentMap: MAPS[0].id, difficulty: 'easy', isWaveActive: true, isSpawning: false, enemies: [], towers: [mon(0, 25, ['electric'])], lives: 50, money: 500, ...patch } as never);
  await (GameManager.getInstance() as unknown as { checkWaveComplete(): Promise<void> }).checkWaveComplete();
  await new Promise(r => setTimeout(r, 5));
}

describe('업적', () => {
  beforeEach(async () => { store().reset(); saveService.clearSave(); localStorage.clear(); await new Promise(r => setTimeout(r, 5)); });

  it('50웨이브: 스피드런과 무결점이 클리어 처리에 막히지 않는다', async () => {
    await finishWave({ wave: 50, gameTime: 59 * 60_000 });
    expect([got('speed50'), got('perfect50'), store().wave50Clear]).toEqual([true, true, true]);
  });
  it('50웨이브: 60분을 넘기거나 라이프를 잃으면 안 열린다', async () => {
    await finishWave({ wave: 50, gameTime: 61 * 60_000, lives: 49 });
    expect([got('speed50'), got('perfect50')]).toEqual([false, false]);
  });
  it('30웨이브 무손실 · 10웨이브 무기절 · 5웨이브 절약 · 한 웨이브 20처치', async () => {
    await finishWave({ wave: 30 }); await finishWave({ wave: 10 }); await finishWave({ wave: 5, money: 99, combo: 20 });
    expect(['perfect30', 'nolosses', 'nofaint10', 'thrifty', 'combo10', 'combo20'].map(got)).toEqual(Array(6).fill(true));
  });
  it('기절이 있었으면 되살려도 무기절 업적은 안 열린다', async () => {
    useGameStore.setState({ runLog: { ...newRunLog(), faints: 1 } });
    await finishWave({ wave: 10, money: 100, combo: 9 }); await finishWave({ wave: 30 }); await finishWave({ wave: 5, money: 100 });
    expect(['nofaint10', 'nolosses', 'thrifty', 'combo10'].map(got)).toEqual(Array(4).fill(false));
  });
  it('20웨이브: 도구 없이 · 단일 타입', async () => {
    const team = [mon(0, 6, ['fire', 'flying']), mon(1, 59, ['fire'])];
    for (const wave of [18, 19, 20]) await finishWave({ wave, towers: team });
    expect([got('no_item'), got('solo_type')]).toEqual([true, true]);
  });
  it('20웨이브: 도구를 썼거나 앞에서 다른 타입을 섞었으면 안 열린다', async () => {
    await finishWave({ wave: 19, towers: [mon(0, 6, ['fire']), mon(1, 9, ['water'])] });
    useGameStore.setState({ towers: [mon(0, 6, ['fire'], { currentHp: 1 })], money: 500 });
    useGameStore.setState({ heldItemInventory: ['leftovers'] }); store().equipHeldItem('t0', 'leftovers');
    await finishWave({ wave: 20, towers: [mon(0, 6, ['fire'])] });
    expect([got('no_item'), got('solo_type')]).toEqual([false, false]);
  });
  it('시너지 입문 · 최대 시너지 · 최강 전대 · 1세대 전설 셋', async () => {
    const team = [144, 145, 146, 16, 17, 18].map((id, i) => mon(i, id, ['flying'], { level: 50 }));
    useGameStore.setState({ towers: team }); store().updateActiveSynergies();
    await finishWave({ wave: 7, towers: team });
    expect(['synergy_any', 'synergy_lv3', 'max_team', 'legendary_trio'].map(got)).toEqual(Array(4).fill(true));
  });
  it('모든 맵 20웨이브: 마지막 맵까지 채워야 열린다', async () => {
    for (const m of MAPS.slice(0, -1)) await finishWave({ wave: 20, currentMap: m.id });
    expect(got('all_maps')).toBe(false);
    await finishWave({ wave: 20, currentMap: MAPS[MAPS.length - 1].id });
    expect(got('all_maps')).toBe(true);
  });
  it('스타터 셋 · 18타입은 여러 판에 걸쳐 모은다', () => {
    const p = (pokemonId: number, ...types: string[]) => achievementService.onPlaced({ pokemonId, types });
    p(1, 'grass', 'poison'); p(4, 'fire'); expect(got('allstarters')).toBe(false);
    p(7, 'water'); expect(got('allstarters')).toBe(true);
    p(10, 'normal', 'electric', 'ice', 'fighting', 'ground', 'flying', 'psychic', 'bug', 'rock', 'ghost', 'dragon', 'dark', 'steel');
    expect(got('all_types')).toBe(false); p(35, 'fairy'); expect(got('all_types')).toBe(true);
  });
  it('메가진화와 거다이맥스는 도구로 갈린다', async () => {
    useGameStore.setState({ towers: [mon(0, 6, ['fire', 'flying'])] });
    expect(await store().evolvePokemon('t0', 'max_mushroom_6')).toBe(true);
    expect([got('gigamax1'), got('mega1')]).toEqual([true, false]);
    useGameStore.setState({ towers: [mon(0, 9, ['water'])] });
    expect(await store().evolvePokemon('t0', 'mega_stone_blastoisinite')).toBe(true);
    expect(got('mega1')).toBe(true);
  });
  it('단일 타입은 웨이브마다 겹치는 것만 남는다', () => {
    expect(nextMono(null, [{ types: ['fire', 'flying'] }])).toEqual(['fire', 'flying']);
    expect(nextMono(['fire', 'flying'], [{ types: ['flying'] }, { types: ['bug', 'flying'] }])).toEqual(['flying']);
    expect(nextMono(['flying'], [{ types: ['fire'] }])).toEqual([]);
    expect(nextMono(['flying'], [])).toEqual([]);
  });
});
