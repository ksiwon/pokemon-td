// sim/single/runner.ts
// 싱글플레이 헤드리스 러너 — 실제 게임 코드(GameManager/WaveSystem/gameStore)를
// 렌더링 없이 구동한다. GameCanvas의 rAF 루프 대신 고정 스텝 + vitest fake timers.
//
// 재현하는 오케스트레이션(원래 UI 컴포넌트가 하던 일):
//   - GameLayout.handleStartWave: nextWave() + WaveSystem.startWave()
//   - GameCanvas 테라 동기화: activeTeraTiles ↔ tower.teraType
//   - SkillPicker: 기술 교체/거절 (봇 정책)
//   - EvolutionConfirmModal: 진화 수락 (항상 첫 옵션)
//   - WaveEndPicker: 무료 아이템 픽 (봇 정책)
//   - WorkMilestoneModal(clerkOrScoutPrompt): 알바 지속(봇: 항상 지속)
//
// 결정론: setRngSource(mulberry32(seed)) + Date/타이머 fake + 디스크 캐시(pokeAPI).

import { vi } from 'vitest';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { WaveSystem } from '../../src/game/WaveSystem';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import { Difficulty } from '../../src/types/game';
import { BotPolicy } from './botPolicies';


export interface WaveRecord {
  wave: number;
  livesLost: number;
  goldStart: number;
  goldEnd: number;
  simSeconds: number;
  towersAlive: number;
}

export interface SingleRunResult {
  persona: string;
  mapId: string;
  difficulty: Difficulty;
  seed: number;
  wavesCleared: number;
  victory: boolean;      // 50웨이브 클리어
  gameOver: boolean;     // 라이프 0
  aborted: string | null; // 하네스 이상(웨이브 교착 등)
  livesLeft: number;
  finalGold: number;
  waveRecords: WaveRecord[];
  finalTeam: Array<{ name: string; level: number; heldItem?: string }>;
}

// 러너 본체(큐 해소·웨이브 1회 실행·테라 동기화)는 src/ai/engine/waveRunner.ts 로 옮겼다 —
// 게임의 AI(웹 워커)가 같은 코드로 실제 웨이브를 치른다. 시뮬은 가짜 타이머를 흘리는 advance 만 주입한다.
import {
  flushAsync, syncTeraTypes, resolveQueues, runOneWave as runOneWaveCore,
} from '../../src/ai/engine/waveRunner';
export { flushAsync, syncTeraTypes, resolveQueues };

/** vitest 가짜 타이머를 흘린다(결정론). */
export const viAdvance = (ms: number) => vi.advanceTimersByTimeAsync(ms).then(() => undefined);

/**
 * 한 웨이브 실행 (정비 없이 전투만). 멀티 오케스트레이터와 공유.
 * 사전 조건: 스토어에 towers/money/lives/wave 세팅 완료, fake timers 활성.
 */
export function runOneWave(opts: {
  stepSec?: number;
  maxSimSecPerWave?: number;
  policy: BotPolicy;
}): Promise<{ ended: boolean; simSec: number }> {
  return runOneWaveCore({ ...opts, advance: viAdvance });
}

export interface SingleRunOptions {
  seed: number;
  policy: BotPolicy;
  mapId: string;
  difficulty: Difficulty;
  maxWaves?: number;
  stepSec?: number;
  /** 웨이브당 시뮬 시간 상한(게임 내 초). 초과 = 교착으로 판단하고 중단 기록. */
  maxSimSecPerWave?: number;
}

export async function runSingleGame(opts: SingleRunOptions): Promise<SingleRunResult> {
  const {
    seed, policy, mapId, difficulty,
    maxWaves = 50, stepSec = 0.1, maxSimSecPerWave = 600,
  } = opts;

  setRngSource(mulberry32(seed));
  vi.useFakeTimers({ now: 1_760_000_000_000 });

  const result: SingleRunResult = {
    persona: policy.name, mapId, difficulty, seed,
    wavesCleared: 0, victory: false, gameOver: false, aborted: null,
    livesLeft: 0, finalGold: 0, waveRecords: [], finalTeam: [],
  };

  try {
    const store = () => useGameStore.getState();

    // 리셋 (reset 내부의 dynamic import 완료 대기)
    store().reset();
    await vi.advanceTimersByTimeAsync(1);
    await flushAsync();
    GameManager.getInstance().resetState();
    WaveSystem.getInstance().cancelPendingSpawns();

    store().setMap(mapId);
    store().setDifficulty(difficulty);
    useGameStore.setState({ gameSpeed: 1, isPaused: false });

    for (let targetWave = 1; targetWave <= maxWaves; targetWave++) {
      // ── 정비 페이즈 ────────────────────────────────────────────────
      await resolveQueues(policy);
      await policy.prepare();
      await flushAsync();
      syncTeraTypes();

      const goldStart = store().money;
      const livesStart = store().lives;

      // ── 웨이브 실행 (GameLayout.handleStartWave + 전투 루프) ───────
      const { ended, simSec } = await runOneWave({ stepSec, maxSimSecPerWave, policy });

      const s = store();
      result.waveRecords.push({
        wave: targetWave,
        livesLost: livesStart - s.lives,
        goldStart,
        goldEnd: s.money,
        simSeconds: Math.round(simSec * 10) / 10,
        towersAlive: s.towers.filter(t => !t.isFainted).length,
      });

      if (s.gameOver) { result.gameOver = true; break; }
      if (!ended) { result.aborted = `wave-${targetWave}-stuck`; break; }
      result.wavesCleared = targetWave;
      if (s.wave50Clear || s.storyClear) { result.victory = true; break; }
    }

    const fin = store();
    result.livesLeft = fin.lives;
    result.finalGold = fin.money;
    result.finalTeam = fin.towers.map(t => ({
      name: t.displayName, level: t.level, heldItem: t.heldItem,
    }));
    return result;
  } finally {
    // 다음 실행을 위한 정리
    try { WaveSystem.getInstance().cancelPendingSpawns(); } catch { /* ignore */ }
    vi.useRealTimers();
    setRngSource(null);
  }
}
