// sim/ai/aiMatch.ts
// AI 좌석 엔진(src/ai/engine/seatEngine — 게임의 AI가 워커 안에서 쓰는 것과 같은 코드)으로 멀티 한 판을 돌린다.
// 참가자는 전부 좌석이다: 난이도 프로필 AI, 그리고 '보통 유저' 기준 봇(REFERENCE_PROFILE).
//
// 실서비스와의 대응 (sim/multi/orchestrator 와 같은 규칙):
//   PvE  : 실제 GameManager/WaveSystem — 좌석 엔진이 스냅샷을 갈아 끼워 차례로 돌린다.
//   PvP  : 3라운드마다. 매칭 = pvpBattleService.generateMatchups, 전투 = arenaSim(사람 화면과 같은 엔진),
//          진형 = 좌석 엔진의 진형 탐색(난이도 예산) / 기준 봇은 자동 배치(기본 지그재그).
//          진영: player1 = L (TFTBattleArena 와 같다). 시드 = deriveBattleSeed.
//   보상 : battleRewards.calcBattleRewards (실코드), 부전승 +50G.

import { vi } from 'vitest';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import { pvpBattleService, deriveBattleSeed } from '../../src/services/PvPBattleService';
import { calcBattleRewards } from '../../src/services/battleRewards';
import { WaveSystem } from '../../src/game/WaveSystem';
import { multiplayerService } from '../../src/services/MultiplayerService';
import { runArenaBattle } from '../../src/game/arenaRunner';
import { SeatEngine } from '../../src/ai/engine/seatEngine';
import { AI_PROFILES, type AIProfile } from '../../src/ai/profiles';
import { NO_SEARCH } from '../../src/ai/formation';
import type { PlayerGameState, EncounterRecord } from '../../src/types/multiplayer';
import { viAdvance } from '../single/runner';

const BATTLE_WAVE_INTERVAL = 3;
const BYE_GOLD = 50;

/**
 * '게임을 아는 보통 유저' 기준 봇 — 밸런스 시뮬의 사람 모델 오라클(skill 1)에 진형은 자동 배치.
 * 이 봇은 싱글 난이도 사다리에서 사람 목표의 '하한'으로 캘리브레이션돼 있다(sim/README 봇 캘리브레이션).
 */
export const REFERENCE_PROFILE: AIProfile = {
  difficulty: 'medium', skill: 1.0, formation: NO_SEARCH, paceScale: 1,
  knobs: { useAlba: false }, // 멀티에는 알바가 없다
};

export interface Entrant {
  id: string;
  label: string;          // 'easy' | 'medium' | 'hard' | 'ref' 등 집계용
  profile: AIProfile;
  persona: string;
}

export interface MatchResult {
  seed: number;
  mapId: string;
  rounds: number;
  placements: Record<string, number>; // id → 순위(1=우승)
  winner: string | null;
  battles: Array<{ round: number; a: string; b: string; aWon: boolean }>;
  elimRound: Record<string, number | null>;
  pveLost: Record<string, number>;
  pvpLost: Record<string, number>;
}

