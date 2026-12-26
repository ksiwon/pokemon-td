// sim/single/effects.sim.ts
// 화면에 적힌 효과(시너지·테라·도구·특성·상태이상)가 싱글 엔진에서 정말 그 배율로 들어가는지 잰다.
// 이동하지 않는 허수아비 적 하나를 세워 진짜 GameManager 를 60초 돌리고, 효과를 켠 것과 끈 것의 비율을 본다.
// 실행: npx vitest run --config vitest.sim.config.ts sim/single/effects.sim.ts

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { WaveSystem } from '../../src/game/WaveSystem';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import { calculateActiveSynergies } from '../../src/utils/synergyManager';

const s = () => useGameStore.getState();
const gm = GameManager.getInstance();

const move = (o: object = {}) => ({ name: 'm', displayName: 'm', type: 'normal', power: 100, accuracy: 100, damageClass: 'physical', effect: {}, cooldown: 2, currentCooldown: 0, isAOE: false, manualCast: false, ...o });
const tower = (o: any = {}) => ({
  id: 't', pokemonId: 9001, basePokemonId: 9001, name: 't', displayName: 't', level: 50, experience: 0, currentHp: 1e6, maxHp: 1e6,
  baseAttack: 1000, attack: 1000, defense: 1000, specialAttack: 1000, specialDefense: 1000, speed: 150, types: ['fire'], position: { x: 300, y: 300 },
  equippedMoves: [move()], rejectedMoves: [], sprite: '', range: 3, attackCooldown: 0, isFainted: false, kills: 0, damageDealt: 0, targetEnemyId: null, ...o,
});
const enemy = (o: any = {}) => ({
  id: 'e', name: 'e', pokemonId: 9002, hp: 1e12, maxHp: 1e12, baseAttack: 1000, attack: 1000, defense: 1000, specialAttack: 1000, specialDefense: 1000, speed: 50,
  position: { x: 360, y: 300 }, path: [{ x: 360, y: 300 }, { x: 900, y: 300 }], pathIndex: 0, isNamed: false, isBoss: false, reward: 10, moveSpeed: 0,
  types: ['normal'], sprite: '', range: 80, attackCooldown: 0, livesTaken: 1, ...o,
});
/** 60초 전투 → 준 피해 합, 받은 피해 합 */
function fight(t: any = {}, e: any = {}, allies: any[] = [], sec = 60) {
  setRngSource(mulberry32(5)); s().reset(); gm.resetState(); WaveSystem.getInstance().cancelPendingSpawns(); s().setMap('easiest_straight');
  const me = tower(t);
  useGameStore.setState({ towers: [me, ...allies.map((a, i) => tower({ id: `a${i}`, position: { x: 900, y: 600 }, ...a }))] as any, enemies: [enemy(e)] as any, isWaveActive: true, isSpawning: true, wave: 1, lives: 50, gameSpeed: 1, isPaused: false });
  useGameStore.setState({ activeSynergies: calculateActiveSynergies(s().towers) });
  let healed = 0; const start = me.currentHp;
  for (let i = 0; i < sec * 60; i++) gm.update(1 / 60);
  const f = s().towers.find(x => x.id === 't')!;
  return { dealt: f.damageDealt, taken: start - f.currentHp + healed, hp: f.currentHp, enemy: s().enemies[0], status: s().enemies[0]?.statusEffect };
}
const rows: [string, number, number][] = [];
const near = (name: string, got: number, want: number, tol = 0.04) => { rows.push([name, got, want]); expect.soft(got, name).toBeGreaterThan(want * (1 - tol)); expect.soft(got, name).toBeLessThan(want * (1 + tol)); };

beforeEach(() => { vi.useFakeTimers({ now: 1_760_000_000_000 }); });
afterEach(() => { vi.useRealTimers(); setRngSource(null); });

