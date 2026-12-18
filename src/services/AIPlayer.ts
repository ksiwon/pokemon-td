// src/services/AIPlayer.ts
// AI 플레이어 — [AI-V2] 실제 게임 엔진으로 웨이브를 치르는 AI.
// ──────────────────────────────────────────────────────────────────
// 예전 AI(LegacyAIPlayer)는 웨이브를 근사식으로 계산하고 상점도 점수표로 골랐다. 그래서 '어려움'도
// 타입 상성·배치·아이템을 몰랐다. 새 AI는 다르다:
//   · 두뇌   — 밸런스 시뮬의 '사람 모델' 봇(src/ai/brain/policy.ts). 사람과 같은 상점·리롤·진화·아이템·배치 규칙.
//   · 엔진   — 웹 워커 안의 두 번째 게임 엔진(src/ai/engine/seatEngine.ts). 사람과 **같은 웨이브 코드**로 싸운다.
//   · 진형   — 아레나 직전, 상대의 공개된 팀 구성을 보고 진형을 고른다(src/ai/formation.ts). 상대의 배치·전투 시드는 보지 않는다.
//   · 난이도 — 판단의 질만 다르다(src/ai/profiles.ts). 돈·성장에 덤은 없다.
//
// 이 파일은 그 엔진과 서버(RTDB) 사이의 어댑터다. 서버 흐름은 예전 AI와 같다:
//   waiting_wave/shopping → 정비(prepare) 후 보드·돈 업로드
//   wave                  → 엔진이 웨이브를 치름 → 사람이 그 웨이브를 치를 만한 시간만큼 기다렸다가 결과 업로드
//   waiting_battle        → 보드 강제 업로드 + 웨이브 완료 표시
//   battle                → (상대가 사람이면) 진형 제출. 보상·부전승은 서버 트랜잭션이 이미 반영 — 로컬만 맞춘다.
//
// 엔진이 실패하면(워커 로드 실패 등) 그 자리는 예전 AI가 서버 상태를 이어받아 계속한다 — 판이 멈추지 않게.

import { multiplayerService } from './MultiplayerService';
import type { AIDifficulty, GamePhase, MultiplayerGameState, TowerDetail } from '../types/multiplayer';
import { getAIEngine, peekAIEngine, resetAIEngine, type AIEngineClient } from '../ai/engineClient';
import { AI_PROFILES } from '../ai/profiles';
import { LegacyAIPlayer } from './LegacyAIPlayer';

/** 아레나 준비 시간(초) — TFTBattleArena.PREP_TIME 과 같다. 진형은 이 안에 내야 상대 화면이 받는다. */
const PREP_SEC = 30;
/** 웨이브 결과를 알리기까지 기다리는 실제 시간의 하한·상한(ms). */
const PACE_MIN_MS = 4_000;
const PACE_MAX_MS = 30_000;

interface Runner { start(): void; stop(): void }

class EngineAIPlayer implements Runner {
  private isRunning = false;
  private isAlive = true;
  private currentPhase: GamePhase | null = null;
  private gameStateSub: (() => void) | null = null;
  private phaseSub: (() => void) | null = null;
  private engine: AIEngineClient | null = null;
  private lastAppliedBattleRound = -1;
  private lastAppliedByeRound = -1;
  private lastProcessedRound = -1;
  private waveProcessing = false;
  private formationRound = -1;
  private lastDetails: TowerDetail[] = [];
  private failed = false;

  constructor(
    private readonly roomId: string,
    private readonly playerId: string,
    private readonly difficulty: AIDifficulty,
    private readonly mapId: string,
    private readonly onFatal: (err: unknown) => void,
  ) {}

  start() {
    if (this.isRunning) return;
    this.isRunning = true;
    this.boot()
      .then(() => { if (this.isRunning) this.subscribe(); })
      .catch(err => this.fail(err));
  }

  stop() {
    this.isRunning = false;
    if (this.gameStateSub) { this.gameStateSub(); this.gameStateSub = null; }
    if (this.phaseSub) { this.phaseSub(); this.phaseSub = null; }
    multiplayerService.dropPendingFor(this.roomId, this.playerId);
    this.engine?.request({ kind: 'removeSeat', matchKey: this.roomId, seatId: this.playerId }).catch(() => {});
  }

