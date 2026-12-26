import type { PlayerGameState } from '../types/multiplayer';
import { isAIPlayerId } from './aiSeat';
import { MAX_LIVES_CAP } from '../store/gameStore';

/**
 * 배틀 결과까지 반영한 라이프와 골드 — 순위표에 보이는 값.
 *
 * 배틀이 끝나면 서버는 누적 원장(rewardLedger)에 먼저 적고, 각자의 기기가 그 차이를 자기 값에 반영해
 * 다시 올린다. 그 사이의 `lives`는 배틀 전 값이라 「라이프 7 감소」 옆에 줄기 전 수가 보인다.
 * AI 자리는 서버가 바로 반영하고 appliedReward를 쓰지 않으므로 그대로 둔다.
 */
export const settledSeat = (
  p: Pick<PlayerGameState, 'userId' | 'lives' | 'money' | 'rewardLedger' | 'appliedReward'>,
): { lives: number; money: number } => {
  if (isAIPlayerId(p.userId) || !p.rewardLedger) return { lives: p.lives, money: p.money };
  const dLives = p.rewardLedger.lives - (p.appliedReward?.lives ?? 0);
  const dMoney = p.rewardLedger.gold - (p.appliedReward?.gold ?? 0);
  return { lives: Math.max(0, Math.min(MAX_LIVES_CAP, p.lives + dLives)), money: Math.max(0, p.money + dMoney) };
};
