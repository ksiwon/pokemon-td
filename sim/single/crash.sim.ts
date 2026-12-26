// sim/single/crash.sim.ts — 스토리 난입: 누가 언제 뽑기에 나오고, 뛰어들면 판에서 무슨 일이 일어나는가.
import { describe, it, expect, beforeEach } from 'vitest';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { WaveSystem } from '../../src/game/WaveSystem';
import { AEGIS_STORY_CHAPTERS } from '../../src/data/storyChapters';
import { getBuildableTiles, getMapById } from '../../src/data/maps';
import { CRASH_SECONDS, applyCrash, crashDue, crashPool, crashReady, loadCrashAlly } from '../../src/game/storyCrash';

const s = () => useGameStore.getState(), gm = GameManager.getInstance();
const chapter = (n: number) => AEGIS_STORY_CHAPTERS[n - 1];
const path = [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 900, y: 100 }];
const enemy = (o: object = {}) => ({
  id: 'e', name: 'e', pokemonId: 241, hp: 1e9, maxHp: 1e9, baseAttack: 10, attack: 10, defense: 100, specialAttack: 5, specialDefense: 100, speed: 50,
  position: { ...path[0] }, path, pathIndex: 0, isNamed: false, isBoss: false, reward: 10, moveSpeed: 40, types: ['normal'], sprite: '', range: 80, attackCooldown: 0, livesTaken: 1, ...o,
});
const tower = (o: object = {}) => ({
  id: 't', pokemonId: 214, basePokemonId: 214, name: 't', displayName: 't', level: 40, experience: 0, currentHp: 9e5, maxHp: 1e6, baseAttack: 1, attack: 1, defense: 100,
  specialAttack: 1, specialDefense: 100, speed: 0, types: ['bug'], position: { x: 800, y: 600 }, equippedMoves: [], rejectedMoves: [], sprite: '', range: 3, isFainted: false,
  kills: 0, damageDealt: 0, targetEnemyId: null, ...o,
});
const stage = (n: number, towers = [tower()]) => {
  s().reset(); gm.resetState(); WaveSystem.getInstance().cancelPendingSpawns(); s().setMap(chapter(n).mapId);
  useGameStore.setState({ towers, enemies: [enemy({ id: 'boss', isBoss: true }), enemy()], isWaveActive: true, isSpawning: true, wave: 30, lives: 50, gameSpeed: 1, isPaused: false, storyChapterNumber: n, storyTotalWaves: 30 } as never);
};
const x = (id: string) => s().enemies.find(e => e.id === id)!.position.x;
const run = (sec: number) => { for (let i = 0; i < sec * 60; i++) gm.update(1 / 60); };

describe('난입하는 동료와 뽑기', () => {
  it('처음 만나는 동료는 그 장을 깨기 전까지 뽑기에 없고, 깬 뒤에는 나온다', () => {
    for (const [n, id] of [[3, 677], [5, 223]] as const) {
      const pool = chapter(n).heroPool;
      expect(crashPool(n, pool, false)).toEqual(pool.filter(p => p !== id));
      expect(crashPool(n, pool, true)).toEqual(pool);
    }
    expect(crashPool(7, chapter(7).heroPool, false)).toEqual(chapter(7).heroPool);
    expect(crashPool(1, chapter(1).heroPool, false)).toEqual(chapter(1).heroPool);
  });
  it('난입 대사가 있는 장과 장면이 있는 장이 같다', () => {
    for (const c of AEGIS_STORY_CHAPTERS) expect(crashDue(c.chapterNumber, []), c.id).toBe(!!c.crashDialogue?.length);
  });
  it('그 동료가 이미 판에 있으면 처음 만나는 장면은 나오지 않는다', () => {
    expect(crashDue(3, [{ pokemonId: 678, basePokemonId: 677 }])).toBe(false);
    expect(crashDue(7, [{ pokemonId: 417, basePokemonId: 417 }])).toBe(true);
    expect(crashDue(null, [])).toBe(false);
  });
  it('보스가 길의 3할을 지났거나 체력이 7할 아래면 시작한다', () => {
    const boss = (o: object) => enemy({ isBoss: true, ...o }) as never;
    expect(crashReady(boss({}))).toBe(false);
    expect(crashReady(boss({ position: { x: 360, y: 100 } }))).toBe(true);
    expect(crashReady(boss({ hp: 6e8 }))).toBe(true);
  });
});

describe('난입한 뒤의 판', () => {
  beforeEach(() => { stage(3); });

  it('3장: 보스만 8초 멈추고 그 뒤 다시 걷는다', () => {
    applyCrash(3, null);
    const [b, e] = [x('boss'), x('e')];
    run(CRASH_SECONDS - 0.5);
    expect(x('boss')).toBe(b); expect(x('e')).toBeGreaterThan(e);
    run(1.5);
    expect(x('boss')).toBeGreaterThan(b);
  });
  it('5장: 보스는 걷지만 치지 못한다', () => {
    stage(5, [tower({ position: { x: 130, y: 130 } })]);
    applyCrash(5, null);
    const b = x('boss'), hp = s().towers[0].currentHp;
    useGameStore.setState({ enemies: s().enemies.filter(e => e.isBoss) });
    run(2);
    expect(x('boss')).toBeGreaterThan(b); expect(s().towers[0].currentHp).toBe(hp);
  });
  it('7장: 나와 있는 적이 전부 멈춘다', () => {
    stage(7);
    applyCrash(7, null);
    const at = [x('boss'), x('e')];
    run(CRASH_SECONDS - 0.5);
    expect([x('boss'), x('e')]).toEqual(at);
  });
  it('동료가 팀 평균 레벨로, 놓을 수 있는 빈칸에, 값 없이 선다', async () => {
    const ally = await loadCrashAlly(3);
    expect(ally?.data.id).toBe(677);
    const money = s().money;
    applyCrash(3, ally);
    const a = s().towers.find(t => t.pokemonId === 677)!;
    expect(a.level).toBe(40); expect(a.isFainted).toBe(false); expect(s().money).toBe(money);
    const tile = `${Math.floor(a.position.x / 64)}-${Math.floor(a.position.y / 64)}`;
    expect(getBuildableTiles(getMapById(chapter(3).mapId)).map(t => `${t.x}-${t.y}`)).toContain(tile);
    const boss = s().enemies.find(e => e.isBoss)!.position;
    expect(Math.hypot(a.position.x - boss.x, a.position.y - boss.y), '붙잡힌 보스에게 닿는 자리').toBeLessThanOrEqual(192);
  });
  it('7장에서 이미 데리고 있던 파치리스는 새로 서지 않고 회복한다', async () => {
    stage(7, [tower({ pokemonId: 417, basePokemonId: 417, currentHp: 0, isFainted: true })]);
    applyCrash(7, await loadCrashAlly(7));
    expect(s().towers).toHaveLength(1);
    expect(s().towers[0]).toMatchObject({ isFainted: false, currentHp: 1e6 });
  });
});