  /** 엔진이 죽었다 — 이 자리를 예전 AI에게 넘긴다(한 번만). */
  private fail(err: unknown) {
    if (this.failed || !this.isRunning) return;
    this.failed = true;
    console.warn(`[AI:${this.playerId}] engine failed — falling back to legacy AI`, err);
    this.stop();
    resetAIEngine();
    this.onFatal(err);
  }

  private req<T>(p: Promise<T>): Promise<T> {
    return p.catch(err => { this.fail(err); throw err; });
  }

  /** 서버에 있는 그 자리의 상태를 엔진 좌석으로 가져온다(새 판이면 초기값 500/50/빈 보드). */
  private async boot() {
    const seat = await multiplayerService.getPlayerStateForRejoin(this.roomId, this.playerId).catch(() => null);
    this.engine = getAIEngine();
    await this.engine.request({ kind: 'open', matchKey: this.roomId, mapId: this.mapId });
    await this.engine.request({
      kind: 'addSeat', matchKey: this.roomId, seatId: this.playerId, difficulty: this.difficulty,
      adopt: seat ? {
        money: seat.money, lives: seat.lives,
        // 이번 라운드 웨이브를 이미 끝냈으면 그 라운드까지 친 것으로 본다(같은 웨이브를 두 번 치르지 않게).
        wave: seat.waveCompleted ? seat.currentRound : Math.max(0, (seat.wave ?? 0)),
        towerDetails: seat.towerDetails,
      } : undefined,
    });
    if (seat) {
      this.isAlive = seat.isAlive;
      this.lastAppliedBattleRound = seat.currentRound;
      this.lastAppliedByeRound = seat.currentRound;
      if (seat.waveCompleted) this.lastProcessedRound = seat.currentRound;
      this.lastDetails = seat.towerDetails ?? [];
    }
  }

  private subscribe() {
    this.gameStateSub = multiplayerService.onGameStateUpdate(this.roomId, players => {
      const me = players.find(p => p.userId === this.playerId);
      if (!me) return;
      this.isAlive = me.isAlive;
      if (!this.isAlive) this.stop();
    });
    this.phaseSub = multiplayerService.onGameStateUpdateWithPhase(this.roomId, state => {
      if (!state || !this.isRunning || !this.isAlive) return;
      const prev = this.currentPhase;
      this.currentPhase = state.currentPhase;
      if (prev !== this.currentPhase) this.onPhaseChange(state);
    });
  }

  private onPhaseChange(state: MultiplayerGameState) {
    const round = state.currentRound;

    // 배틀 보상 — 서버 트랜잭션이 이미 서버 값을 바꿨다. 엔진 좌석만 맞춘다(다시 올리면 이중 적용).
    if (this.lastAppliedBattleRound < round) {
      const r = (state.battleResults || []).find(x =>
        x.roundNumber === round && (x.player1Id === this.playerId || x.player2Id === this.playerId));
      if (r) {
        this.lastAppliedBattleRound = round;
        const reward = this.playerId === r.player1Id ? r.rewardP1 : r.rewardP2;
        if (reward) this.reward(reward.gold, reward.lives);
      }
    }
    // 부전승 +50 — 마찬가지로 서버는 이미 반영.
    if ((this.currentPhase === 'battle' || this.currentPhase === 'waiting_battle')
      && state.roundMatchups?.skipPlayerId === this.playerId && this.lastAppliedByeRound < round) {
      this.lastAppliedByeRound = round;
      this.reward(50, 0);
    }

    switch (this.currentPhase) {
      case 'waiting_wave':
      case 'shopping':
        this.prepare(round + 1);
        break;
      case 'wave':
        if (!this.waveProcessing && round !== this.lastProcessedRound) {
          this.waveProcessing = true;
          this.lastProcessedRound = round;
          this.handleWave(round)
            .catch(err => console.error(`[AI:${this.playerId}] wave error`, err))
            .finally(() => { this.waveProcessing = false; });
        }
        break;
      case 'waiting_battle':
        this.forcePush();
        setTimeout(() => { if (this.isRunning && this.isAlive) this.forcePush(); }, 2000);
        if (round === this.lastProcessedRound) {
          multiplayerService.markWaveCompleted(this.roomId, this.playerId).catch(err => console.warn(`[AI:${this.playerId}] markWaveCompleted failed:`, err));
        }
        break;
      case 'battle':
        this.submitFormation(state).catch(err => console.warn(`[AI:${this.playerId}] formation skipped`, err));
        break;
    }
  }

