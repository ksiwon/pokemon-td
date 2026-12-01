// src/services/matchRewardMemory.ts
// 판 종료 보상(코인·별조각)을 **방 단위로 한 번만** 주기 위한 기억.
//
// 결과 창은 한 판에 여러 번 마운트될 수 있다 — 닫는 도중 게임 상태가 바뀌어 다시 뜨거나,
// 새로고침 뒤 끝난 판에 재입장하거나. 예전엔 '이미 줬다'를 컴포넌트 ref 로만 기억해서
// 창이 다시 뜰 때마다 보상이 한 번 더 나갔다(유저 대전에도 있던 구조고, AI 대전 우승에도 걸렸다).
//   · 유저 대전: localStorage 에도 남긴다(새로고침을 넘어야 한다). 최근 30판만.
//   · AI 대전: 이 페이지 안에서만 — 방 id 가 새로고침하면 처음부터 다시 매겨지기 때문이다.

export type MatchReward = { coins: number; starShards: number };

const rewardedThisSession = new Map<string, MatchReward>();
const KEY = 'ptd-match-rewarded-v1';
const KEEP = 30;

function readPersisted(): Record<string, MatchReward> {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') ?? {}; } catch { return {}; }
}

/**
 * 이 방의 보상을 '받겠다'고 청구한다.
 * @returns fresh=true 면 이번이 처음이다 — 호출부가 지갑에 넣어야 한다. false 면 이미 받은 액수만 돌려준다.
 */
export function claimMatchReward(
  roomId: string, isPve: boolean, compute: () => MatchReward,
): { reward: MatchReward; fresh: boolean } {
  const here = rewardedThisSession.get(roomId);
  if (here) return { reward: here, fresh: false };
  if (!isPve) {
    const saved = readPersisted()[roomId];
    if (saved) { rewardedThisSession.set(roomId, saved); return { reward: saved, fresh: false }; }
  }
  const reward = compute();
  rewardedThisSession.set(roomId, reward);
  if (!isPve) {
    try {
      const all = readPersisted();
      all[roomId] = reward;
      const keys = Object.keys(all);
      for (const k of keys.slice(0, Math.max(0, keys.length - KEEP))) delete all[k];
      localStorage.setItem(KEY, JSON.stringify(all));
    } catch { /* 저장 실패 — 이 세션 안에서만 기억한다 */ }
  }
  return { reward, fresh: true };
}

/** 테스트용 — 이 세션의 기억을 비운다(localStorage 는 건드리지 않는다). */
export function forgetSessionRewards(): void { rewardedThisSession.clear(); }
