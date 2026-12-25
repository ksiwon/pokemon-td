// sim/app/runSave.sim.ts
// 「이어하기」 저장 — 웨이브 사이의 판이 값 하나 빠짐없이 돌아오는지 고정한다.
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/runSave.sim.ts
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { RunSaveService, RUN_SAVE_KEY, parseRun, type StoryNav } from '../../src/services/RunSaveService';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { saveService } from '../../src/services/SaveService';
import { MAPS } from '../../src/data/maps';
import type { GamePokemon } from '../../src/types/game';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const tower = {
  id: 'tower-1', pokemonId: 6, basePokemonId: 4, name: 'charizard', displayName: '리자몽', level: 23, experience: 417,
  types: ['fire', 'flying'], position: { x: 96, y: 160 }, currentHp: 51, maxHp: 140, attack: 90, defense: 70,
  specialAttack: 120, specialDefense: 85, speed: 100, range: 3, sellValue: 333, kills: 12, targetPriority: 'strongest',
  equippedMoves: [{ name: 'flamethrower', displayName: '화염방사', power: 90, type: 'fire', currentCooldown: 0.4 }],
  heldItem: 'charcoal', isFainted: false, ability: { name: 'blaze' }, statusEffect: null, workWaves: 3,
} as unknown as GamePokemon;

const settle = () => new Promise(r => setTimeout(r, 20));
const reset = async () => { useGameStore.getState().reset(); await settle(); };