  private reward(gold: number, lives: number) {
    if (!this.engine) return;
    this.req(this.engine.request({ kind: 'reward', matchKey: this.roomId, seatId: this.playerId, gold, lives }))
      .catch(() => {});
  }

  /** 웨이브 사이 정비 — 상점·배치·아이템. 결과 보드와 돈을 올린다. */
  private prepare(round: number) {
    if (!this.engine) return;
    const t0 = Date.now();
    this.req(this.engine.request({ kind: 'prepare', matchKey: this.roomId, seatId: this.playerId, round }))
      .then(res => {
        console.debug(`[AI:${this.playerId}] R${round} prepared in ${Date.now() - t0}ms (${res.towers} towers, ${res.money}G)`);
        if (!this.isRunning || !this.isAlive) return;
        this.lastDetails = res.details;
        multiplayerService.updatePlayerTowerDetails(this.roomId, this.playerId, res.details);
        multiplayerService.updatePlayerState(this.roomId, this.playerId, {
          money: res.money, towers: res.towers,
        }).catch(err => console.warn(`[AI:${this.playerId}] updatePlayerState failed:`, err));
      })
      .catch(() => {});
  }

  private async handleWave(round: number) {
    if (!this.engine || !this.isAlive) return;
    const t0 = Date.now();
    const out = await this.req(this.engine.request({ kind: 'playWave', matchKey: this.roomId, seatId: this.playerId, round }));
    if (!this.isRunning) return;
    console.debug(`[AI:${this.playerId}] R${round} computed in ${Date.now() - t0}ms (game ${out.simSec.toFixed(0)}s, -${out.livesLost}L)`);

    // 사람은 이 웨이브를 게임 시간 simSec 동안 치른다(배속을 켜면 더 짧다). 결과를 그보다 일찍 알리면
    // '결과를 이미 아는' AI가 되고, 너무 늦으면 모두가 기다린다.
    const pace = AI_PROFILES[this.difficulty]?.paceScale ?? 0.3;
    const want = Math.min(PACE_MAX_MS, Math.max(PACE_MIN_MS, out.simSec * 1000 * pace));
    const wait = want - (Date.now() - t0);
    if (wait > 0) await delay(wait + Math.random() * 1500);
    if (!this.isRunning || !this.isAlive) return;

    this.lastDetails = out.details;
    if (out.lives <= 0) {
      this.isAlive = false;
      // isAlive 는 playerDefeated 가 확정한다(순위 처리). 먼저 쓰면 'already dead' 로 건너뛴다.
      await multiplayerService.updatePlayerState(this.roomId, this.playerId, {
        wave: round, lives: 0, money: out.money, towers: out.towers,
      }).catch(err => console.warn(`[AI:${this.playerId}] updatePlayerState(defeat) failed:`, err));
      await multiplayerService.playerDefeated(this.roomId, this.playerId);
      this.stop();
      return;
    }
    try {
      await multiplayerService.updatePlayerState(this.roomId, this.playerId, {
        wave: round, lives: out.lives, money: out.money, towers: out.towers, isAlive: true,
      });
      multiplayerService.updatePlayerTowerDetails(this.roomId, this.playerId, out.details);
    } finally {
      if (this.isAlive && this.isRunning) {
        await multiplayerService.markWaveCompleted(this.roomId, this.playerId)
          .catch(err => console.error(`[AI:${this.playerId}] markWaveCompleted failed`, err));
      }
    }
  }

