// src/services/RunSaveService.ts
// 싱글·스토리에서 하던 판을 이 기기에 저장한다(「이어하기」). 멀티는 서버가 판을 들고 있어 해당 없음.
//
// 저장하는 때 = **웨이브 사이**. 웨이브 중의 적·투사체·쿨다운은 저장하지 않는다. 웨이브 도중에 끊기면
//   그 웨이브를 시작하기 직전으로 돌아간다. 대신 시계는 되돌리지 않는다 — 새로고침으로 기록을 줄이지 못하게
//   그때까지 흐른 게임 시간을 저장본에 옮겨 적는다(noteMidWaveTime).
// 타워는 **객체를 통째로** 적는다. 필요한 값만 골라 적으면 경험치·판매가·원본 번호처럼 빠지는 값이 생긴다
//   (멀티 재접속 복원이 그랬다).
// 싱글과 스토리는 칸이 따로라 서로를 지우지 않는다. 판이 끝나면(게임 오버·클리어 뒤 나가기) 지운다.
// 검증: sim/app/runSave.sim.ts

import type { GamePokemon, GameState } from '../types/game';
import { readRunLog } from '../game/runLog';
import { getMapById } from '../data/maps';
import { useGameStore } from '../store/gameStore';
import { GameManager } from '../game/GameManager';

export const RUN_SAVE_KEY = 'pokemon-td-run-v1';
const VERSION = 1;
const WRITE_DELAY_MS = 300;

export type RunKind = 'single' | 'story';

/** 스토리 판을 다시 열 때 /game 에 넘길 값(StorySelector 가 넘기는 것과 같다). */
export interface StoryNav {
  mode?: string; chapterId?: string; chapterNumber?: number; totalWaves?: number;
  heroPool?: number[]; enemyTypes?: string[]; bossWave?: number; bossName?: string;
}

/** 웨이브 사이에 의미가 있는 값만. 고르던 보상·기술·진화 창도 이어진다. */
const FIELDS = [
  'wave', 'money', 'lives', 'towers', 'currentMap', 'difficulty', 'gameTime', 'timeOfDay', 'heldItemInventory',
  'waveEndItemPick', 'skillChoiceQueue', 'evolutionConfirmQueue', 'clerkOrScoutPromptQueue', 'pendingWorkWithdrawIds',
  'wave50Clear', 'storyClear', 'storyChapterNumber', 'storyTotalWaves', 'storyEnemyTypes', 'runLog',
] as const;
type Field = (typeof FIELDS)[number];
type RunState = Pick<GameState, Exclude<Field, 'pendingWorkWithdrawIds'>> & { pendingWorkWithdrawIds: string[] };

export interface SavedRun {
  v: number;
  kind: RunKind;
  savedAt: number;
  /** 이 판에서 번 골드 — 한 판 누적 골드 업적이 이어지게. */
  earned: number;
  story: StoryNav | null;
  state: RunState;
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const okTower = (t: unknown): t is GamePokemon => {
  const x = t as GamePokemon | null;
  return !!x && typeof x.id === 'string' && Array.isArray(x.types) && Array.isArray(x.equippedMoves)
    && [x.pokemonId, x.level, x.experience, x.currentHp, x.maxHp, x.attack, x.defense, x.speed, x.position?.x, x.position?.y].every(isNum);
};

/** 저장본을 읽는다. 깨졌거나 모르는 판이면 null — 이어하기가 안 뜰 뿐 게임은 그대로 돈다. */
export function parseRun(raw: string | null, kind: RunKind): SavedRun | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as SavedRun, s = r?.state;
    if (r?.v !== VERSION || r.kind !== kind || !s) return null;
    if (!isNum(s.wave) || s.wave < 1 || !isNum(s.money) || s.money < 0 || !isNum(s.lives) || s.lives < 1 || !isNum(s.gameTime)) return null;
    if (!getMapById(s.currentMap) || !Array.isArray(s.towers) || s.towers.length > 6 || !s.towers.every(okTower)) return null;
    if (kind === 'story' && (!r.story?.chapterId || !isNum(r.story.chapterNumber))) return null;
    for (const k of ['heldItemInventory', 'skillChoiceQueue', 'evolutionConfirmQueue', 'clerkOrScoutPromptQueue', 'pendingWorkWithdrawIds'] as const) {
      if (!Array.isArray(s[k])) (s as unknown as Record<string, unknown>)[k] = [];
    }
    s.runLog = readRunLog(s.runLog);
    r.earned = isNum(r.earned) ? r.earned : 0;
    return r;
  } catch { return null; }
}

export class RunSaveService {
  private account: string | null = null;
  private pending: SavedRun | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private cache = new Map<RunKind, SavedRun | null>();