describe('이어하기 저장', () => {
  let storage: MemoryStorage, svc: RunSaveService, off: (() => void) | null;
  beforeEach(async () => {
    await reset(); storage = new MemoryStorage(); svc = new RunSaveService(storage); svc.bindAccount('A'); off = null;
  });
  afterEach(async () => { off?.(); await reset(); });

  const play = (patch: object = {}) => useGameStore.setState({
    currentMap: MAPS[0].id, difficulty: MAPS[0].difficulty, wave: 12, money: 777, lives: 31, gameTime: 456.5, timeOfDay: 'night',
    towers: [tower], heldItemInventory: ['leftovers'], waveEndItemPick: [{ id: 'potion', name: '상처약' }],
    pendingWorkWithdrawIds: ['tower-1'], runLog: { leaks: { 19: { name: '꼬렛', lives: 4 } } },
    isWaveActive: false, isPaused: true, ...patch,
  } as never);

  it('저장하고 비운 뒤 되돌리면 웨이브·골드·라이프·타워·도구·보상 창이 그대로다', async () => {
    off = svc.track('single', null); play(); svc.flush();
    const before = structuredClone(useGameStore.getState().towers);
    await reset();
    expect(useGameStore.getState().towers).toHaveLength(0);
    const run = new RunSaveService(storage); run.bindAccount('A');
    run.restore(run.get('single')!);
    const s = useGameStore.getState();
    expect(s.towers).toEqual(before);
    expect(s).toMatchObject({
      wave: 12, money: 777, lives: 31, gameTime: 456.5, timeOfDay: 'night', heldItemInventory: ['leftovers'],
      pendingWorkWithdrawIds: ['tower-1'], isPaused: true, isWaveActive: false, runLog: { leaks: { 19: { name: '꼬렛', lives: 4 } } },
    });
    expect(s.waveEndItemPick).toEqual([{ id: 'potion', name: '상처약' }]);
  });

  it('보상 창이 없으면 멈추지 않은 채로 돌아온다', async () => {
    off = svc.track('single', null); play({ waveEndItemPick: null }); svc.flush();
    await reset(); svc.restore(svc.get('single')!);
    expect(useGameStore.getState().isPaused).toBe(false);
  });

  it('웨이브 도중에는 직전 상태를 지키고, 흐른 시간만 옮겨 적는다', async () => {
    off = svc.track('single', null); play(); svc.flush();
    useGameStore.setState({ wave: 13, isWaveActive: true });
    useGameStore.setState({ money: 9999, lives: 5, gameTime: 500 });
    off(); off = null;
    expect(svc.get('single')!.state).toMatchObject({ wave: 12, money: 777, lives: 31, gameTime: 500 });
  });

  it('웨이브 도중에 메뉴로 나가도(스토어가 먼저 비워진다) 저장이 남고 시간이 이어진다', async () => {
    off = svc.track('single', null); play(); svc.flush();
    useGameStore.setState({ wave: 13, isWaveActive: true, gameTime: 480 });
    await reset(); off(); off = null;
    expect(svc.get('single')!.state).toMatchObject({ wave: 12, money: 777, gameTime: 480 });
  });

  it('게임 오버면 지운다. 새 판을 열기만 해서는 안 지운다', async () => {
    off = svc.track('single', null); play(); svc.flush(); off();
    await reset();
    off = svc.track('single', null);
    useGameStore.setState({ money: 480 });
    svc.flush();
    expect(svc.get('single')!.state.wave).toBe(12);
    play({ wave: 1 }); useGameStore.setState({ gameOver: true });
    expect(svc.get('single')).toBeNull();
  });

  it('돈을 치르고 아직 안 놓은 포켓몬이 있으면 그 상태는 적지 않는다', () => {
    off = svc.track('single', null); play(); svc.flush();
    useGameStore.setState({ money: 600, pokemonToPlace: { id: 1 } as never }); svc.flush();
    expect(svc.get('single')!.state.money).toBe(777);
  });

  it('싱글과 스토리, 계정과 계정은 서로 섞이지 않는다', () => {
    const nav: StoryNav = { mode: 'story', chapterId: 'chapter_1', chapterNumber: 1, totalWaves: 20, heroPool: [25] };
    off = svc.track('single', null); play(); off();
    off = svc.track('story', nav); play({ wave: 5, storyChapterNumber: 1, storyTotalWaves: 20 }); off(); off = null;
    expect(svc.get('single')!.state.wave).toBe(12);
    expect(svc.get('story')).toMatchObject({ story: nav, state: { wave: 5, storyChapterNumber: 1 } });
    svc.bindAccount('B');
    expect(svc.get('single')).toBeNull();
    svc.bindAccount('A'); svc.clear('single');
    expect(svc.get('single')).toBeNull();
    expect(svc.get('story')).not.toBeNull();
  });

  it('깨졌거나 모르는 저장은 없는 것으로 본다', () => {
    off = svc.track('single', null); play(); svc.flush();
    const raw = storage.getItem(`${RUN_SAVE_KEY}:single::A`)!;
    const bend = (f: (r: any) => void) => { const r = JSON.parse(raw); f(r); return parseRun(JSON.stringify(r), 'single'); };
    expect(parseRun(raw, 'single')).not.toBeNull();
    expect(parseRun(raw.slice(0, 80), 'single')).toBeNull();
    expect(parseRun(raw, 'story')).toBeNull();
    expect(bend(r => { r.v = 99; })).toBeNull();
    expect(bend(r => { r.state.currentMap = 'no_such_map'; })).toBeNull();
    expect(bend(r => { r.state.lives = 0; })).toBeNull();
    expect(bend(r => { r.state.towers[0].maxHp = null; })).toBeNull();
    expect(bend(r => { delete r.state.heldItemInventory; delete r.state.runLog; })!.state).toMatchObject({ heldItemInventory: [], runLog: { leaks: {} } });
  });

  it('한 판에서 번 골드가 이어진다', async () => {
    const add = (n: number) => saveService.updateStats({ totalMoneyEarned: saveService.load().stats.totalMoneyEarned + n });
    add(300);
    off = svc.track('single', null); play(); svc.flush();
    expect(svc.get('single')!.earned).toBe(300);
    await reset();
    expect(GameManager.getInstance().earnedThisRun()).toBe(0);
    svc.restore(svc.get('single')!); add(50);
    expect(GameManager.getInstance().earnedThisRun()).toBe(350);
  });
});
