// sim/single/spawn.sim.ts
// 적 스폰 회귀 테스트 — 실행: npx vitest run --config vitest.sim.config.ts sim/single/spawn.sim.ts
//
// 지키는 것 세 가지(전부 실제로 있던 문제):
//   1. 스폰은 네트워크를 타지 않는다. 예전에는 스폰마다 PokeAPI 를 불렀고, 실패하면 웨이브 배율이 빠진
//      약한 대체 적이 나왔다 — 로딩 뒤에 pokeapi.co 만 막으면 후반 웨이브가 공짜였다.
//   2. 스폰 간격은 게임 시간이다. 예전에는 실시간 타이머라 5배속에서 적 간격이 5배로 벌어졌고,
//      일시정지 중에도 적이 나왔다.
//   3. 스폰을 중간에 취소하고 새 웨이브를 시작해도 그 웨이브가 정상적으로 끝난다(예전: 카운터가 음수로
//      내려가 isSpawning 이 고착될 수 있었다).

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import axios from 'axios';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { WaveSystem } from '../../src/game/WaveSystem';
import { getEnemyBaseStats, ENEMY_TABLE_SIZE, ENEMY_FORM_IDS } from '../../src/game/enemyStatTable';
import { EVOLUTION_CHAINS, MEGA_EVOLUTIONS, GIGANTAMAX_FORMS, FUSION_DATA } from '../../src/data/evolution';
import { MAPS } from '../../src/data/maps';
import { pokeAPI } from '../../src/api/pokeapi';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import statTotals from '../../src/data/pokemonStats.json';

const store = () => useGameStore.getState();
const gm = GameManager.getInstance();
const ws = WaveSystem.getInstance();

const singlePathMap = MAPS.find(m => m.paths.length === 1)!;
const expertMap = MAPS.find(m => m.difficulty === 'expert')!;
/** WaveSystem.DIFFICULTY_MULTIPLIERS 와 같은 값 — 표가 바뀌면 이 테스트가 먼저 알려 준다. */
const DIFF_MULT: Record<string, number> = { easiest: 0.4, easy: 0.55, medium: 0.7, hard: 0.85, expert: 0.85 };

async function freshGame(mapId: string) {
  store().reset();
  await vi.advanceTimersByTimeAsync(1); // reset 안의 dynamic import 완료 대기
  for (let i = 0; i < 12; i++) await Promise.resolve();
  gm.resetState();
  ws.cancelPendingSpawns();
  store().setMap(mapId);
  useGameStore.setState({ gameSpeed: 1, isPaused: false, storyChapterNumber: null, storyEnemyTypes: null });
}

/** 타워 없이 웨이브만 굴린다. 라이프는 넉넉히 줘서 게임오버로 끊기지 않게 한다. */
function beginWave(wave: number) {
  useGameStore.setState({ wave, isWaveActive: true, isPaused: false, lives: 100000, enemies: [] });
  ws.startWave(wave);
}

beforeEach(() => {
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  setRngSource(mulberry32(7));
});
afterEach(() => {
  ws.cancelPendingSpawns();
  vi.restoreAllMocks();
  vi.useRealTimers();
  setRngSource(null);
});