export async function runAIMatch(opts: {
  seed: number; mapId: string; entrants: Entrant[]; maxRounds?: number;
}): Promise<MatchResult> {
  const { seed, mapId, entrants, maxRounds = 45 } = opts;
  setRngSource(mulberry32(seed));
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  // 멀티 규칙으로 돌린다: 방이 있으면 게임 코드가 알바를 끄고(isWorkSystemEnabled) 라이프 0에서 게임오버를
  // 내지 않는다. 워커 속 실게임 AI도 같은 상태다(stubs/MultiplayerService 가 방 ID를 돌려준다).
  const prevRoom = (multiplayerService as any).currentRoomId;
  (multiplayerService as any).currentRoomId = 'sim-ai-match';
  try {
    const engine = new SeatEngine(mapId, { advance: viAdvance });
    await engine.init();
    for (const e of entrants) await engine.addSeat(e.id, e.profile, e.persona);

    const states = new Map<string, PlayerGameState>(entrants.map(e => [e.id, {
      userId: e.id, userName: e.label, wave: 0, lives: 50, money: 500, towers: 0, isAlive: true, rating: 1000,
      battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 },
    }]));
    const placements: Record<string, number> = {};
    const elimRound: Record<string, number | null> = {};
    const pveLost: Record<string, number> = {};
    const pvpLost: Record<string, number> = {};
    for (const e of entrants) { elimRound[e.id] = null; pveLost[e.id] = 0; pvpLost[e.id] = 0; }
    const battles: MatchResult['battles'] = [];
    let encounter: EncounterRecord = {};
    let lastSkip: string | null = null;
    let round = 0;

    const alive = () => entrants.filter(e => states.get(e.id)!.isAlive);
    const eliminate = (id: string, r: number) => {
      const st = states.get(id)!;
      if (!st.isAlive) return;
      st.isAlive = false;
      placements[id] = alive().length + 1;
      elimRound[id] = r;
    };
    const syncState = (id: string) => {
      const s = engine.state(id);
      const st = states.get(id)!;
      st.lives = s.lives; st.money = s.money; st.wave = s.wave; st.towers = s.towers;
    };

    while (round < maxRounds && alive().length > 1) {
      round++;
      // 같은 라운드 안에서 탈락은 한꺼번에 — 먼저 돈 좌석이 유리하지 않게 라이프 비교로 순위를 매긴다.
      const roundElims: string[] = [];
      for (const e of alive()) {
        const out = await engine.playWave(e.id, round);
        pveLost[e.id] += out.livesLost;
        syncState(e.id);
        if (out.lives <= 0) roundElims.push(e.id);
      }
      roundElims.forEach(id => eliminate(id, round));
      if (alive().length <= 1) break;

      if (round % BATTLE_WAVE_INTERVAL === 0) {
        const m = pvpBattleService.generateMatchups([...states.values()], encounter, round, lastSkip);
        lastSkip = m.skipPlayerId;
        if (m.skipPlayerId) await engine.applyReward(m.skipPlayerId, BYE_GOLD, 0);
        const battleElims: string[] = [];
        for (const mt of m.matches) {
          const A = mt.player1Id, B = mt.player2Id;
          const dA = engine.details(A), dB = engine.details(B);
          const bseed = deriveBattleSeed(round, A, B);
          const fseed = (seed * 31 + round * 7) >>> 0;
          const pA = (await engine.formation(A, dB, 'L', fseed)).map(p => ({ x: p.x, y: p.y }));
          const pB = (await engine.formation(B, dA, 'R', fseed + 1)).map(p => ({ x: p.x, y: p.y }));
          const out = runArenaBattle(dA, dB, bseed, { myPlacements: pA, oppPlacements: pB });
          battles.push({ round, a: A, b: B, aWon: out.myWon });
          const apply = async (id: string, won: boolean, myR: number, oppR: number) => {
            const st = states.get(id)!;
            const { goldDelta, livesDelta } = calcBattleRewards(st, won, myR, oppR);
            await engine.applyReward(id, goldDelta, livesDelta);
            pvpLost[id] += Math.max(0, -livesDelta);
            const rec = st.battleRecord!;
            if (won) { rec.wins++; rec.currentWinStreak++; rec.currentLoseStreak = 0; }
            else { rec.losses++; rec.currentLoseStreak++; rec.currentWinStreak = 0; }
            syncState(id);
            if (engine.state(id).lives <= 0) battleElims.push(id);
          };
          await apply(A, out.myWon, out.myRemaining, out.oppRemaining);
          await apply(B, !out.myWon, out.oppRemaining, out.myRemaining);
          encounter = pvpBattleService.updateEncounterRecord(encounter, A, B);
        }
        battleElims.forEach(id => eliminate(id, round));
      }
    }

    const rest = alive().sort((a, b) => engine.state(b.id).lives - engine.state(a.id).lives);
    rest.forEach((e, i) => { placements[e.id] = 1 + i; });
    return {
      seed, mapId, rounds: round, placements,
      winner: rest.length === 1 ? rest[0].id : (rest[0]?.id ?? null),
      battles, elimRound, pveLost, pvpLost,
    };
  } finally {
    (multiplayerService as any).currentRoomId = prevRoom;
    try { WaveSystem.getInstance().cancelPendingSpawns(); } catch { /* ignore */ }
    vi.useRealTimers();
    setRngSource(null);
  }
}

export function entrant(id: string, label: string, persona: string): Entrant {
  const profile = label === 'ref' ? REFERENCE_PROFILE : AI_PROFILES[label as 'easy' | 'medium' | 'hard'];
  return { id, label, profile, persona };
}
