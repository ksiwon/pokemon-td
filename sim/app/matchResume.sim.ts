// sim/app/matchResume.sim.ts — 유저 대전 도중 새로고침: 서버에 없는 값을 이 기기의 사본에서 되찾는다.
import { describe, it, expect, beforeEach } from 'vitest';
import { clearMatch, fillLocalFields, isWaveReplay, loadMatch, saveMatch, type MatchSnapshot } from '../../src/services/matchResume';

const tower = (o: object = {}) => ({ id: 't', pokemonId: 6, level: 20, position: { x: 96, y: 160 }, experience: 0, sellValue: 400, currentHp: 50, ...o }) as never;
const snap = (o: Partial<MatchSnapshot> = {}): MatchSnapshot => ({
  roomId: 'r', uid: 'me', round: 4, waveStart: true, money: 321, appliedGold: 80, heldItems: ['leftovers'],
  towers: [tower({ experience: 70, sellValue: 512, basePokemonId: 4, gender: 'female', heldItem: 'life-orb', kills: 9 })], ...o,
});

describe('유저 대전 이어하기', () => {
  beforeEach(() => { localStorage.clear(); });

  it('같은 방, 같은 사람의 사본만 읽는다', () => {
    saveMatch(snap());
    expect(loadMatch('r', 'me')?.money).toBe(321);
    expect(loadMatch('다른 방', 'me')).toBeNull();
    expect(loadMatch('r', '다른 사람')).toBeNull();
    clearMatch();
    expect(loadMatch('r', 'me')).toBeNull();
  });
  it('망가진 사본은 없는 것으로 본다', () => {
    for (const bad of ['{', '3', '{"roomId":"r","uid":"me"}']) { localStorage.setItem('ptd-match-resume-v1', bad); expect(loadMatch('r', 'me')).toBeNull(); }
  });
  it('경험치·판매가·원본 id·성별·도구를 되찾고, 체력처럼 서버가 아는 값은 서버를 따른다', () => {
    const t = fillLocalFields(tower({ currentHp: 12 }), snap()) as unknown as Record<string, unknown>;
    expect(t).toMatchObject({ experience: 70, sellValue: 512, basePokemonId: 4, gender: 'female', heldItem: 'life-orb', kills: 9, currentHp: 12 });
  });
  it('자리나 레벨이 다르면 다른 타워다', () => {
    expect(fillLocalFields(tower({ level: 21 }), snap())).toMatchObject({ experience: 0 });
    expect(fillLocalFields(tower({ position: { x: 32, y: 32 } }), snap())).toMatchObject({ experience: 0 });
    expect(fillLocalFields(tower(), null)).toMatchObject({ experience: 0 });
  });
  it('치르던 웨이브를 다시 하는 때만 웨이브 시작 때의 사본으로 되돌린다', () => {
    const server = { currentRound: 4, currentPhase: 'wave', waveCompleted: false };
    expect(isWaveReplay(snap(), server)).toBe(true);
    expect(isWaveReplay(snap(), { ...server, waveCompleted: true })).toBe(false);
    expect(isWaveReplay(snap(), { ...server, currentRound: 5 })).toBe(false);
    expect(isWaveReplay(snap(), { ...server, currentPhase: 'waiting_wave' })).toBe(false);
    expect(isWaveReplay(snap({ waveStart: false }), server)).toBe(false);
    expect(isWaveReplay(null, server)).toBe(false);
  });
});
