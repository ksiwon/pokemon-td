// sim/single/statusFx.sim.ts
// 싱글 TD 상태이상 회귀 테스트 — 실행: npx vitest run --config vitest.sim.config.ts sim/single/statusFx.sim.ts
//
// 지키는 것(전부 실제로 있던 문제):
//   1. 명중할 때마다 지속시간을 덮어쓰지 않는다. 예전에는 얼음 기술 타워가 여럿이면 보스도 거의 내내 멈춰 있었다.
//   2. 빙결·잠듦이 풀리면 같은 시간만큼 다시 걸리지 않고, 보스에게는 절반만 간다.
//   3. 화상은 지속 피해 + 적 공격력 절반이다. 예전에는 걸리기만 하고 아무 효과가 없었다.
//   4. 혼란 걸린 적은 걷기만 하고 타워를 공격하지 못한다. 예전에는 아무 효과가 없었다.
//   5. 독(지속 피해)·마비(이동 절반)는 예전 그대로다.

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { WaveSystem } from '../../src/game/WaveSystem';
import { MAPS } from '../../src/data/maps';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import type { Enemy, GamePokemon, Projectile, StatusEffectType } from '../../src/types/game';

const store = () => useGameStore.getState();
const gm = GameManager.getInstance();
/** private 메서드를 직접 부른다 — 상태이상 규칙의 단일 진입점(inflictStatus)과 적의 타격(enemyAttackTower). */
const gmx = gm as unknown as {
  inflictStatus(enemyId: string, type: StatusEffectType): void;
  enemyAttackTower(enemy: Enemy, tower: GamePokemon): void;
  applyDamage(proj: Projectile, enemy: Enemy): void;
};

let seq = 0;
const mkEnemy = (o: Partial<Enemy> = {}): Enemy => ({
  id: `fx-enemy-${seq++}`, name: 'probe', pokemonId: 19,
  hp: 100_000, maxHp: 100_000,
  baseAttack: 200, attack: 200, defense: 100, specialAttack: 100, specialDefense: 100, speed: 50,
  position: { x: 100, y: 100 },
  path: [{ x: 100, y: 100 }, { x: 50_000, y: 100 }], // 끝에 닿지 않을 만큼 긴 직선
  pathIndex: 0, isNamed: false, isBoss: false, reward: 0, moveSpeed: 60,
  types: ['normal'], sprite: '', range: 80, attackCooldown: 0, livesTaken: 1,
  ...o,
});

/** 기술이 없는 타워 — 맞기만 한다(적 HP 를 건드리지 않게). */
const mkTower = (o: Partial<GamePokemon> = {}): GamePokemon => ({
  id: `fx-tower-${seq++}`, pokemonId: 143, basePokemonId: 143, name: 'snorlax', displayName: 'snorlax',
  level: 1, experience: 0, currentHp: 50_000, maxHp: 50_000,
  baseAttack: 100, attack: 100, defense: 100, specialAttack: 100, specialDefense: 100, speed: 30,
  types: ['normal'], position: { x: 160, y: 100 },
  equippedMoves: [], rejectedMoves: [], isFainted: false, sprite: '', range: 3,
  sellValue: 0, kills: 0, damageDealt: 0, targetEnemyId: null,
  ...o,
} as unknown as GamePokemon);

const enemyNow = (id: string) => store().enemies.find(e => e.id === id)!;
const towerNow = (id: string) => store().towers.find(t => t.id === id)!;
/** 게임 시간을 `sec` 만큼 0.1초 스텝으로 흘린다. */
const run = (sec: number) => { for (let i = 0; i < Math.round(sec * 10); i++) gm.update(0.1); };