describe('F1: 적 스폰은 네트워크 없이, 폴백에도 웨이브 배율', () => {
  it('스탯표가 1025종을 전부 담고, 종 선택에 쓰는 합계표와 어긋나지 않는다', () => {
    expect(ENEMY_TABLE_SIZE).toBe(1025);
    for (const s of statTotals as Array<{ id: number; statTotal: number; types: string[] }>) {
      const row = getEnemyBaseStats(s.id)!;
      const sum = row.hp + row.attack + row.defense + row.specialAttack + row.specialDefense + row.speed;
      expect(sum, `#${s.id} 종족값 합`).toBe(s.statTotal);
      expect(row.types, `#${s.id} 타입`).toEqual(s.types);
    }
    expect(getEnemyBaseStats(0)).toBeNull();
    expect(getEnemyBaseStats(1026)).toBeNull();
    expect(getEnemyBaseStats(25)).toMatchObject({ name: 'pikachu', hp: 35, speed: 90, types: ['electric'] });
  });

  it('게임 데이터가 가리키는 폼(메가·거다이맥스·합체)도 전부 표에 있고, 폼이 뽑혀도 대체 적이 아니다', async () => {
    // 적의 종은 pokeAPI 스탯 캐시에서 뽑는데, 거기에는 플레이어·AI 가 진화시켜 불러온 10000번대 폼도 쌓인다.
    // 표에 1~1025 만 있던 동안에는 그 폼이 뽑힐 때마다 이름·그림 없는 대체 적이 나왔다(밸런스 시뮬 한 번에 수백 번).
    const referenced = new Set<number>();
    for (const e of EVOLUTION_CHAINS) referenced.add(e.to);
    for (const e of MEGA_EVOLUTIONS) referenced.add(e.to);
    for (const e of GIGANTAMAX_FORMS) referenced.add(e.to);
    for (const e of FUSION_DATA) referenced.add(e.result);
    const forms = [...referenced].filter(id => id > ENEMY_TABLE_SIZE);
    expect(forms.length).toBeGreaterThan(50);
    for (const id of forms) expect(getEnemyBaseStats(id), `폼 #${id}`).not.toBeNull();
    expect([...ENEMY_FORM_IDS].sort((x, y) => x - y)).toEqual(forms.sort((x, y) => x - y));
    expect(getEnemyBaseStats(10045)).toMatchObject({ name: 'ampharos-mega', types: ['electric', 'dragon'] });

    await freshGame(expertMap.id);
    vi.spyOn(pokeAPI, 'getEnemyPokemonIdByStatRange').mockReturnValue(10045);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    beginWave(50);
    gm.update(0.1);
    const e = store().enemies[0];
    expect(e.pokemonId).toBe(10045);
    expect(e.name).toBe('ampharos-mega');
    expect(e.sprite).toContain('/10045.png');
    expect(e.maxHp).toBeCloseTo(90 * Math.pow(1.07, 49) * DIFF_MULT[expertMap.difficulty], 6);
    expect(warn).not.toHaveBeenCalled();
  });

  it('네트워크가 전부 끊겨도 w50 expert 의 적은 표 × 1.07^49 × 난이도 배율 그대로다', async () => {
    await freshGame(expertMap.id);
    const net = vi.spyOn(axios, 'get').mockRejectedValue(new Error('offline'));
    const getPokemon = vi.spyOn(pokeAPI, 'getPokemon');

    beginWave(50);
    for (let i = 0; i < 40 && store().enemies.length < 5; i++) gm.update(0.1);

    const enemies = store().enemies;
    expect(enemies.length).toBeGreaterThanOrEqual(5);
    expect(net).not.toHaveBeenCalled();
    expect(getPokemon).not.toHaveBeenCalled();

    const waveMult = Math.pow(1.07, 49) * DIFF_MULT[expertMap.difficulty];
    for (const e of enemies) {
      expect(e.pokemonId, '대체 적이 아니다').toBeGreaterThan(0);
      const base = getEnemyBaseStats(e.pokemonId)!;
      expect(e.name).toBe(base.name);
      expect(e.maxHp).toBeCloseTo(base.hp * waveMult, 6);
      expect(e.attack).toBeCloseTo(base.attack * waveMult, 6);
      expect(e.defense).toBeCloseTo(base.defense * waveMult, 6);
      expect(e.specialDefense).toBeCloseTo(base.specialDefense * waveMult, 6);
      expect(e.types).toEqual(base.types);
      expect(e.sprite).toContain(`/${e.pokemonId}.png`);
    }
  });

  it('표에 없는 종이 뽑혀도 대체 적은 같은 웨이브의 정상 적만큼 단단하다(예전: HP 650 고정식)', async () => {
    await freshGame(expertMap.id);
    vi.spyOn(pokeAPI, 'getEnemyPokemonIdByStatRange').mockReturnValue(99999);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    beginWave(50);
    gm.update(0.1);
    const fallback = store().enemies[0];
    expect(fallback.pokemonId).toBe(0);

    // 같은 웨이브에 실제로 나올 수 있는 종(종족값 합 550~660)의 HP 범위
    const waveMult = Math.pow(1.07, 49) * DIFF_MULT[expertMap.difficulty];
    const pool = (statTotals as Array<{ id: number; statTotal: number }>)
      .filter(s => s.statTotal >= 550 && s.statTotal <= 660)
      .map(s => getEnemyBaseStats(s.id)!);
    const hpLo = Math.min(...pool.map(p => p.hp)) * waveMult;
    const hpHi = Math.max(...pool.map(p => p.hp)) * waveMult;
    expect(fallback.maxHp).toBeGreaterThanOrEqual(hpLo);
    expect(fallback.maxHp).toBeLessThanOrEqual(hpHi);
    // 예전 대체 적: (50 + 12×50) × 1.0 = 650, 방어 5 + 50 = 55
    expect(fallback.maxHp).toBeGreaterThan(650 * 3);
    expect(fallback.defense).toBeGreaterThan(55 * 10);
  });
});

