// src/services/leaderboardEntry.ts
// 리더보드 문서(leaderboards/{uid}_{mapId})에 쓸 내용을 정하는 순수 함수.
// firebase 를 import 하지 않는다 — DatabaseService 는 sim 환경에서 mock 으로 치환돼
// 직접 테스트할 수 없으므로, 판단 로직만 여기로 뺐다(sim/app/leaderboardEntry.sim.ts).

/** firestore.rules 의 leaderboards.clearTime 하한과 같은 값(3분). 이보다 짧은 클리어는 불가능하다. */
export const MIN_CLEAR_TIME_MS = 180_000;

export interface LeaderboardInput {
  userId: string;
  userName: string;
  mapId: string;
  clearTime?: number;
  highestWave: number;
  rating?: number;
  now: number;
}

/** 유효한 클리어 시간인가. undefined·null·0·음수·NaN·하한 미만은 "기록 없음"으로 본다. */
const isValidClearTime = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v) && v >= MIN_CLEAR_TIME_MS;

/**
 * 쓸 문서를 돌려준다. 쓸 필요가 없으면 null. 반환 객체에는 undefined 값이 절대 없다.
 *
 * [FIX-LB] 예전에는 clearTime 이 undefined 인 객체를 그대로 setDoc 해서, 첫 기록(문서 없음)이
 *   "Unsupported field value: undefined" 로 거부됐고(호출부가 catch 로 삼켜 아무도 몰랐다),
 *   더 빠른 클리어는 문서를 통째로 덮어써 최고 웨이브(예: 72)를 이번 판 값(50)으로 되돌렸다.
 *   이제 웨이브는 항상 max, 시간은 항상 min 으로 병합하고, 없는 값은 필드 자체를 넣지 않는다.
 */
export function buildLeaderboardWrite(
  existing: Record<string, unknown> | null,
  input: LeaderboardInput,
): Record<string, unknown> | null {
  const inputTime = isValidClearTime(input.clearTime) ? input.clearTime : undefined;
  const inputWave = Number.isFinite(input.highestWave) ? input.highestWave : 0;

  if (existing === null) {
    const created: Record<string, unknown> = {
      userId: input.userId,
      userName: input.userName,
      mapId: input.mapId,
      highestWave: inputWave,
      timestamp: input.now,
    };
    if (inputTime !== undefined) created.clearTime = inputTime;
    if (typeof input.rating === 'number') created.rating = input.rating;
    return created;
  }

  const existingWave = Number(existing.highestWave) || 0;
  const existingTime = isValidClearTime(existing.clearTime) ? existing.clearTime : undefined;
  // 기존 문서에 무효한 clearTime(null·0 등)이 남아 있으면 이번에 같이 걷어낸다.
  //   0 이 그대로 있으면 "클리어 시간 순" 랭킹 1위를 영영 차지한다.
  const hasInvalidTime = existing.clearTime !== undefined && existingTime === undefined;

  const bestWave = Math.max(existingWave, inputWave);
  const bestTime =
    existingTime !== undefined && inputTime !== undefined
      ? Math.min(existingTime, inputTime)
      : existingTime ?? inputTime;

  if (bestWave === existingWave && bestTime === existingTime && !hasInvalidTime) return null;

  const merged: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(existing)) {
    if (v !== undefined && k !== 'clearTime') merged[k] = v;
  }
  merged.userName = input.userName;
  merged.highestWave = bestWave;
  merged.timestamp = input.now;
  if (bestTime !== undefined) merged.clearTime = bestTime;
  if (typeof input.rating === 'number') merged.rating = input.rating;
  return merged;
}
