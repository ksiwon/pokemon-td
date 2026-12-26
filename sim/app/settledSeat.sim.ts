// 순위표의 라이프와 골드(src/utils/settledSeat.ts) — 배틀 결과가 각자의 값에 반영되기 전에도 뒤의 값을 보인다.
import { expect, it } from 'vitest';
import { settledSeat } from '../../src/utils/settledSeat';

const seat = (o: object) => ({ userId: 'u1', lives: 50, money: 100, ...o });

it('아직 반영하지 않은 몫을 더한다', () => {
  expect(settledSeat(seat({ rewardLedger: { gold: 60, lives: -7, round: 3 } }))).toEqual({ lives: 43, money: 160 });
  expect(settledSeat(seat({ lives: 43, rewardLedger: { gold: 90, lives: -12, round: 6 }, appliedReward: { gold: 60, lives: -7 } })))
    .toEqual({ lives: 38, money: 130 });
});

it('이미 반영했으면 그대로다', () => {
  expect(settledSeat(seat({ lives: 43, rewardLedger: { gold: 60, lives: -7, round: 3 }, appliedReward: { gold: 60, lives: -7 } })))
    .toEqual({ lives: 43, money: 100 });
  expect(settledSeat(seat({}))).toEqual({ lives: 50, money: 100 });
});

it('AI 자리는 서버가 바로 반영하므로 두 번 빼지 않는다', () => {
  expect(settledSeat(seat({ userId: 'ai_medium_1', lives: 43, rewardLedger: { gold: 60, lives: -7, round: 3 } }))).toEqual({ lives: 43, money: 100 });
});

it('0과 상한을 벗어나지 않는다', () => {
  expect(settledSeat(seat({ lives: 3, rewardLedger: { gold: 0, lives: -7, round: 3 } })).lives).toBe(0);
});
