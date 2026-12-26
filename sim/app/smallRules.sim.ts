// sim/app/smallRules.sim.ts — 따로 묶을 만큼 크지 않은 규칙들: 레벨업 최소치, 성비, 대전 무승부, 첫 뽑기, 붐빌 때의 체력 막대와 숫자.
import { describe, it, expect, vi, afterEach } from 'vitest';
import { growStatsToLevel, levelGain } from '../../src/game/towerFactory';
import { genderOf } from '../../src/data/genderRatio';
import { arenaWinner } from '../../src/game/arenaSim';
import { crowdedBars } from '../../src/game/render/boardPaint';
import { drawPokemonIds, isSolidOpener } from '../../src/game/pokemonDraw';
import { pokeAPI } from '../../src/api/pokeapi';
import { multiplayerService } from '../../src/services/MultiplayerService';
import { WaveSystem } from '../../src/game/WaveSystem';
import { mulberry32, setRngSource } from '../../src/utils/rng';
import { useGameStore } from '../../src/store/gameStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('레벨업', () => {
  it('낮은 능력치도 레벨마다 1 이상 오르고, 높은 능력치는 예전과 같다', () => {
    expect([0, 1, 10, 19, 20, 100, 255].map(levelGain)).toEqual([0, 1, 1, 1, 1, 5, 12]);
    const g = growStatsToLevel({ hp: 20, attack: 10, defense: 230, specialAttack: 10, specialDefense: 230, speed: 5 }, 50); // 단단지
    expect(g.attack).toBeGreaterThan(50);
    expect(g.speed).toBe(5);
  });
});

describe('성비', () => {
  it('암컷만·수컷만·성별 없음은 난수와 상관없이 정해진다', () => {
    for (const roll of [0, 0.5, 0.999]) { expect(genderOf(113, roll)).toBe('female'); expect(genderOf(128, roll)).toBe('male'); expect(genderOf(132, roll)).toBe('genderless'); }
  });
  it('스타팅은 수컷 87.5%', () => { expect(genderOf(1, 0.87)).toBe('male'); expect(genderOf(1, 0.88)).toBe('female'); });
  it('표에 없는 종은 반반', () => { expect(genderOf(25, 0.49)).toBe('male'); expect(genderOf(25, 0.51)).toBe('female'); });
});

describe('대전 승부', () => {
  it('남은 쪽이 이기고, 함께 쓰러지면 시드로 고르게 갈린다', () => {
    expect(arenaWinner(2, 0, 1)).toBe('player1'); expect(arenaWinner(0, 1, 1)).toBe('player2');
    const p1 = Array.from({ length: 1000 }, (_, i) => arenaWinner(0, 0, i)).filter(w => w === 'player1').length;
    expect(p1).toBe(500);
  });
});

describe('첫 뽑기', () => {
  const magikarp = 129, tauros = 128;
  const draws = (...ids: number[]) => { let i = 0; return vi.spyOn(pokeAPI, 'getRandomPokemonIdWithRarity').mockImplementation(async () => ids[Math.min(i++, ids.length - 1)]); };
  it('셋 다 앞에 세울 만하지 않으면 셋째 장을 다시 뽑는다', async () => {
    useGameStore.getState().reset();
    expect(isSolidOpener(magikarp)).toBe(false); expect(isSolidOpener(tauros)).toBe(true);
    draws(magikarp, magikarp, magikarp, magikarp, tauros);
    expect(await drawPokemonIds()).toEqual([magikarp, magikarp, tauros]);
  });
  it('대전과 두 번째 포켓몬부터는 그대로 뽑는다', async () => {
    useGameStore.getState().reset();
    const room = vi.spyOn(multiplayerService, 'getCurrentRoomId').mockReturnValue('방');
    draws(magikarp); expect(await drawPokemonIds()).toEqual([magikarp, magikarp, magikarp]);
    room.mockReturnValue(null);
    useGameStore.setState({ towers: [{ id: 'a', position: { x: 32, y: 32 } }] as never });
    expect(await drawPokemonIds()).toEqual([magikarp, magikarp, magikarp]);
    useGameStore.getState().reset();
  });
});

describe('첫 두 웨이브', () => {
  /** 같은 시드로 첫 적을 하나 불러 [공격, 체력]을 본다. */
  const first = (wave: number, room: string | null) => {
    vi.spyOn(multiplayerService, 'getCurrentRoomId').mockReturnValue(room);
    setRngSource(mulberry32(7)); useGameStore.getState().reset(); useGameStore.getState().setMap('easy_loop');
    WaveSystem.getInstance().startWave(wave); WaveSystem.getInstance().update(0.01);
    const e = useGameStore.getState().enemies[0];
    WaveSystem.getInstance().cancelPendingSpawns(); setRngSource(null);
    return [e.attack, e.hp];
  };
  it('적의 공격만 덜 세고, 대전에서는 그대로다', () => {
    for (const [wave, k] of [[1, 0.5], [2, 0.75], [3, 1]]) {
      const [atk, hp] = first(wave, null), [atkPvp, hpPvp] = first(wave, '방');
      expect(atk / atkPvp, `${wave}웨이브`).toBeCloseTo(k, 5); expect(hp).toBe(hpPvp);
    }
  });
});

describe('붐빌 때의 체력 막대', () => {
  const enemy = (i: number, hp = 50) => ({ id: `e${i}`, hp, maxHp: 100, isBoss: false, pathIndex: 0, position: { x: i * 10, y: 0 }, path: [{ x: 0, y: 0 }, { x: 1000, y: 0 }] }) as never;
  it('다친 적이 여덟 이하면 전부, 넘으면 거점에 가까운 셋', () => {
    expect(crowdedBars(Array.from({ length: 8 }, (_, i) => enemy(i)))).toBeNull();
    expect([...crowdedBars(Array.from({ length: 12 }, (_, i) => enemy(i)))!].sort()).toEqual(['e10', 'e11', 'e9']);
    expect(crowdedBars(Array.from({ length: 12 }, (_, i) => enemy(i, i < 8 ? 50 : 100)))).toBeNull();
  });
});
