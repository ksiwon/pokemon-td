// src/ai/engine/seatEngine.ts
// AI 좌석 엔진 — 한 판의 AI 여럿을 **실제 게임 엔진**으로 굴린다.
//
// 예전 AI(services/AIPlayer.ts 의 옛 구현)는 웨이브를 치르지 않았다. 몇 초 기다렸다가 간이 공식
// (적 타입은 늘 노멀, 사거리·경로·배치 무시)으로 라이프 손실을 지어냈고, 상점·물약·사탕·지닌도구·
// 테라·알바를 하나도 쓰지 못했다. 타워는 맵 왼쪽 위 빈칸부터 채웠다.
//
// 지금은 사람과 같은 코드(GameManager·WaveSystem·gameStore)로 같은 웨이브를 치른다. 두뇌는 밸런스 시뮬의
// 사람 모델 봇(src/ai/brain/policy.ts)이다. 엔진이 싱글턴(전역 스토어)이라, 좌석마다 스토어 스냅샷을
// 갈아 끼워 가며 **차례로** 돌린다(sim/multi/orchestrator 와 같은 방식 — 결과는 병렬과 동치).
//
// ⚠ 전역 스토어를 만진다. 게임에서는 웹 워커(src/ai/worker) 안에서만 돈다 — 사람의 게임과 모듈 인스턴스가
//   갈려 있어야 한다. 시뮬은 같은 프로세스에서 직접 부른다(사람 쪽도 봇이라 스냅샷 교체로 충분하다).
// ⚠ 모든 작업은 한 줄로 세워 실행한다(run). 두 좌석의 정비가 await 사이에 섞이면 스토어가 엉킨다.

import { useGameStore } from '../../store/gameStore';
import { GameManager } from '../../game/GameManager';
import { WaveSystem } from '../../game/WaveSystem';
import { buildTowerDetails } from '../../game/towerFactory';
import { fromWireAbility } from '../../utils/abilities';
import type { GamePokemon } from '../../types/game';
import type { TowerDetail } from '../../types/multiplayer';
import { makePolicy, type BotPolicy } from '../brain/policy';
import type { AIProfile } from '../profiles';
import { chooseFormation, type WirePlacement, toWirePlacements } from '../formation';
import { flushAsync, resolveQueues, runOneWave, noAdvance, type AdvanceFn } from './waveRunner';

/** 좌석 하나의 스토어 상태 — 웨이브 사이(적·투사체 없음)에 찍으므로 이것으로 충분하다. */
interface SeatSnapshot {
  towers: GamePokemon[];
  money: number;
  lives: number;
  wave: number;
  heldItemInventory: string[];
  availableItems: unknown[];
  pendingWorkWithdrawIds: string[];
  gameTime: number;
}

/** 다른 좌석에서 이어받을 때의 시작 상태(서버에 있던 그 자리). */
export interface SeatAdopt {
  money?: number;
  lives?: number;
  /** 마지막으로 끝낸 라운드(웨이브). */
  wave?: number;
  towerDetails?: TowerDetail[];
}

export interface SeatState {
  money: number;
  lives: number;
  wave: number;
  towers: number;
  alive: boolean;
}

export interface WaveOutcome extends SeatState {
  livesLost: number;
  /** 이 웨이브가 게임 시간으로 걸린 초 — 결과를 알릴 시점을 사람의 웨이브 길이에 맞추는 데 쓴다. */
  simSec: number;
  details: TowerDetail[];
}

interface Seat {
  id: string;
  profile: AIProfile;
  persona: string;
  policy: BotPolicy;
  snap: SeatSnapshot;
  /** 정비를 마친 라운드 — 같은 라운드에 두 번 정비하지 않는다. */
  preparedRound: number;
  /** 웨이브를 치른 라운드 — 같은 라운드를 두 번 치르지 않는다(보상 이중 수령 방지). */
  playedRound: number;
}

const T = 64;

function take(): SeatSnapshot {
  const s = useGameStore.getState();
  return structuredClone({
    towers: s.towers, money: s.money, lives: s.lives, wave: s.wave,
    heldItemInventory: s.heldItemInventory, availableItems: s.availableItems as unknown[],
    pendingWorkWithdrawIds: s.pendingWorkWithdrawIds, gameTime: s.gameTime,
  });
}

