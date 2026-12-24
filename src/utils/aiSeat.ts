// src/utils/aiSeat.ts
// AI 자리 식별자 규칙. 멀티 코드 전체가 **id 접두어 `ai_`** 로 "이 자리는 AI다"를 판정한다
// (보안 규칙도 같다: 방 멤버는 `ai_` 로 시작하는 경로에만 대신 쓸 수 있다).
// 그래서 사람이 나간 자리를 AI가 이어받을 때도 **사람의 uid 를 그대로 쓰지 않고**
// 새 `ai_` id 를 만들어 준다 — 그러면 판정·규칙·ELO 제외가 전부 기존 경로로 통한다.

import type { AIDifficulty } from '../types/multiplayer';

export const AI_ID_PREFIX = 'ai_';

/** 이만큼 연속으로 오프라인이면 '자리에 없다'고 보고 담당 후보에서 뺀다. 순간적인 끊김에 담당이 오락가락하지 않게 둔 여유. */
export const AWAY_MS = 10_000;
/** 이만큼 연속으로 오프라인이면 그 자리를 AI에게 넘긴다(재접속 유예). */
export const FORFEIT_MS = 90_000;
/** 이탈한 사람의 자리를 이어받은 AI. `ai_<난이도>_sub_…` 꼴이라 일반 AI와 같은 규칙을 탄다. */
const SUB_MARK = '_sub_';

export const isAIPlayerId = (userId: string | undefined | null): boolean =>
  String(userId ?? '').startsWith(AI_ID_PREFIX);

export const isSubstituteId = (userId: string | undefined | null): boolean =>
  isAIPlayerId(userId) && String(userId).includes(SUB_MARK);

const rand = () => Math.floor(Math.random() * 1e6).toString(36);

export const makeAIPlayerId = (difficulty: AIDifficulty): string =>
  `${AI_ID_PREFIX}${difficulty}_${Date.now().toString(36)}_${rand()}`;

/** 이탈 자리를 맡을 AI의 id. 난이도는 '보통' 고정 — 사람이 키워 둔 보드를 그대로 굴리는 역할이다. */
export const makeSubstituteId = (): string =>
  `${AI_ID_PREFIX}medium${SUB_MARK}${Date.now().toString(36)}_${rand()}`;

/** 화면에 보일 이름 — 저장된 이름 「AI 2 (medium)」의 난이도 코드를 보는 사람의 말로 바꾼다. */
export const seatName = (name: string | undefined, t: (key: string) => string): string =>
  (name ?? '').replace(/^(AI \d+) \((easy|medium|hard)\)$/, (_, who, d) => `${who} · ${t(`multiMode.diff.${d}`)}`);

/** id 에 박힌 난이도. 모르는 꼴이면 '보통'. */
export function aiDifficultyFromId(userId: string): AIDifficulty {
  const m = /^ai_(easy|medium|hard)_/.exec(userId);
  return (m?.[1] as AIDifficulty | undefined) ?? 'medium';
}
