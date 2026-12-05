// src/ai/profiles.ts
// AI 난이도 프로필 — 쉬움·보통·어려움이 **무엇이 다른지**의 단일 출처.
//
// 원칙: 세 난이도 모두 사람과 **같은 규칙**으로 논다(같은 상점가·같은 성장·같은 정보). 차이는 판단의 질뿐이다.
//   · skill      — 두뇌(src/ai/brain/policy.ts)의 실력 다이얼 0~1. 리롤 인내·배치 정확도·물약 반응속도·
//                  테라/알바/타입 플랜 같은 테크를 쓰는지가 여기서 갈린다(knobsForSkill).
//   · formation  — 아레나 진형 탐색 예산(src/ai/formation.ts). 쉬움은 일부러 서툰 진형(clumsy)을 고른다.
//   · knobs      — skill 다이얼 위에 덮어쓰는 개별 노브(캘리브레이션 결과). 멀티에는 알바가 없어 늘 끈다
//                  (게임 코드가 방이 있으면 알바 시스템을 끈다 — facility.utils.isWorkSystemEnabled).
//
// 수치는 시뮬 캘리브레이션(sim/ai/calibrate.sim.ts)으로 정한다 — 기준 봇과 1:1 판의 승률을 목표에 맞춘다.
// 고치면 그 시뮬을 다시 돌려 표를 갱신할 것(docs/AI.md).

import type { AIDifficulty } from '../types/multiplayer';
import type { SkillKnobs } from './brain/policy';
import type { FormationBudget } from './formation';

export interface AIProfile {
  difficulty: AIDifficulty;
  skill: number;
  formation: FormationBudget;
  knobs?: Partial<SkillKnobs>;
  /**
   * 웨이브 결과를 서버에 알리기까지의 '체감 시간' 배율(게임 시간 → 실제 시간). 사람은 기본 3배속으로 둔다(≈1/3).
   * 난이도와 무관하게 같다 — 결과를 빨리 낸다고 강해지지 않는다(늦으면 모두가 기다릴 뿐).
   */
  paceScale: number;
}

export const AI_PROFILES: Record<AIDifficulty, AIProfile> = {
  // 쉬움 — 초보의 운영: 희귀 포켓몬을 쫓아 리롤에 돈을 쓰고(오프닝·갈아타기 기준이 높다), 진형은 서툴다
  //   (후보 중 가장 약한 진형). 실력 다이얼 0 = 배치 정확도 낮음·테라/타입 플랜/재배치 안 함·물약 반응 느림.
  easy: {
    difficulty: 'easy',
    skill: 0,
    formation: { randomStarts: 4, climbSteps: 0, oppSamples: 2, seeds: 1, clumsy: 1 },
    knobs: {
      useAlba: false,
      openingEntries: 14, openingBar: 520, rebuildEntries: 10, rebuildMargin: 20, carryQualityBar: 600,
    },
    paceScale: 0.3,
  },
  // 보통 — 게임을 아는 유저: 사람 모델 0.7 + 가벼운 진형 탐색(후보 몇 개만 비교).
  medium: {
    difficulty: 'medium',
    skill: 0.7,
    formation: { randomStarts: 2, climbSteps: 0, oppSamples: 1, seeds: 1 },
    knobs: { useAlba: false },
    paceScale: 0.3,
  },
  // 어려움 — 고수: 사람 모델 최상(1.0) + 멀티 운영(오프닝 3마리로 시작해 사탕에 몰아 캐리를 키운다 — 1:1 측정에서
  //   기본 운영보다 +5%p) + 넓은 진형 탐색(상대 팀에 맞춘 언덕 오르기).
  hard: {
    difficulty: 'hard',
    skill: 1.0,
    formation: { randomStarts: 10, climbSteps: 24, oppSamples: 4, seeds: 3 },
    knobs: { useAlba: false, openingTarget: 3, candyReserve: 60 },
    paceScale: 0.3,
  },
};

/**
 * 좌석마다 성격(구매 취향)을 하나 정한다 — 같은 판의 AI들이 똑같은 팀을 짜지 않게.
 * 난이도와는 무관하다(성격은 실력이 아니라 취향). 좌석 ID 로 정하므로 인계·재시작해도 같다.
 */
const PERSONAS = ['balanced', 'holdout', 'reroller', 'tera', 'worker'] as const;
export function personaForSeat(seatId: string): string {
  let h = 2166136261;
  for (let i = 0; i < seatId.length; i++) { h ^= seatId.charCodeAt(i); h = Math.imul(h, 16777619); }
  return PERSONAS[(h >>> 0) % PERSONAS.length];
}