function load(sn: SeatSnapshot) {
  useGameStore.setState({
    towers: structuredClone(sn.towers),
    money: sn.money,
    lives: sn.lives,
    wave: sn.wave,
    heldItemInventory: [...sn.heldItemInventory],
    availableItems: structuredClone(sn.availableItems) as any,
    pendingWorkWithdrawIds: [...sn.pendingWorkWithdrawIds],
    gameTime: sn.gameTime,
    enemies: [], projectiles: [],
    isWaveActive: false, isSpawning: false, isPaused: false,
    gameOver: false, victory: false, wave50Clear: false, storyClear: false,
    skillChoiceQueue: [], evolutionConfirmQueue: [],
    clerkOrScoutPromptQueue: [], waveEndItemPick: null,
    combo: 0,
  });
  useGameStore.getState().updateActiveSynergies();
}

/**
 * 서버의 타워 상세(와이어 형식) → 엔진이 굴릴 수 있는 타워.
 * GameLayout 의 재접속 복원과 같은 규칙(특성 원본을 되살려야 다음 업로드에서 파생값이 0이 되지 않는다).
 */
export function towerFromDetail(td: TowerDetail, index: number, seatId: string): GamePokemon {
  const tile = { x: Math.floor((td.position?.x ?? 0) / T), y: Math.floor((td.position?.y ?? 0) / T) };
  return {
    id: `ai-${seatId}-adopt-${index}`,
    pokemonId: td.pokemonId,
    basePokemonId: td.pokemonId,
    displayName: td.name,
    name: td.name,
    level: td.level,
    experience: 0,
    sprite: td.sprite,
    position: { x: tile.x * T + T / 2, y: tile.y * T + T / 2 },
    currentHp: td.currentHp,
    maxHp: td.maxHp,
    isFainted: !!td.isFainted,
    attack: td.attack ?? td.level * 10,
    baseAttack: td.attack ?? td.level * 10,
    defense: td.defense ?? td.level * 5,
    specialAttack: td.specialAttack ?? td.level * 8,
    specialDefense: td.specialDefense ?? td.level * 5,
    speed: td.speed ?? 50,
    types: td.types?.length ? td.types : ['normal'],
    range: 3,
    equippedMoves: (td.equippedMoves ?? []).map(m => ({ ...m, currentCooldown: 0 })),
    rejectedMoves: [],
    sellValue: td.level * 20,
    kills: 0,
    damageDealt: 0,
    ability: fromWireAbility(td.ability) ?? ('' as any),
    targetEnemyId: null,
  } as GamePokemon;
}

export class SeatEngine {
  private seats = new Map<string, Seat>();
  private base: SeatSnapshot | null = null;
  private chain: Promise<unknown> = Promise.resolve();
  private readonly advance: AdvanceFn;

  constructor(private readonly mapId: string, opts?: { advance?: AdvanceFn }) {
    this.advance = opts?.advance ?? noAdvance;
  }

  /** 작업을 한 줄로 세운다 — 앞 작업이 실패해도 다음 작업은 돈다. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.catch(() => undefined);
    return next;
  }

  /** 엔진 초기화(판마다 한 번). 맵을 깔고 빈 시작 상태(500G·50라이프·빈 보드)를 찍어 둔다. */
  init(): Promise<void> {
    return this.run(async () => {
      const store = () => useGameStore.getState();
      store().reset();
      await this.advance(1);
      await flushAsync();
      GameManager.getInstance().resetState();
      WaveSystem.getInstance().cancelPendingSpawns();
      store().setMap(this.mapId);
      useGameStore.setState({ gameSpeed: 1, isPaused: false, money: 500, lives: 50 });
      this.base = take();
    });
  }

  hasSeat(seatId: string): boolean { return this.seats.has(seatId); }
  seatIds(): string[] { return [...this.seats.keys()]; }

  /** 좌석을 연다. 이미 있으면 그대로 둔다(멱등). */
  addSeat(seatId: string, profile: AIProfile, persona: string, adopt?: SeatAdopt): Promise<void> {
    return this.run(async () => {
      if (this.seats.has(seatId)) return;
      if (!this.base) throw new Error('SeatEngine.init() first');
      const snap = structuredClone(this.base);
      if (adopt) {
        if (adopt.money !== undefined) snap.money = adopt.money;
        if (adopt.lives !== undefined) snap.lives = adopt.lives;
        if (adopt.wave !== undefined) snap.wave = adopt.wave;
        if (adopt.towerDetails?.length) {
          snap.towers = adopt.towerDetails.slice(0, 6).map((td, i) => towerFromDetail(td, i, seatId));
        }
      }
      this.seats.set(seatId, {
        id: seatId, profile, persona,
        policy: makePolicy(persona, profile.skill, profile.knobs),
        snap,
        preparedRound: -1,
        playedRound: adopt?.wave ?? 0,
      });
    });
  }