  constructor(private storage: Storage | null = (() => { try { return localStorage; } catch { return null; } })()) {
    if (typeof window === 'undefined' || !window.addEventListener) return;
    window.addEventListener('pagehide', () => { this.noteMidWaveTime(); this.flush(); });
    window.addEventListener('beforeunload', () => { this.noteMidWaveTime(); this.flush(); });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') { this.noteMidWaveTime(); this.flush(); }
    });
  }

  private key(kind: RunKind): string { return `${RUN_SAVE_KEY}:${kind}::${this.account ?? 'device'}`; }

  /** 계정이 바뀌면 그 계정의 판만 보인다(accountScope 가 부른다). */
  bindAccount(account: string | null): void {
    if (account === null || account === this.account) return;
    this.flush();
    this.account = account;
    this.changed();
  }

  subscribe(cb: () => void): () => void { this.listeners.add(cb); return () => { this.listeners.delete(cb); }; }
  private changed(): void { this.cache.clear(); this.listeners.forEach(l => l()); }

  get(kind: RunKind): SavedRun | null {
    if (!this.cache.has(kind)) {
      let raw: string | null = null;
      try { raw = this.storage?.getItem(this.key(kind)) ?? null; } catch { /* 막힌 저장소 */ }
      this.cache.set(kind, parseRun(raw, kind));
    }
    return this.cache.get(kind) ?? null;
  }

  clear(kind: RunKind): void {
    if (this.pending?.kind === kind) this.pending = null;
    try { this.storage?.removeItem(this.key(kind)); } catch { /* 막힌 저장소 */ }
    this.changed();
  }

  flush(): void {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    const run = this.pending;
    if (!run) return;
    this.pending = null;
    try { this.storage?.setItem(this.key(run.kind), JSON.stringify(run)); }
    catch (err) { console.warn('[RunSave] 저장 실패:', err); }
    this.changed();
  }

  /**
   * 게임 화면이 떠 있는 동안 웨이브 사이의 상태를 따라 적는다.
   * @returns 구독 해제(마지막 상태까지 적는다)
   */
  track(kind: RunKind, story: StoryNav | null): () => void {
    let last: unknown[] = [];
    const onChange = (s: GameState & { pendingWorkWithdrawIds: string[] }, prev?: GameState) => {
      // 메뉴로 나가면 화면이 내려가기 전에 스토어가 먼저 비워진다 — 비우기 직전 상태로 시간을 적는다.
      if (prev?.isWaveActive && s.wave === 0) { this.noteMidWaveTime(prev); return; }
      if (s.gameOver) { if (s.wave > 0) this.clear(kind); return; }
      // 웨이브 0(아직 아무것도 안 했거나 나가면서 비운 상태)은 앞 저장본을 덮지 않는다.
      if (s.wave < 1 || s.isWaveActive) return;
      // 값을 치르고 아직 안 놓은 포켓몬이 손에 있으면 적지 않는다 — 돈만 빠진 채 저장된다.
      if (s.pokemonToPlace) return;
      if (kind === 'story' && s.storyChapterNumber === null) return;
      const now = FIELDS.map(f => s[f]);
      if (now.every((v, i) => v === last[i])) return;
      last = now;
      this.pending = {
        v: VERSION, kind, savedAt: Date.now(), earned: GameManager.getInstance().earnedThisRun(), story,
        state: Object.fromEntries(FIELDS.map((f, i) => [f, now[i]])) as unknown as RunState,
      };
      if (!this.timer) this.timer = setTimeout(() => { this.timer = null; this.flush(); }, WRITE_DELAY_MS);
    };
    const off = useGameStore.subscribe(onChange);
    this.tracking = kind;
    onChange(useGameStore.getState());
    return () => { off(); this.noteMidWaveTime(); this.tracking = null; this.flush(); };
  }
  private tracking: RunKind | null = null;

  /** 웨이브 도중에 떠나면 흐른 시간만 저장본에 옮긴다. */
  private noteMidWaveTime(s: GameState = useGameStore.getState()): void {
    if (!this.tracking || !s.isWaveActive || s.gameOver) return;
    this.flush();
    const run = this.get(this.tracking);
    if (!run || run.state.wave !== s.wave - 1 || run.state.gameTime >= s.gameTime) return;
    this.pending = { ...run, state: { ...run.state, gameTime: s.gameTime } };
    this.flush();
  }

  /** 저장본을 게임에 올린다. 새 판 준비(reset)가 끝난 뒤에 부른다. */
  restore(run: SavedRun): void {
    useGameStore.setState({
      ...run.state,
      isWaveActive: false, gameOver: false, enemies: [], projectiles: [],
      // 보상을 고르는 동안은 멈춰 있고, 고르면 풀린다(WaveEndPicker).
      isPaused: !!run.state.waveEndItemPick || run.state.wave50Clear || run.state.storyClear,
    });
    useGameStore.getState().updateActiveSynergies();
    GameManager.getInstance().resumeRun(run.earned);
  }
}

export const runSaveService = new RunSaveService();
