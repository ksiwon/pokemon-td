// src/services/battleRewards.ts
// 멀티 보상의 단일 출처.
//   · calcBattleRewards — 판 **안**에서 배틀마다 오가는 골드·라이프
//   · matchEndReward    — 판이 **끝났을 때** 지갑에 들어오는 코인·별조각
// PvP 배틀 보상 계산 — MultiplayerService.calcBattleRewards에서 분리한 순수 함수.
// 밸런스 시뮬 하네스(멀티 오케스트레이터)와 공유한다.
// ⚠ 여기 수치 변경 = 실제 멀티 보상 변경. (연승/연패 커브·라이프 손실 공식의 단일 출처)

import { PlayerGameState } from '../types/multiplayer';

export function calcBattleRewards(
  player: PlayerGameState,
  isWinner: boolean,
  myRemaining: number,
  oppRemaining: number
): { goldDelta: number; livesDelta: number } {
  if (isWinner) {
    // [FIX] 승리 골드 감소 (기존 80 → 40 기본)
    let gold = 40;
    // [NEW-3 FIX] 실제 연속 승리 수(currentWinStreak)를 사용
    const winStreak = (player.battleRecord?.currentWinStreak ?? 0) + 1;
    if (winStreak >= 4) gold += 50;
    else if (winStreak >= 3) gold += 30;
    else if (winStreak >= 2) gold += 15;
    if (myRemaining >= 3) gold += 20;
    return { goldDelta: gold, livesDelta: 0 };
  } else {
    // [FIX] lives 감소: 2+상대생존 → 3+상대생존
    const livesLost = 3 + oppRemaining;
    // [NEW-3 FIX] 실제 연속 패배 수(currentLoseStreak)를 사용
    let consolation = 0;
    const loseStreak = (player.battleRecord?.currentLoseStreak ?? 0) + 1;
    if (loseStreak >= 5) consolation = 200;
    else if (loseStreak >= 4) consolation = 150;
    else if (loseStreak >= 3) consolation = 100;
    else if (loseStreak >= 2) consolation = 60;
    if (player.lives <= 10) consolation += 60;
    else if (player.lives <= 20) consolation += 30;
    return { goldDelta: consolation, livesDelta: -livesLost };
  }
}

// ─── 판 종료 보상(지갑) ──────────────────────────────────────────────────────

/**
 * AI 대전(PvE)의 판 종료 보상 배율 — 유저 대전의 절반.
 *
 * 왜 깎나: 순위 보상은 "여러 사람 사이에서 몇 등을 했는가"의 값이다. AI 대전은 사람이 나 하나라,
 * 쉬움 AI 7명을 세워 두고 1등을 반복하면 유저 대전 1등과 같은 보상이 무한히 나온다.
 * 왜 0이 아닌가: 유저 대전은 상대가 있어야 열린다. 사람이 없는 시간에도 멀티 규칙으로 놀 이유가 있어야 한다.
 */
export const PVE_REWARD_RATE = 0.5;

/** 유저 대전 기준 표. 순위 비례, 최하위도 위로금(0 방지). */
function pvpMatchEndReward(placement: number): { coins: number; starShards: number } {
  return {
    coins: Math.max(80, 300 - (placement - 1) * 45),
    starShards: placement === 1 ? 40 : placement <= 3 ? 20 : 8,
  };
}

/**
 * 판이 끝났을 때 지갑에 들어오는 코인·별조각.
 * @param placement 최종 순위(1부터). AI도 순위에 센다.
 * @param isPve     AI 대전이면 true — 유저 대전 값에 PVE_REWARD_RATE 를 곱한다.
 */
export function matchEndReward(placement: number, isPve: boolean): { coins: number; starShards: number } {
  const base = pvpMatchEndReward(Math.max(1, placement));
  if (!isPve) return base;
  return {
    coins: Math.round(base.coins * PVE_REWARD_RATE),
    starShards: Math.round(base.starShards * PVE_REWARD_RATE),
  };
}
