// src/ai/formation.ts
// AI의 아레나(TFT 배틀) 진형 탐색.
//
// 왜 필요한가: 같은 두 팀이라도 진형에 따라 승부가 크게 갈린다. 균형 매치업에서 진형 간 승률
//   표준편차가 34%p로 측정됐다(sim/pvp/placement.sim — 노이즈 보정 σ). 예전 AI는 진형을 아예 고르지
//   않고 기본 지그재그로 섰다 — 사람이 조금만 배치를 바꿔도 이길 수 있는 구조였다.
//
// 어떻게: 후보 진형을 실제 전투 엔진(arenaSim, 사람의 화면과 같은 코드)으로 상대 팀과 겨뤄 본다.
//   · 상대의 진형은 모른다(사람은 숨겨 둔 채 낸다) → 그럴듯한 상대 진형 여러 벌에 대한 **평균**으로 고른다.
//   · 배틀 시드도 모르는 것으로 친다(시드는 라운드·ID로 계산할 수 있지만, 그걸 쓰면 사람은 못 하는
//     '결과 미리 보기'가 된다) → 임의의 시드 여러 개로 잰다.
//   · 상대 **팀 구성**은 쓴다 — 사람도 배틀 준비 화면에서 상대 팀을 본다(공개 정보).
//   쉬움은 일부러 서툰 진형을 고르고(clumsy), 어려움일수록 후보·표본이 많다.

import type { TowerDetail } from '../types/multiplayer';
import {
  runArenaBattleAsClient, defaultPlacements, roleBasedPlacements, randomPlacements,
  type Placement,
} from '../game/arenaRunner';
import { sortTeamDeterministic } from '../game/arenaSim';
import { mulberry32 } from '../utils/rng';

export interface FormationBudget {
  /** 무작위 시작 진형 수(기본·역할 진형은 늘 포함). 0이면 탐색 없이 기본 진형. */
  randomStarts: number;
  /** 언덕 오르기 개선 시도 횟수(두 유닛 자리 바꾸기·빈칸으로 옮기기). */
  climbSteps: number;
  /** 상대 진형 표본 수. */
  oppSamples: number;
  /** 후보 하나를 평가할 때 쓰는 전투 시드 수(상대 진형 표본마다). */
  seeds: number;
  /**
   * 서툰 진형(쉬움) — 후보를 점수순으로 세운 뒤 이 분위(0=최선, 1=최악)의 진형을 고르고 다듬지 않는다.
   * 초보가 탱커를 뒤에·딜러를 앞에 세우는 실수를 흉내 낸다. 없으면 0(최선 + 언덕 오르기).
   */
  clumsy?: number;
}

export const NO_SEARCH: FormationBudget = { randomStarts: 0, climbSteps: 0, oppSamples: 0, seeds: 0 };

/** 배틀 준비 화면이 보내는 형식 — id 는 정렬 순서 기준 'my-N'(TFTBattleArena 와 같은 규칙). */
export interface WirePlacement { id: string; x: number; y: number }

const sideCells = (side: 'L' | 'R'): Placement[] => {
  const cols = side === 'L' ? [0, 1] : [4, 5];
  const out: Placement[] = [];
  for (const x of cols) for (let y = 0; y < 6; y++) out.push({ x, y });
  return out;
};

const key = (p: Placement) => `${p.x},${p.y}`;

/**
 * 상대 진형 표본 — 사람이 실제로 내는 모양들: 자동 배치(기본 지그재그), 탱커 전열, 딜러 전열,
 * 그리고 무작위 몇 벌. 첫 표본은 늘 기본 진형(가장 흔하다 — 준비 시간이 끝나면 자동 배치된다).
 */
function opponentSamples(oppTeam: TowerDetail[], oppSide: 'L' | 'R', n: number, rand: () => number): Placement[][] {
  const count = Math.min(6, oppTeam.length);
  const out: Placement[][] = [
    defaultPlacements(count, oppSide),
    roleBasedPlacements(oppTeam, oppSide),
    roleBasedPlacements(oppTeam, oppSide, true),
  ];
  while (out.length < n) out.push(randomPlacements(count, oppSide, rand));
  return out.slice(0, Math.max(1, n));
}

interface Scored { place: Placement[]; score: number }