describe('F2: 스폰 스케줄과 플레이 시계는 게임 시간', () => {
  /** 게임 시간 `gameSec` 만큼 흘린 뒤의 적 수와, 선두 두 마리의 간격(px). */
  async function runFor(speed: number, gameSec: number) {
    await freshGame(singlePathMap.id);
    useGameStore.setState({ gameSpeed: speed });
    beginWave(1);
    // 한 스텝의 게임 시간이 0.1초가 되게 실시간 dt 를 잡는다(배속이 달라도 같은 게임 시간 격자).
    const dt = 0.1 / speed;
    const steps = Math.round(gameSec / 0.1);
    for (let i = 0; i < steps; i++) gm.update(dt);
    const es = store().enemies;
    // 둘째·셋째 사이를 잰다. 첫 스폰(0초)은 첫 프레임에 처리되므로 한 프레임만큼 늦게 출발한다
    // (예전 타이머 스폰도 같았다) — 첫 간격만 그 프레임 몫이 빠진다.
    const gap = es.length >= 3
      ? Math.hypot(es[1].position.x - es[2].position.x, es[1].position.y - es[2].position.y)
      : NaN;
    return { count: es.length, gap, gameTime: store().gameTime };
  }

  it('배속이 달라도 같은 게임 시간에 같은 수의 적이 같은 간격으로 나온다', async () => {
    const x1 = await runFor(1, 2.0);
    const x5 = await runFor(5, 2.0);
    // 0, 0.8, 1.6초 → 3마리
    expect(x1.count).toBe(3);
    expect(x5.count).toBe(3);
    // 일반 적 이동속도 60px/s × 0.8초 = 48px (예전 5배속: 240px)
    expect(x1.gap).toBeCloseTo(48, 3);
    expect(x5.gap).toBeCloseTo(48, 3);
  });

  it('플레이 시계는 게임 시간으로, 웨이브가 도는 동안에만 흐른다', async () => {
    const x1 = await runFor(1, 2.0);
    const x5 = await runFor(5, 2.0);
    expect(x1.gameTime).toBeCloseTo(2000, 3);
    expect(x5.gameTime).toBeCloseTo(2000, 3);

    await freshGame(singlePathMap.id);
    useGameStore.setState({ isWaveActive: false });
    for (let i = 0; i < 50; i++) gm.update(0.1);
    expect(store().gameTime).toBe(0);
  });

  it('일시정지·보류 중에는 실시간이 아무리 흘러도 적이 나오지 않는다', async () => {
    await freshGame(singlePathMap.id);
    beginWave(1);
    gm.update(0.1);
    expect(store().enemies.length).toBe(1);

    useGameStore.setState({ isPaused: true });
    await vi.advanceTimersByTimeAsync(30_000);
    for (let i = 0; i < 100; i++) gm.update(0.1);
    expect(store().enemies.length).toBe(1);

    useGameStore.setState({ isPaused: false });
    gm.setHold('test', true);
    await vi.advanceTimersByTimeAsync(30_000);
    for (let i = 0; i < 100; i++) gm.update(0.1);
    expect(store().enemies.length).toBe(1);
    expect(gm.isHeld()).toBe(true);

    gm.setHold('test', false);
    for (let i = 0; i < 8; i++) gm.update(0.1); // 0.9초 → 두 번째(0.8초) 스폰
    expect(store().enemies.length).toBe(2);
  });

  it('보스는 마지막 일반 적 뒤 간격 + 2초(게임 시간)에 나오고, 그 0.5초 뒤에 스폰이 끝난다', async () => {
    await freshGame(singlePathMap.id);
    beginWave(3); // 9마리 + 보스
    const count = Math.floor(5 + 3 * 1.5);
    const bossAt = count * 0.8 + 2.0;
    let t = 0;
    let bossSeenAt = -1;
    let spawnEndAt = -1;
    while (t < bossAt + 2 && spawnEndAt < 0) {
      gm.update(0.1);
      t = Math.round((t + 0.1) * 10) / 10;
      if (bossSeenAt < 0 && store().enemies.some(e => e.isBoss)) bossSeenAt = t;
      if (!store().isSpawning) spawnEndAt = t;
    }
    expect(bossSeenAt).toBeCloseTo(bossAt, 5);
    expect(ws.isBossSpawnPending).toBe(false);
    expect(spawnEndAt).toBeCloseTo(bossAt + 0.5, 5);
    expect(ws.hasPendingSpawns).toBe(false);
  });
});

describe('F3: 스폰 취소 뒤에도 다음 웨이브가 끝난다', () => {
  it('웨이브 도중 취소 → 새 웨이브 시작 → 스케줄이 끝나면 isSpawning 이 내려간다', async () => {
    await freshGame(singlePathMap.id);
    beginWave(2);
    gm.update(0.1);
    expect(ws.hasPendingSpawns).toBe(true);

    // 게임에서 나갔다가(취소) 곧바로 새 게임 첫 웨이브
    ws.cancelPendingSpawns();
    expect(ws.hasPendingSpawns).toBe(false);
    await freshGame(singlePathMap.id);
    beginWave(1);
    expect(store().isSpawning).toBe(true);

    const count = Math.floor(5 + 1.5);
    for (let i = 0; i < 80 && store().isSpawning; i++) gm.update(0.1);
    expect(store().isSpawning).toBe(false);
    expect(ws.hasPendingSpawns).toBe(false);
    // 취소한 웨이브의 적이 새 게임에 섞여 들어오지 않았다
    expect(store().enemies.length).toBeLessThanOrEqual(count);
  });
});