  removeSeat(seatId: string): void { this.seats.delete(seatId); }

  private seat(seatId: string): Seat {
    const s = this.seats.get(seatId);
    if (!s) throw new Error(`unknown seat ${seatId}`);
    return s;
  }

  private stateOf(s: Seat): SeatState {
    return {
      money: s.snap.money, lives: s.snap.lives, wave: s.snap.wave,
      towers: s.snap.towers.length, alive: s.snap.lives > 0,
    };
  }

  /**
   * 정비 — 웨이브 `round` 를 앞둔 상점·배치·아이템. 같은 라운드는 한 번만.
   * 사람은 웨이브 사이 대기 시간에 정비한다. AI도 그때 부른다.
   */
  prepare(seatId: string, round: number): Promise<SeatState & { details: TowerDetail[] }> {
    return this.run(async () => {
      const s = this.seat(seatId);
      if (s.preparedRound < round && s.snap.lives > 0) {
        load(s.snap);
        useGameStore.setState({ wave: round - 1 });
        await resolveQueues(s.policy);
        await s.policy.prepare();
        await flushAsync();
        s.snap = take();
        s.preparedRound = round;
      }
      return { ...this.stateOf(s), details: buildTowerDetails(s.snap.towers) };
    });
  }

  /** 웨이브 `round` 를 실제로 치른다. 정비를 안 했으면 먼저 한다. 같은 라운드는 한 번만. */
  playWave(seatId: string, round: number): Promise<WaveOutcome> {
    return this.run(async () => {
      const s = this.seat(seatId);
      if (s.playedRound >= round || s.snap.lives <= 0) {
        return { ...this.stateOf(s), livesLost: 0, simSec: 0, details: buildTowerDetails(s.snap.towers) };
      }
      load(s.snap);
      useGameStore.setState({ wave: round - 1 });
      if (s.preparedRound < round) {
        await resolveQueues(s.policy);
        await s.policy.prepare();
        await flushAsync();
        s.preparedRound = round;
      }
      const livesBefore = useGameStore.getState().lives;
      const { simSec } = await runOneWave({ policy: s.policy, advance: this.advance });
      await resolveQueues(s.policy);
      const st = useGameStore.getState();
      // 웨이브가 끝나면 사람의 게임처럼 다음 라운드 번호로 맞춰 둔다(nextWave 가 올렸다).
      s.snap = take();
      s.snap.wave = round;
      s.playedRound = round;
      return {
        ...this.stateOf(s),
        livesLost: Math.max(0, livesBefore - st.lives),
        simSec,
        details: buildTowerDetails(s.snap.towers),
      };
    });
  }

  /** 배틀 보상·부전승 보너스 — 서버가 정산한 값을 좌석에 반영한다(라이프 0~50). */
  applyReward(seatId: string, gold: number, lives: number): Promise<SeatState> {
    return this.run(async () => {
      const s = this.seat(seatId);
      s.snap.money = Math.max(0, s.snap.money + gold);
      s.snap.lives = Math.max(0, Math.min(50, s.snap.lives + lives));
      return this.stateOf(s);
    });
  }

  /** 서버 값으로 돈·라이프를 맞춘다(인계·재접속 뒤 어긋났을 때). */
  syncMoneyLives(seatId: string, money: number, lives: number): Promise<SeatState> {
    return this.run(async () => {
      const s = this.seat(seatId);
      s.snap.money = money;
      s.snap.lives = lives;
      return this.stateOf(s);
    });
  }

  state(seatId: string): SeatState { return this.stateOf(this.seat(seatId)); }

  details(seatId: string): TowerDetail[] { return buildTowerDetails(this.seat(seatId).snap.towers); }

  /** 아레나 진형 — 상대 팀(공개 정보)에 맞춰 고른다. 탐색 예산은 난이도 프로필이 정한다. */
  formation(seatId: string, oppTeam: TowerDetail[], mySide: 'L' | 'R', seed: number): Promise<WirePlacement[]> {
    return this.run(async () => {
      const s = this.seat(seatId);
      const mine = buildTowerDetails(s.snap.towers);
      const place = chooseFormation(mine, oppTeam, mySide, s.profile.formation, seed);
      return toWirePlacements(place);
    });
  }
}