beforeEach(async () => {
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  setRngSource(mulberry32(11));
  store().reset();
  await vi.advanceTimersByTimeAsync(1); // reset 안의 dynamic import 완료 대기
  for (let i = 0; i < 12; i++) await Promise.resolve();
  gm.resetState();
  WaveSystem.getInstance().cancelPendingSpawns();
  store().setMap(MAPS[0].id);
  // 웨이브 기계(스폰·완료 판정)는 끄고 적·타워 갱신만 돌린다. 라이프는 넉넉히.
  useGameStore.setState({
    gameSpeed: 1, isPaused: false, isWaveActive: false, lives: 100_000,
    enemies: [], towers: [], projectiles: [],
    storyChapterNumber: null, storyEnemyTypes: null,
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  setRngSource(null);
});

describe('F8: 상태이상은 덮어쓰지 않고, 행동불가는 면역 시간을 남긴다', () => {
  it('이미 걸린 적에게는 같은 것도 다른 것도 새로 걸리지 않는다(지속시간 갱신 없음)', () => {
    const e = mkEnemy();
    store().addEnemy(e);

    gmx.inflictStatus(e.id, 'freeze');
    expect(enemyNow(e.id).statusEffect).toMatchObject({ type: 'freeze', duration: 2.0 });

    run(1.0);
    const left = enemyNow(e.id).statusEffect!.duration;
    expect(left).toBeCloseTo(1.0, 5);

    gmx.inflictStatus(e.id, 'freeze');   // 예전: 다시 2.0 으로 덮어썼다
    gmx.inflictStatus(e.id, 'burn');     // 예전: 화상으로 교체됐다
    expect(enemyNow(e.id).statusEffect).toMatchObject({ type: 'freeze' });
    expect(enemyNow(e.id).statusEffect!.duration).toBeCloseTo(left, 9);
  });

  it('실제 명중 경로(투사체)에서도 두 번째 명중이 지속시간을 되돌리지 않는다', () => {
    const e = mkEnemy();
    store().addEnemy(e);
    const proj: Projectile = {
      id: 'fx-proj', from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, current: { x: 100, y: 100 },
      damage: 1, type: 'ice', speed: 0, targetId: e.id, isAOE: false,
      attackPower: 1, damageClass: 'special', attackerTypes: ['ice'],
      effect: { type: 'damage', statusInflict: 'freeze', statusChance: 100 },
    };
    gmx.applyDamage(proj, e);
    expect(enemyNow(e.id).statusEffect).toMatchObject({ type: 'freeze', duration: 2.0 });
    run(1.5);
    gmx.applyDamage(proj, enemyNow(e.id));
    expect(enemyNow(e.id).statusEffect!.duration).toBeCloseTo(0.5, 5);
  });

  it('빙결이 풀리면 같은 시간(2초) 동안 빙결·잠듦에 면역이고, 다른 상태이상은 걸린다', () => {
    const e = mkEnemy();
    store().addEnemy(e);
    gmx.inflictStatus(e.id, 'freeze');
    run(2.1);
    expect(enemyNow(e.id).statusEffect).toBeUndefined();
    expect(enemyNow(e.id).ccImmune).toBeGreaterThan(1.8);

    gmx.inflictStatus(e.id, 'freeze');
    gmx.inflictStatus(e.id, 'sleep');
    expect(enemyNow(e.id).statusEffect).toBeUndefined();

    run(2.1); // 면역 소진
    expect(enemyNow(e.id).ccImmune).toBeUndefined();
    gmx.inflictStatus(e.id, 'sleep');
    expect(enemyNow(e.id).statusEffect).toMatchObject({ type: 'sleep', duration: 2.0 });

    // 면역은 행동불가에만 — 독은 면역 중에도 걸린다
    const p = mkEnemy();
    store().addEnemy(p);
    gmx.inflictStatus(p.id, 'freeze');
    run(2.1);
    expect(enemyNow(p.id).ccImmune).toBeGreaterThan(0);
    gmx.inflictStatus(p.id, 'poison');
    expect(enemyNow(p.id).statusEffect).toMatchObject({ type: 'poison', duration: 5.0, tickDamage: 10 });
    // 면역 시간은 독이 걸려 있는 동안에도 흐른다(독 때문에 면역이 길어지지 않는다)
    run(2.0);
    expect(enemyNow(p.id).statusEffect).toMatchObject({ type: 'poison' });
    expect(enemyNow(p.id).ccImmune).toBeUndefined();
  });

  it('보스에게는 행동불가가 절반(1초)만 가고, 면역도 그만큼이다', () => {
    const boss = mkEnemy({ isBoss: true, isNamed: true, moveSpeed: 40 });
    store().addEnemy(boss);
    gmx.inflictStatus(boss.id, 'freeze');
    expect(enemyNow(boss.id).statusEffect).toMatchObject({ type: 'freeze', duration: 1.0 });
    run(1.1);
    expect(enemyNow(boss.id).statusEffect).toBeUndefined();
    expect(enemyNow(boss.id).ccImmune).toBeGreaterThan(0.8);
    expect(enemyNow(boss.id).ccImmune).toBeLessThanOrEqual(1.0);
  });

  it('얼음 기술을 쉬지 않고 맞혀도 멈춰 있는 시간은 절반을 넘지 않는다(예전: 거의 100%)', () => {
    const frozenShare = (isBoss: boolean) => {
      const e = mkEnemy({ isBoss, moveSpeed: isBoss ? 40 : 60 });
      store().addEnemy(e);
      let frozenSteps = 0;
      const STEPS = 400; // 40초
      for (let i = 0; i < STEPS; i++) {
        gmx.inflictStatus(e.id, 'freeze'); // 매 스텝 명중
        if (enemyNow(e.id).statusEffect?.type === 'freeze') frozenSteps++;
        gm.update(0.1);
      }
      const walked = enemyNow(e.id).position.x - 100;
      useGameStore.setState({ enemies: [] });
      return { share: frozenSteps / STEPS, walked };
    };
    const normal = frozenShare(false);
    const boss = frozenShare(true);
    expect(normal.share).toBeLessThanOrEqual(0.55);
    expect(boss.share).toBeLessThanOrEqual(0.55);
    // 실제로 걸어 나갔다(예전에는 제자리였다): 40초 × 속도 × (1 − 멈춘 비율)
    expect(normal.walked).toBeGreaterThan(40 * 60 * 0.4);
    expect(boss.walked).toBeGreaterThan(40 * 40 * 0.4);
  });
});

describe('F8: 화상·혼란에 효과가 생겼다', () => {
  it('화상 = 독과 같은 지속 피해(초당 10) + 적 공격력 절반', () => {
    const e = mkEnemy({ hp: 1000, maxHp: 1000 });
    store().addEnemy(e);
    gmx.inflictStatus(e.id, 'burn');
    expect(enemyNow(e.id).statusEffect).toMatchObject({ type: 'burn', duration: 5.0, tickDamage: 10 });
    run(2.0);
    expect(enemyNow(e.id).hp).toBeCloseTo(1000 - 20, 5);
    run(4.0); // 5초에서 끝난다 — 총 약 50
    expect(enemyNow(e.id).statusEffect).toBeUndefined();
    expect(1000 - enemyNow(e.id).hp).toBeGreaterThan(45);
    expect(1000 - enemyNow(e.id).hp).toBeLessThanOrEqual(50 + 1e-6);

    // 공격력: 같은 난수로 한 대씩 때려 타워가 잃은 HP 를 비교한다.
    const hitFor = (burned: boolean): number => {
      const t = mkTower();
      const a = mkEnemy(burned ? { statusEffect: { type: 'burn', duration: 5, tickDamage: 10 } } : {});
      useGameStore.setState({ towers: [t], enemies: [a] });
      setRngSource(mulberry32(99));
      gmx.enemyAttackTower(a, t);
      return t.maxHp - towerNow(t.id).currentHp;
    };
    const plain = hitFor(false);
    const burned = hitFor(true);
    expect(plain).toBeGreaterThan(10);
    expect(burned).toBeLessThan(plain);
    expect(burned / plain).toBeGreaterThan(0.4);
    expect(burned / plain).toBeLessThan(0.6);
  });

  it('혼란 걸린 적은 걷기는 하지만 타워를 때리지 못한다', () => {
    const lostHp = (confused: boolean) => {
      const t = mkTower();
      const e = mkEnemy();
      useGameStore.setState({ towers: [t], enemies: [e] });
      if (confused) gmx.inflictStatus(e.id, 'confusion');
      run(1.5); // 사거리(160px) 안에 있는 동안
      const out = { lost: t.maxHp - towerNow(t.id).currentHp, walked: enemyNow(e.id).position.x - 100 };
      useGameStore.setState({ towers: [], enemies: [] });
      return out;
    };
    const plain = lostHp(false);
    const confused = lostHp(true);
    expect(plain.lost).toBeGreaterThan(0);       // 대조군: 평소에는 때린다
    expect(confused.lost).toBe(0);
    expect(confused.walked).toBeCloseTo(plain.walked, 5); // 이동은 그대로
    expect(confused.walked).toBeGreaterThan(80);
  });

  it('혼란이 풀리면 다시 때린다', () => {
    const t = mkTower({ position: { x: 100 + 60 * 5 + 40, y: 100 } }); // 5초 뒤 적이 지나갈 자리
    const e = mkEnemy();
    useGameStore.setState({ towers: [t], enemies: [e] });
    gmx.inflictStatus(e.id, 'confusion');
    run(4.8); // 혼란(5초)이 아직 남아 있다 — 사거리 안이어도 때리지 못한다
    expect(enemyNow(e.id).statusEffect).toMatchObject({ type: 'confusion' });
    expect(towerNow(t.id).currentHp).toBe(t.maxHp);
    run(1.0);
    expect(enemyNow(e.id).statusEffect).toBeUndefined();
    expect(towerNow(t.id).currentHp).toBeLessThan(t.maxHp);
  });
});

describe('F8: 독·마비는 예전 그대로', () => {
  it('독은 초당 10, 5초', () => {
    const e = mkEnemy({ hp: 1000, maxHp: 1000 });
    store().addEnemy(e);
    gmx.inflictStatus(e.id, 'poison');
    run(3.0);
    expect(enemyNow(e.id).hp).toBeCloseTo(970, 5);
  });

  it('마비는 이동속도 절반, 타워 공격은 그대로', () => {
    const walked = (paralyzed: boolean) => {
      const e = mkEnemy();
      useGameStore.setState({ towers: [], enemies: [e] });
      if (paralyzed) gmx.inflictStatus(e.id, 'paralysis');
      run(2.0);
      const d = enemyNow(e.id).position.x - 100;
      useGameStore.setState({ enemies: [] });
      return d;
    };
    const plain = walked(false);
    const para = walked(true);
    expect(plain).toBeCloseTo(120, 3);
    expect(para).toBeCloseTo(60, 3);
  });
});
