// 게임 오버 결과 화면의 계산. 실행: npx vitest run --config vitest.sim.config.ts sim/app/runResult.sim.ts
import { describe, it, expect } from 'vitest';
import { newRunLog, runResult } from '../../src/game/runLog';

const mon = (name: string, kills: number) => ({ name, displayName: name, sprite: `${name}.png`, kills });
describe('게임 오버 결과', () => {
  it('깬 웨이브는 진 웨이브의 바로 앞까지다', () => {
    expect(runResult(9, [], newRunLog(), 0)).toMatchObject({ wave: 9, cleared: 8, prev: 0, ace: null, leaks: [] });
    expect(runResult(0, [], newRunLog(), 0).cleared).toBe(0);
  });
  it('지난 기록은 이 판이 덮어쓰기 전의 값을 쓴다', () => {
    expect(runResult(9, [], { ...newRunLog(), prevBest: 5 }, 8).prev).toBe(5);
    expect(runResult(1, [], newRunLog(), 12).prev).toBe(12); // 한 웨이브도 못 넘겼으면 저장된 기록 그대로
    expect(runResult(9, [], newRunLog(), null).prev).toBeNull(); // 스토리
  });
  it('가장 많이 잡은 포켓몬과 라이프를 많이 깎은 적 셋', () => {
    const leaks = { 41: { name: '주뱃', lives: 2 }, 95: { name: '롱스톤', lives: 3 }, 16: { name: '구구', lives: 1 }, 19: { name: '꼬렛', lives: 5 } };
    const r = runResult(4, [mon('피카츄', 3), mon('이상해씨', 11), mon('꼬부기', 0)], { ...newRunLog(), leaks }, 0);
    expect(r.ace).toEqual({ name: '이상해씨', sprite: '이상해씨.png', kills: 11 });
    expect(r.leaks.map(l => l.id)).toEqual([19, 95, 41]);
    expect(runResult(4, [mon('꼬부기', 0)], newRunLog(), 0).ace).toBeNull();
  });
});