/**
 * 진형 하나의 점수 — 승률(주) + 남은 유닛 차이(부, 동률 깨기).
 * 배틀 보상이 '남은 유닛 수'로 라이프를 깎으므로(battleRewards) 이기는 판도 크게 이기는 게 낫다.
 */
function evaluate(
  myTeam: TowerDetail[], oppTeam: TowerDetail[], mySide: 'L' | 'R',
  place: Placement[], opps: Placement[][], seeds: number[],
): number {
  let total = 0;
  let n = 0;
  for (const op of opps) {
    for (const seed of seeds) {
      const r = runArenaBattleAsClient(myTeam, oppTeam, mySide, seed, place, op, 45);
      total += (r.myWon ? 1 : 0) + 0.04 * (r.myRemaining - r.oppRemaining);
      n++;
    }
  }
  return n > 0 ? total / n : 0;
}

/** 이웃 진형: 두 유닛 자리 맞바꾸기 또는 한 유닛을 빈칸으로. */
function neighbor(place: Placement[], side: 'L' | 'R', rand: () => number): Placement[] {
  const next = place.map(p => ({ ...p }));
  if (next.length >= 2 && rand() < 0.5) {
    const i = Math.floor(rand() * next.length);
    let j = Math.floor(rand() * next.length);
    if (j === i) j = (j + 1) % next.length;
    [next[i], next[j]] = [next[j], next[i]];
    return next;
  }
  const used = new Set(next.map(key));
  const free = sideCells(side).filter(c => !used.has(key(c)));
  if (free.length === 0) return next;
  const i = Math.floor(rand() * next.length);
  next[i] = free[Math.floor(rand() * free.length)];
  return next;
}

/**
 * 진형을 고른다. 반환은 정렬 순서(sortTeamDeterministic)대로의 칸 목록.
 * @param seed 탐색 자체의 난수(무작위 시작·이웃·표본 시드). 결정론이 필요한 시뮬은 고정값을 준다.
 */
export function chooseFormation(
  myTeam: TowerDetail[], oppTeam: TowerDetail[], mySide: 'L' | 'R',
  budget: FormationBudget, seed: number,
): Placement[] {
  const count = Math.min(6, myTeam.length);
  const fallback = defaultPlacements(count, mySide);
  if (count === 0 || oppTeam.length === 0 || budget.randomStarts <= 0 || budget.oppSamples <= 0 || budget.seeds <= 0) {
    return fallback;
  }
  const rand = mulberry32(seed >>> 0);
  const oppSide: 'L' | 'R' = mySide === 'L' ? 'R' : 'L';
  const opps = opponentSamples(oppTeam, oppSide, budget.oppSamples, rand);
  const seeds = Array.from({ length: budget.seeds }, () => Math.floor(rand() * 2 ** 31));

  const starts: Placement[][] = [
    fallback,
    roleBasedPlacements(myTeam, mySide),
    roleBasedPlacements(myTeam, mySide, true),
  ];
  for (let i = 0; i < budget.randomStarts; i++) starts.push(randomPlacements(count, mySide, rand));

  const scored: Scored[] = starts.map(place => ({
    place, score: evaluate(myTeam, oppTeam, mySide, place, opps, seeds),
  }));
  scored.sort((a, b) => b.score - a.score);
  if (budget.clumsy && budget.clumsy > 0) {
    return scored[Math.round(Math.min(1, budget.clumsy) * (scored.length - 1))].place;
  }
  let best = scored[0];

  // 언덕 오르기 — 최고 후보에서 이웃을 시도해 나아지면 옮긴다(같으면 유지: 기본 진형 쪽으로 안정).
  for (let s = 0; s < budget.climbSteps; s++) {
    const cand = neighbor(best.place, mySide, rand);
    const score = evaluate(myTeam, oppTeam, mySide, cand, opps, seeds);
    if (score > best.score + 1e-9) best = { place: cand, score };
  }
  return best.place;
}

/** 탐색 결과를 배틀 준비 화면의 업로드 형식으로. */
export function toWirePlacements(place: Placement[]): WirePlacement[] {
  return place.map((p, i) => ({ id: `my-${i}`, x: p.x, y: p.y }));
}

/** 정렬 순서 확인용 — 업로드한 'my-N' 이 상대 화면의 'op-N' 과 같은 유닛을 가리켜야 한다. */
export function formationOrder(team: TowerDetail[]): TowerDetail[] {
  return sortTeamDeterministic(team).slice(0, 6);
}
