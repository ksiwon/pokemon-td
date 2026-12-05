// src/ai/engine/waveRunner.ts
// 헤드리스 웨이브 러너 — 실제 게임 코드(GameManager/WaveSystem/gameStore)를 렌더링 없이 구동한다.
// 원래 sim/single/runner.ts 에 있던 것을 옮겼다. 게임의 AI(웹 워커)와 밸런스 시뮬이 같은 코드를 쓴다.
//
// 재현하는 오케스트레이션(원래 UI 컴포넌트가 하던 일):
//   - GameLayout.handleStartWave: nextWave() + WaveSystem.startWave()
//   - GameCanvas 테라 동기화: activeTeraTiles ↔ tower.teraType
//   - SkillPicker: 기술 교체/거절 (봇 정책)
//   - EvolutionConfirmModal: 진화 수락 (항상 첫 옵션)
//   - WaveEndPicker: 무료 아이템 픽 (봇 정책)
//   - WorkMilestoneModal(clerkOrScoutPrompt): 알바 지속(봇: 항상 지속)
//
// 시간: 게임 코드 몇 곳이 setTimeout 을 쓴다(통계 flush 등). 시뮬은 vitest 가짜 타이머로 그 시간을
//   흘려야 결정론이 선다 → `advance` 로 주입한다. 워커(실게임 AI)는 실제 타이머라 기다릴 것이 없다.
//
// ⚠ 전역 스토어를 만진다 — 사람의 게임과 같은 모듈 인스턴스에서 부르면 안 된다(워커 안에서만).

import { useGameStore } from '../../store/gameStore';
import { GameManager } from '../../game/GameManager';
import { WaveSystem } from '../../game/WaveSystem';
import { getMapById, activeTeraTiles } from '../../data/maps';
import type { BotPolicy } from '../brain/policy';

const T = 64;

/** 가짜 타이머를 흘리는 함수(시뮬) — 워커에서는 아무것도 하지 않는다. */
export type AdvanceFn = (ms: number) => Promise<void>;
export const noAdvance: AdvanceFn = async () => { /* 실제 타이머 */ };

export async function flushAsync(times = 12) {
  for (let i = 0; i < times; i++) await Promise.resolve();
}

/** GameCanvas 테라 동기화 이펙트 재현 */
export function syncTeraTypes() {
  const st = useGameStore.getState();
  const map = getMapById(st.currentMap);
  const active = activeTeraTiles(map, st.wave, st.isWaveActive);
  for (const tower of st.towers) {
    const tx = Math.floor(tower.position.x / T);
    const ty = Math.floor(tower.position.y / T);
    const want = active.find(t2 => t2.x === tx && t2.y === ty)?.type;
    if (tower.teraType !== want) st.updateTower(tower.id, { teraType: want });
  }
}

/** 봇이 처리해야 하는 모달 큐(기술/진화/알바/웨이브끝픽) 전부 해소 */
export async function resolveQueues(policy: BotPolicy) {
  const store = () => useGameStore.getState();

  // 기술 교체 제안
  let guard = 0;
  while (store().skillChoiceQueue.length > 0 && guard++ < 50) {
    const choice = store().skillChoiceQueue[0];
    const tower = store().towers.find(t => t.id === choice.towerId);
    // 제안 묶음에서 정책이 기술을 고른다 (SkillPicker에서 사람이 고르는 것과 동일)
    const newMove = tower && policy.pickBestMove
      ? policy.pickBestMove(tower, choice.newMoves)
      : choice.newMoves[0];
    if (tower && newMove) {
      if (policy.acceptMove(tower, newMove)) {
        store().updateTower(tower.id, { equippedMoves: [newMove] });
      } else {
        store().updateTower(tower.id, {
          rejectedMoves: [...(tower.rejectedMoves || []), ...choice.newMoves.map(m => m.name)],
        });
      }
    }
    store().removeCurrentSkillChoice();
  }

  // 진화 확인 — 항상 첫 옵션 수락 (실플레이 기본)
  guard = 0;
  while (store().evolutionConfirmQueue.length > 0 && guard++ < 20) {
    const q = store().evolutionConfirmQueue[0];
    const opt = q.evolutionOptions[0];
    if (opt) {
      await store().evolvePokemon(q.towerId, undefined, opt.targetId);
      await flushAsync();
    } else {
      store().removeEvolutionConfirm();
    }
    // evolvePokemon이 큐에서 제거함 — 실패 시 무한루프 방지
    if (store().evolutionConfirmQueue[0]?.towerId === q.towerId) {
      store().removeEvolutionConfirm();
    }
  }

  // 알바 지속 프롬프트 — 항상 지속(withdraw=false)
  guard = 0;
  while (store().clerkOrScoutPromptQueue.length > 0 && guard++ < 20) {
    const p = store().clerkOrScoutPromptQueue[0];
    store().resolveClerkOrScoutPrompt(p.towerId, false);
  }

  // 웨이브끝 무료 픽
  const pick = store().waveEndItemPick;
  if (pick && pick.length > 0) {
    const sel = policy.pickWaveEndItem(pick, store().towers);
    if (sel) {
      const t = (sel.item.type as string);
      if (t === 'mega-stone' || t === 'max-mushroom') {
        if (sel.towerId) {
          await store().evolvePokemon(sel.towerId, sel.item.id);
          await flushAsync();
        }
      } else if (sel.towerId) {
        store().useRewardItem(sel.item.type, sel.towerId);
      }
    }
    store().setWaveEndItemPick(null);
  }
}

/**
 * 한 웨이브 실행 (정비 없이 전투만).
 * 사전 조건: 스토어에 towers/money/lives/wave 세팅 완료.
 */
export async function runOneWave(opts: {
  stepSec?: number;
  maxSimSecPerWave?: number;
  policy: BotPolicy;
  advance?: AdvanceFn;
  /** 웨이브 중 응급조치(물약 등)를 부르지 않는다 — 미리보기 시뮬의 '손 놓은 기준선'용. */
  noCare?: boolean;
}): Promise<{ ended: boolean; simSec: number }> {
  const { stepSec = 0.1, maxSimSecPerWave = 600, policy, advance = noAdvance, noCare = false } = opts;
  const store = () => useGameStore.getState();
  const gm = GameManager.getInstance();

  store().nextWave();
  useGameStore.setState({ isPaused: false });
  WaveSystem.getInstance().startWave(store().wave);
  syncTeraTypes();

  let simSec = 0;
  let ended = false;
  let step = 0;
  while (simSec < maxSimSecPerWave) {
    await advance(stepSec * 1000);
    gm.update(stepSec);
    await flushAsync(4);
    simSec += stepSec;
    step++;

    const s = store();
    if (s.gameOver) { ended = true; break; }
    if (!s.isWaveActive && !s.isSpawning) {
      await advance(600); // statFlush(500ms) 포함 잔여 타이머
      await flushAsync();
      ended = true;
      break;
    }
    if (s.skillChoiceQueue.length > 0 || s.evolutionConfirmQueue.length > 0) {
      await resolveQueues(policy);
    }
    // 웨이브 중 응급조치 훅 (~2초 간격) — 상처약/응급부활
    if (!noCare && policy.duringWave && step % Math.max(1, Math.round(2 / stepSec)) === 0) {
      policy.duringWave();
    }
  }
  return { ended, simSec };
}