  private forcePush() {
    if (this.lastDetails.length === 0) return;
    multiplayerService.forcePushTowerDetailsFull(this.roomId, this.playerId, this.lastDetails)
      .catch(err => console.error(`[AI:${this.playerId}] forcePush failed`, err));
  }

  /**
   * 아레나 진형 — 상대가 사람일 때만(AI끼리는 진형 없이 담당이 계산한다: BattlePhaseUI.executeBattles).
   * 보는 것: 상대 팀 구성(누구나 보는 공개 정보). 보지 않는 것: 상대의 배치·전투 시드.
   */
  private async submitFormation(state: MultiplayerGameState) {
    const round = state.currentRound;
    if (!this.engine || this.formationRound === round) return;
    const match = state.roundMatchups?.matches.find(m => m.player1Id === this.playerId || m.player2Id === this.playerId);
    if (!match) return;
    const oppId = match.player1Id === this.playerId ? match.player2Id : match.player1Id;
    if (oppId.startsWith('ai_')) return;
    this.formationRound = round;

    const mySide: 'L' | 'R' = match.player1Id === this.playerId ? 'L' : 'R';
    const all = await multiplayerService.getAllTowerDetailsOnce(this.roomId);
    const oppTeam = all.get(oppId) ?? [];
    if (oppTeam.length === 0) return;
    let seed = round * 2654435761;
    for (let i = 0; i < this.playerId.length; i++) seed = Math.imul(seed ^ this.playerId.charCodeAt(i), 16777619);
    const t0 = Date.now();
    const placements = await this.req(this.engine.request({
      kind: 'formation', matchKey: this.roomId, seatId: this.playerId, oppTeam, mySide, seed: seed >>> 0,
    }));
    console.debug(`[AI:${this.playerId}] R${round} formation in ${Date.now() - t0}ms`);
    if (!this.isRunning || this.currentPhase !== 'battle' || placements.length === 0) return;
    // 준비 시간이 지나 상대 화면이 이미 진형을 확정했으면 보내도 쓰이지 않는다 — 그래도 해는 없다.
    if (state.battleStartTime) {
      const now = Date.now() + multiplayerService.getServerTimeOffset();
      if (now > state.battleStartTime + PREP_SEC * 1000) console.warn(`[AI:${this.playerId}] formation late`);
    }
    await multiplayerService.submitTFTPlacements(this.roomId, this.playerId, placements);
  }
}

// ─── AIPlayerManager ──────────────────────────────────────────
class AIPlayerManager {
  private players = new Map<string, Runner>();
  private rooms = new Set<string>();

  /** 중복 시작 방지 — 담당 이전 시 안전하게 다시 부를 수 있다. */
  startAI(roomId: string, playerId: string, difficulty: AIDifficulty, mapId: string) {
    if (this.players.has(playerId)) return;
    this.rooms.add(roomId);
    const runner: Runner = new EngineAIPlayer(roomId, playerId, difficulty, mapId, () => {
      // 엔진이 죽으면(워커 로드 실패 등) 같은 자리를 예전 AI로 이어 간다 — 서버 상태를 물려받는다.
      if (this.players.get(playerId) !== runner) return;
      const legacy = new LegacyAIPlayer(roomId, playerId, difficulty, mapId);
      this.players.set(playerId, legacy);
      legacy.start();
    });
    this.players.set(playerId, runner);
    runner.start();
    console.log(`[AIManager] Started AI ${playerId} (${difficulty})`);
  }

  stopAI(playerId: string) {
    this.players.get(playerId)?.stop();
    this.players.delete(playerId);
  }

  stopAll() {
    this.players.forEach(ai => ai.stop());
    this.players.clear();
    // 판을 접는다 — 워커의 엔진 상태도 버린다.
    const engine = peekAIEngine();
    for (const roomId of this.rooms) engine?.request({ kind: 'close', matchKey: roomId }).catch(() => {});
    this.rooms.clear();
  }
}

export const aiPlayerManager = new AIPlayerManager();

// AI 대전을 접을 때 서비스가 AI 를 먼저 세울 수 있게 등록해 둔다(MultiplayerService.clearCurrentRoom).
multiplayerService.registerAIStopper(() => aiPlayerManager.stopAll());

function delay(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