describe('적힌 효과 = 실제 효과 (싱글 엔진)', () => {
  it('시너지 배율', () => {
    // 세대가 겹치지 않게 큰 도감번호를 쓰면 세대 함수가 기본값을 줄 수 있어, 기준도 같은 팀 크기로 잡는다.
    const ids = [6, 157, 257, 392, 500, 655]; // 1~6세대 하나씩 → 세대 시너지 없음
    const team = (n: number, type: string) => ids.slice(1).map((pokemonId, i) => ({ pokemonId, types: [i < n - 1 ? type : ['water', 'grass', 'electric', 'ice', 'rock'][i]] }));
    const base = fight({ pokemonId: 6 }, {}, team(1, 'fire'));
    for (const [n, m] of [[2, 1.1], [3, 1.1], [4, 1.3], [6, 1.3]] as const) { const r = fight({ pokemonId: 6 }, {}, team(n, 'fire')); near(`불꽃 ${n}마리 공격`, r.dealt / base.dealt, m); near(`불꽃 ${n}마리 받는 피해`, r.taken / base.taken, 1 / m); }
    const gen = (n: number) => fight({ pokemonId: 6 }, {}, [9, 26, 59, 65, 68].map((pokemonId, i) => ({ pokemonId: i < n - 1 ? pokemonId : ids[i + 1], types: [['water', 'grass', 'electric', 'ice', 'rock'][i]] })));
    for (const [n, m] of [[2, 1.1], [4, 1.2], [6, 1.3]] as const) near(`1세대 ${n}마리 공격`, gen(n).dealt / base.dealt, m);
    const weak = { types: ['water'] };
    near('불꽃 6마리, 물 공격 받는 피해', fight({ pokemonId: 6 }, weak, team(6, 'fire')).taken / fight({ pokemonId: 6 }, weak, team(4, 'fire')).taken, 0.5);
  });
  it('자속·테라·상성·광역', () => {
    const b = fight().dealt;
    near('자속 1.5', fight({ types: ['normal'] }).dealt / b, 1.5);
    near('테라(원래 타입과 같음) 2.0', fight({ types: ['normal'], teraType: 'normal' }).dealt / b, 2);
    near('테라(다른 타입) 1.5', fight({ teraType: 'normal' }).dealt / b, 1.5);
    near('상성 2배', fight({ equippedMoves: [move({ type: 'fighting' })] }).dealt / b, 2);
    near('테라 방어 상성(격투 공격 → 고스트 테라는 0.25~0.5)', fight({ teraType: 'steel' }).taken / fight({ types: ['fire'] }).taken, 0.5, 0.05);
  });
  it('스피드 → 공격 횟수', () => {
    const at = (speed: number, ability?: any) => fight({ speed, ability }).dealt;
    near('스피드 150 ÷ 0', at(150) / at(0), 2, 0.06); near('스피드 240 ÷ 0', at(240) / at(0), 5, 0.12);
    near('특성 속도 1.5 (스피드 100)', at(100, { effect: 'speed', value: 1.5 }) / at(100), (1 - 100 / 300) / (1 - 150 / 300), 0.06);
  });
  it('지닌 도구', () => {
    const b = fight().dealt;
    near('생명의구슬(적이 치지 않을 때)', fight({ heldItem: 'life-orb' }, { attackCooldown: 1e9 }).dealt / b, 1.12);
    const orbUnderFire = fight({ heldItem: 'life-orb' }).dealt / b; rows.push(['생명의구슬(적이 치는 60초)', orbUnderFire, 1.12]); expect(orbUnderFire, '맞는 자리에서도 도구를 낀 쪽이 손해가 아니다').toBeGreaterThanOrEqual(1); near('힘의머리띠', fight({ heldItem: 'muscle-band' }).dealt / b, 1.06);
    near('박식안경(물리엔 무효)', fight({ heldItem: 'wise-glasses' }).dealt / b, 1); near('달인의띠(상성 유리)', fight({ heldItem: 'expert-belt', equippedMoves: [move({ type: 'fighting' })] }).dealt / b, 2.2);
    near('초점렌즈', fight({ heldItem: 'scope-lens', speed: 290 }, {}, [], 600).dealt / fight({ speed: 290 }, {}, [], 600).dealt, (1 + 0.5 * (1 / 24 + 0.08)) / (1 + 0.5 / 24), 0.02);
    const big = { attack: 1e5 }; // 피해가 작으면 소수점 버림이 비율을 흔든다
    const hurt = { currentHp: 5e5, ...big }, still = { attack: 1e-9, range: 0, moveSpeed: 0, attackCooldown: 1e9 };
    const heal = (heldItem?: string, x: any = {}) => fight({ ...hurt, heldItem, ...x }, still);
    near('조개껍질방울 흡혈 8%', (heal('shell-bell', { speed: 0 }).hp - 5e5) / heal('shell-bell', { speed: 0 }).dealt, 0.08, 0.05);
    near('먹다남은음식 초당 2%', (fight({ ...hurt, heldItem: 'leftovers' }, still, [], 20).hp - 5e5) / 1e6 / 20, 0.02, 0.05);
    const orb = fight({ heldItem: 'life-orb', speed: 0 }, still, [], 21); near('생명의구슬 공격당 HP 1%', (1e6 - orb.hp) / 1e6 / 0.01, 11, 0.1);
  });
  it('특성', () => {
    const b = fight(), long = (ability?: any) => fight({ speed: 290, ability }, {}, [], 600).dealt;
    near('급소 특성 ×2', long({ effect: 'crit', value: 2 }) / long(), (1 + 0.5 * 2 / 24) / (1 + 0.5 / 24), 0.02);
    near('방어 특성 0.75', fight({ ability: { effect: 'tank', value: 0.75 } }, { attack: 2e4 }).taken / fight({}, { attack: 2e4 }).taken, 0.75);
    const aoe = { equippedMoves: [move({ isAOE: true, aoeRadius: 100 })] }; near('광역 특성 1.2', fight({ ...aoe, ability: { effect: 'aoe', value: 1.2 } }).dealt / fight(aoe).dealt, 1.2);
    const still = { attackCooldown: 1e9 }; const l = fight({ currentHp: 5e5, attack: 1e5, ability: { effect: 'lifesteal', value: 0.15 } }, still); near('흡혈 특성 15%', (l.hp - 5e5) / l.dealt, 0.15, 0.05);
  });
  it('적은 공격과 특수공격 중 높은 쪽으로 때리고, 그에 맞는 방어로 받는다', () => {
    const b = fight(), sp = { specialAttack: 2000 }; // 물리로 치는 적 / 특수로 치는 적
    near('물리 적 · 특방 ×10', fight({ specialDefense: 10000 }).taken / b.taken, 1); near('물리 적 · 방어 ×2', fight({ defense: 2000 }).taken / b.taken, 0.5, 0.1);
    near('특수 적 → 받는 피해', fight({}, sp).taken / b.taken, 2, 0.1);
    near('특수 적 · 방어 ×10', fight({ defense: 10000 }, sp).taken / fight({}, sp).taken, 1); near('특수 적 · 특방 ×2', fight({ specialDefense: 2000 }, sp).taken / fight({}, sp).taken, 0.5, 0.1); // 공식의 +2 와 소수점 버림 때문에 꼭 절반은 아니다
    const burn = { statusEffect: { type: 'burn', duration: 1e9, tickDamage: 0 } };
    near('화상은 물리만 반감', fight({}, burn).taken / b.taken, 0.5, 0.1); near('특수 적은 화상에도 그대로', fight({}, { ...sp, ...burn }).taken / fight({}, sp).taken, 1);
    console.log(rows.map(([n, g, w]) => `[fx] ${Math.abs(g / w - 1) > 0.1 ? '✗' : ' '} ${n.padEnd(34)} 실제 ${g.toFixed(3)}  기대 ${w.toFixed(3)}`).join('\n'));
  });
});
