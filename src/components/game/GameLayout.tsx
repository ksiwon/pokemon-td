// src/components/game/GameLayout.tsx
// ──────────────────────────────────────────────────────────────────
// V9 — 3-Pane DS-Style Redesign
//
// [V9-1] 3열 레이아웃: 좌측(시너지+HUD) | 중앙(맵) | 우측(상점+버튼)
// [V9-2] SynergyTracker와 Shop을 embedded 모드로 패널에 내장
// [V9-3] HUD 정보(골드·목숨·웨이브·포켓몬수)를 좌측 패널에 표시
// [V9-4] 액션 버튼 2×2 DS 스타일 + ☰ 햄버거 / ⚙️ 설정 분리
// [V9-5] 모바일·태블릿 세로화면: 회전 안내 오버레이
// [V9-6] V6 멀티플레이어 로직 전체 보존 (BUG-FIX 적용)
// [V9-7] 멀티 페이즈 정보를 좌측 HUD 영역에 표시
//
// ──── BUG-FIX 목록 (v1.23 → fixed) ──────────────────────────────
// [BUG-1] lastPhase를 let 변수(컴포넌트 레벨)로 선언해 리렌더링마다
//         null 초기화 → useRef로 변경
// [BUG-2] Firebase isAlive 감지 시 p.uid 사용 (실제 필드 p.userId) → 수정
// [BUG-3] AI 호스트 판정 시 (state as any).room 접근 → undefined
//         → multiplayerService.getRoom() 비동기 호출로 복원
// [BUG-4] 로컬 money/lives/wave/towers → Firebase 동기화 누락 → 복원
// [BUG-5] 웨이브 완료 감지 → markWaveCompleted() 호출 누락 → 복원
// [BUG-6] lives <= 0 → playerDefeated() 호출 누락 → 복원
// [BUG-7] 게임 종료 감지를 state.status 로 체크(해당 필드 없음)
//         → onGameStateUpdate + alivePlayers.length 방식으로 복원
// ──────────────────────────────────────────────────────────────────

import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import styled, { keyframes, css } from "styled-components";
import { useTranslation } from "../../i18n";
import { GameCanvas } from "./GameCanvas";
import { PokemonPicker } from "../ui/PokemonPicker";
import { PokemonManager } from "../ui/PokemonManager";
import { Shop } from "../ui/Shop";
import { SynergyBar, BAR_ITEM_H, BAR_ITEM_H_COMPACT } from "../ui/SynergyBar";
import { SynergyDetails } from "../ui/SynergyDetails";

import { AchievementsPanel } from "../modals/Achievements";
import { HallOfFame } from "../modals/HallOfFame";
import { Rankings } from "../modals/Rankings";
import { Settings } from "../modals/Settings";
import { useGameStore, INITIAL_LIVES_SINGLE } from "../../store/gameStore";
import { useShallow } from "zustand/react/shallow";
import { GameManager } from "../../game/GameManager";
import { facilityTilesOfMap } from "../../utils/facility.utils";
import { mapThumbnailById } from "../../data/maps";
import { shopTier } from "../../data/heldItems";
import { WaveSystem } from "../../game/WaveSystem";
import { multiplayerService } from "../../services/MultiplayerService";
import { MultiplayerView } from "../multiplayer/MultiplayerView";
import { MultiplayerGameOverModal } from "../multiplayer/MultiplayerGameOverModal";
import { BattlePhaseUI } from "../multiplayer/BattlePhaseUI";
import { SkillPicker } from "../modals/SkillPicker";
import { WaveEndPicker } from "../modals/WaveEndPicker";
import { Wave50ClearModal } from "../modals/Wave50ClearModal";
import { RunResultModal } from "../modals/RunResultModal";
import { StoryEnding } from "../story/StoryEnding";
import { StoryCrash } from "../story/StoryCrash";
import { crashDue, crashPool } from "../../game/storyCrash";
import { BossCutIn } from "./BossCutIn";
import { WaveBanner } from "./WaveBanner";
import { useSteadyTowers } from "../../hooks/useSteadyTowers";
import { cosmeticsService } from "../../services/CosmeticsService";

import { storyProgressService, StoryProgressService } from "../../services/StoryProgressService";
import { achievementService } from "../../services/AchievementService";
import { AEGIS_STORY_CHAPTERS } from "../../data/storyChapters";
import { EvolutionConfirmModal } from "../modals/EvolutionConfirmModal";
import { WorkMilestoneModal } from "../modals/WorkMilestoneModal";

import { runSaveService } from "../../services/RunSaveService";
import { clearMatch, fillLocalFields, isWaveReplay, loadMatch, saveMatch } from "../../services/matchResume";
import { authService } from "../../services/AuthService";
import { PlayerGameState, GamePhase } from "../../types/multiplayer";
import { aiPlayerManager } from "../../services/AIPlayer";
import { syncAIHosting, noHumanLeft, notePresence, takeForfeits, resetPresenceTracking, AWAY_MS } from "../../services/aiHost";
import { onRtdbConnected } from "../../config/firebase";
import { isAIPlayerId } from "../../utils/aiSeat";
import { buildTowerDetails } from "../../game/towerFactory";
import type { GamePokemon } from "../../types/game";
import { fromWireAbility } from "../../utils/abilities";
import { lMedia } from "../../utils/responsive.utils";
import { C, FONT, SP, SCALE, ICON } from "../../styles/tokens";
import { win, btn, btnThin, sunken, crisp, pixelText, pixelBold, cursorMark, cursorOn, shadowLg, focusRing, type BtnColor } from "../../styles/pixel";
import { Emoji } from "../shared/Emoji";
import { showToast } from "../shared/Toast";
import { askConfirm } from "../shared/Confirm";
import { Store, Award, Pause, Play } from "lucide-react";

/** 처음 기절했을 때의 안내를 이미 봤는가(이 기기에서 한 번). */
const FAINT_HINT_KEY = "ptd-faint-hint-v1";

interface GameLayoutProps {
  /** @param to 싱글·스토리에서 나갈 화면(기본 맵 선택). */
  onLeaveGame: (to?: string) => void;
  /** 같은 맵(스토리는 같은 챕터)을 처음부터 다시. */
  onRetry: (story?: object) => void;
}

// ── Helpers ──────────────────────────────────────────────────────

const formatTime = (ms: number) => {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

const getPhaseText = (
  phase: GamePhase,
  round: number,
  countdown: number | null,
  t: (k: string, o?: any) => string
): string => {
  switch (phase) {
    case "loading":       return t("multiplayer.phase.loading");
    case "shopping":      return t("multiplayer.phase.shopping");
    case "waiting_wave":
      return round === 0
        ? t("multiplayer.phase.waitingWaveStart", { countdown: countdown ?? 0 })
        : t("multiplayer.phase.waitingWaveNext",  { countdown: countdown ?? 0 });
    case "wave":          return t("multiplayer.phase.wave",          { round });
    case "waiting_battle":return t("multiplayer.phase.waitingBattle", { countdown: countdown ?? 0 });
    case "battle":        return t("multiplayer.phase.battle");
    default:              return "";
  }
};

const phaseEmoji = (phase: GamePhase) => {
  switch (phase) {
    case "shopping":       return "🛒";
    case "wave":           return "🌊";
    case "battle":         return "⚔️";
    case "waiting_wave":
    case "waiting_battle": return "⏳";
    default:               return "🔄";
  }
};

/** 비어 있는 큐의 공용 참조 — 스토어 셀렉터가 매번 새 `[]` 를 돌려주지 않게 한다(useShallow 주석). */
const EMPTY_QUEUE: never[] = [];

/**
 * 타워 상세 업로드의 "내용 지문". 쿨다운은 뺀다 — 웨이브 중 매 프레임 바뀌지만 서버로 가지 않는 값이다
 * (MultiplayerService.normalizeTowerDetails 가 지운다).
 */
const towerDetailsSignature = (details: unknown): string =>
  JSON.stringify(details, (key, value) => (key === "currentCooldown" ? undefined : value));

/** 세로 화면 안내(PortraitGuard)가 뜨는 조건 — 아래 styled 의 미디어쿼리 두 개와 같은 식이어야 한다. */
const PORTRAIT_GUARD_QUERIES = [
  "(max-width: 1024px) and (orientation: portrait)",
  "(max-width: 500px) and (max-aspect-ratio: 1/1)",
];

// ── Tower detail builder ──────────────────────────────────────────
// [SIM-EXTRACT] src/game/towerFactory.ts로 이동(동작 동일) — 시뮬 하네스와 공유.

// ── Component ─────────────────────────────────────────────────────

export const GameLayout: React.FC<GameLayoutProps> = ({ onLeaveGame, onRetry }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const locationState = (location.state ?? {}) as {
    mode?: string;
    chapterId?: string;
    chapterNumber?: number;
    totalWaves?: number;
    heroPool?: number[];
    enemyTypes?: string[];
    bossWave?: number;
    bossName?: string;
  };
  const isStoryMode = locationState.mode === 'story';
  const storyChapterId = locationState.chapterId ?? null;
  const storyChapterNumber = locationState.chapterNumber ?? null;
  const storyTotalWaves = locationState.totalWaves ?? null;

  // ─── 스토리 모드 누적 heroPool: 현재 챕터 + 이전에 클리어한 챕터 heroPool 합산 ──
  // 이전 챕터는 실제로 클리어한 챕터만 포함하고, 현재 챕터는 항상 포함
  const storyAccumulatedPool = useMemo<number[] | null>(() => {
    if (!isStoryMode || storyChapterNumber === null) return null;
    const pool = new Set<number>();
    const progress = storyProgressService.getProgress();
    for (const ch of AEGIS_STORY_CHAPTERS) {
      if (ch.chapterNumber === storyChapterNumber) {
        // 현재 플레이 중인 챕터 → 항상 포함. 보스전에 뛰어드는 동료는 한 번 만난 뒤부터.
        crashPool(ch.chapterNumber, ch.heroPool, progress.chapterProgress[ch.id]?.cleared ?? false).forEach(id => pool.add(id));
      } else if (ch.chapterNumber < storyChapterNumber) {
        // 이전 챕터 → 클리어한 경우에만 포함
        const cleared = progress.chapterProgress[ch.id]?.cleared ?? false;
        if (cleared) {
          ch.heroPool.forEach(id => pool.add(id));
        }
      }
    }
    return Array.from(pool);
  // storyProgressService는 모듈 싱글톤으로 참조가 불변 → deps 제외
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStoryMode, storyChapterNumber]);
  const { t, language } = useTranslation();

  // [FIX-HOLD] 일시정지 버튼 문구. 번역 키(hud.pause / hud.resume)가 아직 없으면 t 가 키를 그대로 돌려주므로
  //   그때만 아래 문구를 쓴다 — 키가 들어오면 자동으로 그쪽을 쓴다. 언어가 바뀔 때만 다시 읽는다
  //   (없는 키를 읽을 때마다 콘솔 경고가 한 줄 남기 때문).
  const pauseText = useMemo(() => {
    const pick = (key: string, ko: string, en: string) => {
      const v = t(key);
      return v === key ? (language === "ko" ? ko : en) : v;
    };
    return {
      pause:  pick("hud.pause",  "일시정지", "Pause"),
      resume: pick("hud.resume", "계속하기", "Resume"),
    };
  // t 는 렌더마다 새 함수라 deps 에 넣지 않는다 — 결과는 language 에만 달려 있다.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [language]);

  // ── UI state ─────────────────────────────────────────────────
  const [showPicker,        setShowPicker]        = useState(false);
  const [showPokemonManager,setShowPokemonManager] = useState(false);
  const [showAchievements,  setShowAchievements]  = useState(false);
  const [showHallOfFame,    setShowHallOfFame]    = useState(false);
  const [showRankings,      setShowRankings]      = useState(false);
  const [showMultiView,     setShowMultiView]     = useState(false);
  const [showGameOverModal, setShowGameOverModal] = useState(false);
  const [showSettings,      setShowSettings]      = useState(false);
  const [showHamMenu,       setShowHamMenu]       = useState(false);
  const [finalPlayers,      setFinalPlayers]      = useState<PlayerGameState[]>([]);
  const [finalRankings,     setFinalRankings]     = useState<string[]>([]);
  /** 치르던 판이 서버에서 사라졌다. rated = 순위가 이미 정해져 있어 레이팅에 반영했다. */
  const [vanished,          setVanished]          = useState<{ rated: boolean } | null>(null);

  // ── Multiplayer ───────────────────────────────────────────────
  const multiRoomId   = multiplayerService.getCurrentRoomId();
  const isMultiplayer = !!multiRoomId;
  const user          = authService.getCurrentUser();

  const [multiPhase,    setMultiPhase]    = useState<GamePhase>("waiting_wave");
  const [multiRound,    setMultiRound]    = useState(0);
  const [multiCountdown,setMultiCountdown] = useState<number | null>(null);
  const [phaseEndTime,  setPhaseEndTime]  = useState<number | null>(null);
  const [multiLoading,  setMultiLoading]  = useState(isMultiplayer);

  // 배틀 요약이 떠 있는 동안은 같은 내용의 알림을 띄우지 않는다. 열고 닫을 때 비워 닫은 뒤에도 나오지 않는다.
  const [summaryShown, setSummaryShown] = useState(false);
  const handleSummaryShown = useCallback((shown: boolean) => {
    setSummaryShown(shown);
    setBattleResultToast(null);
  }, []);
  const [battleResultToast, setBattleResultToast] = useState<{
    won: boolean; goldDelta: number; livesDelta: number; round: number;
  } | null>(null);

  // ── Game store ────────────────────────────────────────────────
  const {
    money, lives, wave, isWaveActive, gameSpeed,
    timeOfDay, gameTime, skillChoiceQueue, waveEndItemPick, wave50Clear, storyClear, gameOver,
    nextWave, spendMoney, currentMap, evolutionConfirmQueue, clerkOrScoutPromptQueue,
  // [FIX-IDLE] useShallow — 객체 셀렉터는 호출마다 새 객체라, 얕은 비교가 없으면 스토어가 조금만 바뀌어도
  //   (대미지 숫자·적 이동 등 여기서 쓰지 않는 값까지) 이 화면 전체가 다시 그려진다.
  //   빈 큐는 EMPTY_QUEUE 한 개를 돌려쓴다 — `|| []` 는 매번 새 배열이라 얕은 비교가 늘 "바뀜"이 된다.
  } = useGameStore(useShallow(s => ({
    money:          s.money,
    currentMap:     s.currentMap,
    lives:          s.lives,
    wave:           s.wave,
    isWaveActive:   s.isWaveActive,
    gameSpeed:      s.gameSpeed,
    timeOfDay:      s.timeOfDay,
    gameTime:       Math.floor(s.gameTime / 1000) * 1000, // 시계는 초 단위 — ms 로 구독하면 매 프레임 다시 그린다
    skillChoiceQueue: s.skillChoiceQueue,
    waveEndItemPick:  s.waveEndItemPick,
    wave50Clear:      s.wave50Clear,
    storyClear:        s.storyClear,
    gameOver:         s.gameOver,
    nextWave:         s.nextWave,
    spendMoney:       s.spendMoney,
    evolutionConfirmQueue: s.evolutionConfirmQueue || EMPTY_QUEUE,
    clerkOrScoutPromptQueue: s.clerkOrScoutPromptQueue || EMPTY_QUEUE,
  })));
  const towers = useSteadyTowers();
  const setSpeed = useGameStore(s => s.setGameSpeed);
  const setManageTowerId = useGameStore(s => s.setManageTowerId);


  // ── Pulse cues ────────────────────────────────────────────────
  // 50웨이브 뒤의 칭호를 받으면 알린다(판 도중 칭호가 느는 경우는 그것뿐이다).
  useEffect(() => {
    let had = cosmeticsService.get().titles;
    return cosmeticsService.subscribe(() => {
      const now = cosmeticsService.get().titles, got = now.find(id => !had.includes(id));
      had = now;
      if (got) showToast(t("cosmetics.waveTitleEarned", { name: t(`cosmetics.titles.${got}`) }), "success");
    });
  }, [t]);

  // 처음 기절했을 때 되살리는 법을 한 번만 알린다(이 기기에서 한 번).
  const anyFainted = !isMultiplayer && towers.some(tw => tw.isFainted);
  useEffect(() => {
    if (!anyFainted) return;
    try {
      if (localStorage.getItem(FAINT_HINT_KEY)) return;
      localStorage.setItem(FAINT_HINT_KEY, "1");
    } catch { /* 막힌 저장소 — 판마다 한 번 */ }
    showToast(t("gameLayout.faintHint"), "info");
  }, [anyFainted, t]);

  const pulseWave    = !isWaveActive && wave >= 0 && !gameOver;
  const pulsePokemon = towers.length === 0 && !isWaveActive;

  // 시설(프렌들리숍·콘테스트 홀) 등급 — 해당 타일에 올라간 알바 포켓몬의 근무 누적 웨이브 기준
  const facility = facilityTilesOfMap(currentMap);
  const facilityOccupant = (tiles: { x: number; y: number }[]) => {
    const tw = tiles.length
      ? towers.find(t => tiles.some(s => s.x === Math.floor(t.position.x / 64) && s.y === Math.floor(t.position.y / 64)))
      : undefined;
    return tw ? { id: tw.id, tier: shopTier(tw.shopWavesHeld ?? 0) } : null;
  };
  const shopOcc    = facilityOccupant(facility.shopTiles);
  const contestOcc = facilityOccupant(facility.contestTiles);

  // ── Refs ──────────────────────────────────────────────────────
  const lastAppliedRoundRef    = useRef<number>(-1);
  const lastAppliedByeRoundRef = useRef<number>(-1);
  const loadingReportedRef     = useRef(false);
  const syncReadyRef           = useRef(false);
  const initializedRef         = useRef(false);
  const defeatedRef            = useRef(false);
  // 결과 화면이 뜬 뒤에는 AI를 다시 띄우지 않는다(상태 구독은 계속 오므로 표시가 필요하다).
  const gameEndedRef           = useRef(false);
  // [BUG-1 FIX] lastPhase를 useRef로 관리 (컴포넌트 레벨 let → 리렌더링마다 null 초기화 방지)
  const lastPhaseRef           = useRef<GamePhase | null>(null);
  // 결과 창을 닫은 뒤에는 다시 띄우지 않는다 — 닫으면서 부르는 finalizeGame 이 게임 상태를 바꾸고,
  // 그 변화가 '게임 종료 감지' 구독을 한 번 더 깨워 방금 닫은 창을 다시 올렸다.
  const gameOverClosedRef      = useRef(false);
  // 나 말고 살아 있는 사람이 있는가(나가기 확인 문구가 여기서 갈린다).
  const otherHumansAliveRef    = useRef(false);
  /** 내가 AWAY_MS 넘게 끊겨 있어 AI를 세워 둔 상태. 다시 붙을 때까지 어떤 경로로도 AI를 되살리지 않는다. */
  const aiPausedOfflineRef     = useRef(false);
  // [REWARD-LEDGER] 서버 누적 원장 중 내가 로컬에 이미 반영한 몫.
  //   서버의 rewardLedger 와의 차이만 적용하므로, 결과 도착 순간 접속이 끊겨 있었어도
  //   복귀 시 정확히 한 번 정산된다(라운드 목록이 잘려도 무관 — 누적합이라서).
  const appliedRewardRef  = useRef<{ gold: number; lives: number }>({ gold: 0, lives: 0 });
  //   정산 중에는 일반 동기화가 끼어들면 안 된다: lives/money 와 appliedReward 가
  //   서로 다른 트랜잭션으로 갈라져 올라가면 이중 적용/미적용이 생긴다.
  const applyingRewardRef = useRef(false);
  // [FIX-REJOIN-RACE] 가장 최근에 받은 페이즈 스냅샷(재접속 복원이 끝난 뒤 "지금 웨이브 중인가"를 여기서 읽는다).
  const latestPhaseStateRef = useRef<{
    phase: GamePhase; round: number; myWaveCompleted: boolean;
  } | null>(null);
  // 마지막으로 서버에 올린 타워 상세의 지문(towerDetailsSignature).
  const lastTowerSigRef = useRef("");

  /**
   * 멀티 웨이브를 로컬에서 시작한다. [FIX-REJOIN-RACE]
   *
   * 재접속(새로고침)일 때 페이즈 구독과 상태 복원(get 2건)은 같은 틱에 나가고, 구독이 먼저 걸려 있어
   * **보통 페이즈 콜백이 먼저** 온다. 예전에는 그 콜백이 곧바로 웨이브를 시작했고, 뒤이어 끝난 복원이
   * `isWaveActive:false` 로 덮었다 →
   *   · '웨이브 종료' 구독이 그 true→false 를 완료로 읽어, 치르지도 않은 웨이브를 서버에 완료로 올렸고
   *     (그때 보드는 복원 전이라 빈 팀이었다)
   *   · 적은 계속 걸어오는데 isWaveActive 가 false 라 완료 판정·보상이 돌지 않았다.
   * 그래서 (1) 복원이 끝나기 전에는 시작하지 않고(끝난 뒤 finishRestore 가 최신 스냅샷으로 판단한다),
   * (2) 복원은 isWaveActive 를 건드리지 않으며, (3) 서버가 이번 라운드 웨이브를 이미 끝낸 것으로 알고 있으면
   * (끝내고 대기하던 중의 새로고침) 다시 치르지 않는다 — 같은 웨이브의 보상을 두 번 받게 된다.
   */
  const startMultiWave = (round: number) => {
    if (defeatedRef.current) return;
    const gs = useGameStore.getState();
    if (gs.isWaveActive) return;
    keepMatch(round, true);
    useGameStore.setState({ wave: round, isWaveActive: true, isPaused: false });
    WaveSystem.getInstance().startWave(round);
  };

  /** 돌아왔을 때 이어 붙일 사본을 이 기기에 남긴다(matchResume.ts). AI 대전은 새로고침을 넘지 못하니 남기지 않는다. */
  const keepMatch = (round: number, waveStart: boolean) => {
    if (!multiRoomId || !user || multiplayerService.isLocalMatch()) return;
    const s = useGameStore.getState();
    saveMatch({
      roomId: multiRoomId, uid: user.uid, round, waveStart,
      money: s.money, appliedGold: appliedRewardRef.current.gold, towers: s.towers, heldItems: s.heldItemInventory,
    });
  };
  /** 웨이브 사이에는 팀이나 도구가 바뀔 때마다 새로 적는다. */
  useEffect(() => {
    if (!multiRoomId || !user) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = useGameStore.subscribe((s, prev) => {
      if (!syncReadyRef.current || defeatedRef.current || s.isWaveActive) return;
      if (s.towers === prev.towers && s.heldItemInventory === prev.heldItemInventory && !prev.isWaveActive) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = null; if (!useGameStore.getState().isWaveActive) keepMatch(useGameStore.getState().wave, false); }, 200);
    });
    return () => { off(); if (timer) clearTimeout(timer); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [multiRoomId, user]);

  /** 재접속 복원의 끝 — 동기화를 열고, 그 사이 보류해 둔 웨이브 시작을 처리한다. */
  const finishRestore = () => {
    syncReadyRef.current = true;
    const latest = latestPhaseStateRef.current;
    if (latest && latest.phase === "wave" && latest.round > 0 && !latest.myWaveCompleted) {
      startMultiWave(latest.round);
    }
  };

  // ─────────────────────────────────────────────────────────────
  // Effects — V6/V8 멀티플레이어 로직 전체 보존 + BUG-FIX
  // ─────────────────────────────────────────────────────────────

  // ─── [FREE-TIER] RTDB 연결 참조 확보/반납 ──────────────────────
  //   로비를 거치지 않고(게임 중 새로고침) 바로 이 화면으로 복귀하는 경로가 있어,
  //   여기서도 초기화해야 serverTimeOffset이 잡히고 페이즈 타이머가 어긋나지 않는다.
  //   화면을 떠날 때 참조를 반납하면 마지막 참조가 사라지는 시점에 동시 연결 슬롯이 회수된다.
  useEffect(() => {
    if (!isMultiplayer) return;
    multiplayerService.initForMultiplayer();
    return () => { multiplayerService.teardownMultiplayer(); };
  }, [isMultiplayer]);

  // ─── 로딩 완료 리포트 ──────────────────────────────────────────
  useEffect(() => {
    if (!isMultiplayer || !multiRoomId || !user || loadingReportedRef.current) return;
    // [LEAK-FIX] RTDB onValue는 로컬 캐시가 있으면 콜백을 '동기'로 한 번 발화한다.
    //   그때는 아직 unsub 변수가 초기화되기 전이라 콜백 안에서 직접 부르면 TDZ ReferenceError다.
    //   해제 요청을 플래그로 받아 두고, 구독이 반환된 뒤에 실제로 끊는다.
    let unsub: (() => void) | null = null;
    let unsubRequested = false;
    const stop = () => { if (unsub) unsub(); else unsubRequested = true; };

    unsub = multiplayerService.onGameStateUpdateWithPhase(multiRoomId, state => {
      if (!state || loadingReportedRef.current) return;
      loadingReportedRef.current = true;
      if (state.currentPhase !== "loading") { setMultiLoading(false); stop(); return; }
      multiplayerService.markPlayerLoaded(multiRoomId, user.uid)
        .then(ok => { if (ok) stop(); else loadingReportedRef.current = false; })
        .catch(() => { loadingReportedRef.current = false; });
    });
    if (unsubRequested) unsub();

    return () => { unsub?.(); };
  }, [isMultiplayer, multiRoomId, user]);

  // ─── [C1-FIX] 로딩 워치독 ──────────────────────────────────────
  //   크래시한 플레이어 때문에 로딩이 끝나지 않는 경우, 40초 후 강제로 웨이브 준비 페이즈로 전환.
  //   markPlayerLoaded의 alive 필터로 대부분 해결되지만, leaveRoom 없이 탭을 닫은 경우 대비.
  useEffect(() => {
    if (!isMultiplayer || !multiRoomId || !multiLoading) return;
    const id = setTimeout(() => {
      multiplayerService.forceStartFromLoading(multiRoomId).catch(err => console.warn('[GameLayout] forceStartFromLoading failed:', err));
    }, 40000);
    return () => clearTimeout(id);
  }, [isMultiplayer, multiRoomId, multiLoading]);

  // ─── 페이즈 구독 (웨이브·배틀 전환, AI 시작, Bye 보너스 등) ─────
  useEffect(() => {
    if (!multiRoomId) return;
    let sawMatch = false;

    const unsub = multiplayerService.onGameStateUpdateWithPhase(multiRoomId, state => {
      if (!state) {
        // 보고 있던 판이 통째로 사라졌다. 예전엔 아무 처리도 하지 않아 화면이 멈춘 채 남았다.
        if (!sawMatch || gameEndedRef.current) return;
        multiplayerService.settleVanishedMatch(multiRoomId).then(outcome => {
          if (outcome === "alive" || gameEndedRef.current) return;
          gameEndedRef.current = true;
          defeatedRef.current = true; // 사라진 판에 상태를 더 올리지 않는다
          aiPlayerManager.stopAll();
          useGameStore.setState({ isPaused: true });
          setVanished({ rated: outcome === "decided" });
        }).catch(err => console.warn("[GameLayout] settleVanishedMatch failed:", err));
        return;
      }
      sawMatch = true;
      const currentPhase = state.currentPhase as GamePhase;
      const currentRound = state.currentRound as number;

      setMultiPhase(currentPhase);
      setMultiRound(currentRound);
      setPhaseEndTime(state.phaseEndTime ?? null);
      if (currentPhase !== "loading") setMultiLoading(false);

      // [BUG-1 FIX] lastPhaseRef.current 사용
      const lastPhase = lastPhaseRef.current;

      // [PVP-SUB] AI 구동 — 상태가 올 때마다 "지금 내가 AI 담당인가"를 다시 본다(aiHost.ts).
      //   예전엔 시작할 때 한 번만 봤다. 그래서 담당이 나가도 아무도 이어받지 않았고,
      //   게임 도중에 생긴 AI(누가 나간 자리를 이어받은 AI)는 띄울 기회가 없었다.
      //   맵은 스토어 값을 쓴다 — 게임 화면에 들어올 때 이미 방의 맵으로 맞춰져 있다.
      //   내가 오래 끊겨 있는 동안에는 띄우지 않는다(aiPausedOfflineRef — 아래 재접속 처리 참고).
      //   끊겨 있어도 내 쓰기가 로컬 캐시를 바꿔 이 구독은 계속 온다.
      if (user && !gameEndedRef.current && !aiPausedOfflineRef.current) {
        syncAIHosting(multiRoomId, state.players, user.uid, useGameStore.getState().currentMap);
      }

      // [FIX-REJOIN-RACE] 복원이 끝났을 때 finishRestore 가 읽을 최신 스냅샷.
      const myWaveCompleted = !!user
        && !!(state.players || []).find(p => p.userId === user.uid)?.waveCompleted;
      latestPhaseStateRef.current = { phase: currentPhase, round: currentRound, myWaveCompleted };

      // 웨이브 페이즈 전환 (lastPhase === null 인 "웨이브 도중 첫 연결"도 여기로 온다)
      if (currentPhase === "wave" && lastPhase !== "wave") {
        if (defeatedRef.current) { lastPhaseRef.current = currentPhase; return; }
        // [NEW-4 FIX] 새 웨이브 시작 시 미선택 아이템 보상 UI 강제 클리어
        useGameStore.setState({ waveEndItemPick: null });
        if (!syncReadyRef.current) {
          // 재접속 복원이 아직 안 끝났다 — 여기서 시작하면 복원이 그 위를 덮는다.
          // 복원이 끝나면 finishRestore 가 그때의 최신 스냅샷을 보고 시작한다(startMultiWave 머리말).
        } else if (lastPhase === null && myWaveCompleted) {
          // 웨이브 도중 첫 연결인데 서버는 내가 이 웨이브를 이미 끝낸 것으로 안다 — 다시 치르지 않는다.
        } else {
          startMultiWave(currentRound);
        }
      }

      // [NEW-4 FIX] battle 페이즈 진입 시 미선택 아이템 보상 UI 강제 클리어
      if (currentPhase === "battle" && lastPhase !== "battle") {
        useGameStore.setState({ waveEndItemPick: null });
      }

      // [V6-FIX-GL-5] Bye 보너스 로컬 적용
      if (
        (currentPhase === "battle" || currentPhase === "waiting_battle") &&
        state.roundMatchups?.skipPlayerId === user?.uid &&
        lastAppliedByeRoundRef.current < currentRound
      ) {
        lastAppliedByeRoundRef.current = currentRound;
        if (lastPhase !== null) {
          useGameStore.getState().addMoney(50);
          setBattleResultToast({ won: true, goldDelta: 50, livesDelta: 0, round: currentRound });
          setTimeout(() => setBattleResultToast(null), 4000);
        }
      }

      // [BUG-1 FIX] lastPhaseRef 업데이트
      lastPhaseRef.current = currentPhase;
    });
    return unsub;
  }, [multiRoomId, user]);

  // ─── 카운트다운 타이머 ──────────────────────────────────────────
  useEffect(() => {
    if (!phaseEndTime) { setMultiCountdown(null); return; }
    const tick = () =>
      setMultiCountdown(Math.max(0, Math.round((phaseEndTime - Date.now() - multiplayerService.getServerTimeOffset()) / 1000)));
    tick();
    const id = setInterval(tick, 500);
    return () => clearInterval(id);
  }, [phaseEndTime]);

  // ─── 멀티플레이어 초기화 + 재접속 상태 복원 ──────────────────────
  useEffect(() => {
    if (isMultiplayer && !initializedRef.current) {
      initializedRef.current = true;
      (async () => {
        if (!multiRoomId || !user) {
          useGameStore.setState({ lives: 50, money: 500, gameSpeed: 3 });
          finishRestore();
          return;
        }
        try {
          const restored = await multiplayerService.getPlayerStateForRejoin(multiRoomId, user.uid);
          // [M4-FIX] wave>0 조건 제거 — 라운드 0(첫 준비) 중 새로고침 시에도 서버가 가진
          //   실제 골드/타워를 복원해야 함. 예전엔 wave가 아직 0이라 로컬만 500G로 리셋되고
          //   동기화 루프가 그 500을 다시 밀어올려 골드가 되돌아가는 버그가 있었음.
          if (restored) {
            console.log("[GameLayout] Restoring state from Firebase:", {
              lives: restored.lives, money: restored.money, wave: restored.wave,
              towers: restored.towerDetails?.length, isAlive: restored.isAlive,
            });
            // [REWARD-LEDGER] 끊겨 있는 동안 확정된 PvP 보상 정산.
            //   서버 원장 - 내가 반영한 누적 = 못 받은 몫. 배틀 페이즈에 끊겨 있었다면
            //   여기서 패배 페널티가 뒤늦게(그러나 정확히 한 번) 들어온다.
            const pendGold  = restored.rewardLedger.gold  - restored.appliedReward.gold;
            const pendLives = restored.rewardLedger.lives - restored.appliedReward.lives;
            const kept = loadMatch(multiRoomId, user.uid);
            const replay = isWaveReplay(kept, restored);
            const money = replay ? kept.money + restored.rewardLedger.gold - kept.appliedGold : restored.money + pendGold;

            useGameStore.setState({
              lives: Math.max(0, restored.lives + pendLives),
              money,
              ...(kept ? { heldItemInventory: kept.heldItems ?? [] } : {}),
              wave:  restored.wave,
              gameSpeed: 3,
              // [FIX-REJOIN-RACE] isWaveActive 는 여기서 쓰지 않는다. 복원 전에는 웨이브를 시작하지 않으므로
              //   이미 false 이고, 여기서 false 를 쓰면 '웨이브 종료' 구독이 완료로 읽을 수 있다.
              isPaused: false,
            });
            appliedRewardRef.current = {
              gold:  restored.rewardLedger.gold,
              lives: restored.rewardLedger.lives,
            };
            // [V5-FIX-GL-4] 재접속 시 이미 처리된 라운드 보상은 재적용 방지
            //   (라운드 마커는 이제 **토스트 전용**이다 — 금액 적용은 위 원장이 담당한다)
            lastAppliedRoundRef.current    = restored.currentRound;
            lastAppliedByeRoundRef.current = restored.currentRound;

            if (pendGold !== 0 || pendLives !== 0 || money !== restored.money) {
              console.log(`[GameLayout] 미적용 PvP 보상 정산: gold ${pendGold}, lives ${pendLives}`);
              const s = useGameStore.getState();
              // lives/money 와 appliedReward 를 한 트랜잭션으로. syncReadyRef 가 아직 false 라
              // 스토어 구독이 끼어들지 않으므로 이 쓰기 하나로 원자성이 보장된다.
              await multiplayerService.updatePlayerState(multiRoomId, user.uid, {
                lives: s.lives, money: s.money,
                appliedReward: { ...appliedRewardRef.current },
              });
              await multiplayerService.flushPlayerState(multiRoomId, user.uid);
            }

            if (replay || restored.towerDetails?.length) {
              const restoredTowers: GamePokemon[] = replay ? kept.towers : restored.towerDetails.map((td: any, idx: number) => fillLocalFields({
                id: `restored-${idx}-${Date.now()}`,
                pokemonId:      td.pokemonId,
                displayName:    td.name,
                name:           td.name,
                level:          td.level,
                experience:     0,
                sprite:         td.sprite,
                position:       td.position,
                currentHp:      td.currentHp,
                maxHp:          td.maxHp,
                isFainted:      td.isFainted,
                attack:         td.attack   ?? td.level * 10,
                baseAttack:     td.attack   ?? td.level * 10,
                defense:        td.defense  ?? td.level * 5,
                specialAttack:  td.specialAttack  ?? td.level * 8,
                specialDefense: td.specialDefense ?? td.level * 5,
                speed:          td.speed ?? 50,
                types:          td.types ?? ["normal"],
                range:          3,
                equippedMoves:  (td.equippedMoves ?? []).map((m: any) => ({
                  ...m, currentCooldown: m.currentCooldown ?? 0,
                })),
                rejectedMoves:  [],
                sellValue:      td.level * 20,
                kills:          0,
                damageDealt:    0,
                // [REJOIN-FIX] 예전엔 무조건 "" 였다. 복원 직후 lifesteal/aoeBonus 값 자체는
                //   살아 있어도, 다음 업로드에서 buildTowerDetails 가 ability 로 파생값을
                //   재계산하므로 흡혈 0.15 → 0, 크리 ×2 → 기본으로 리셋됐다.
                //   = 새로고침 한 번이면 그 게임 내내 특성 없는 팀. (sim:2p:wire 가 감시)
                ability:        fromWireAbility(td.ability) ?? "",
                lifesteal:      td.lifesteal ?? 0,
                aoeBonus:       td.aoeBonus  ?? 0,
                statusEffect:   undefined,
                gender:         "unknown",
                targetEnemyId:  null,
              } as any, kept));

              useGameStore.setState({ towers: restoredTowers });
              console.log(`[GameLayout] Restored ${restoredTowers.length} towers from Firebase`);

              const restoredDetails = buildTowerDetails(restoredTowers);
              await multiplayerService.flushTowerUpdate(multiRoomId, user.uid, restoredDetails);
              console.log(`[GameLayout] Re-uploaded ${restoredDetails.length} towers after rejoin`);
            }

            if (!restored.isAlive) {
              defeatedRef.current = true;
            }
          } else {
            // 신규 게임
            useGameStore.setState({ lives: 50, money: 500, gameSpeed: 3 });
          }
        } catch (err) {
          console.error("[GameLayout] State restoration failed, using defaults:", err);
          useGameStore.setState({ lives: 50, money: 500, gameSpeed: 3 });
        }
        finishRestore();
      })();
    } else if (!isMultiplayer) {
      syncReadyRef.current = true;
    }
  }, [isMultiplayer]);

  // ─── [V6-FIX-GL-1] 로컬 → Firebase 상태 동기화 ───────────────────
  // [BUG-4 FIX] v1.23에서 통째로 누락된 useGameStore.subscribe 복원
  //   로컬 gameStore가 money/lives의 '주인'.
  //   포켓몬 구매/판매/아이템 사용은 로컬에서 즉시 반영되고 Firebase로 푸시됨.
  useEffect(() => {
    if (!multiRoomId || !user) return;
    const unsubscribe = useGameStore.subscribe((state, prevState) => {
      if (!syncReadyRef.current) return;
      if (defeatedRef.current) return;
      // [REWARD-LEDGER] 정산 중 addMoney/addLives 가 트리거한 중간 상태는 흘리지 않는다.
      //   정산 코드가 끝난 뒤 lives/money/appliedReward 를 한 번에 올린다.
      if (applyingRewardRef.current) return;
      const changed =
        state.wave   !== prevState.wave   ||
        state.lives  !== prevState.lives  ||
        state.money  !== prevState.money  ||
        state.towers.length !== prevState.towers.length;
      if (!changed) return;
      // [C2-FIX] isAlive는 여기서 쓰지 않는다. 예전엔 lives=0 순간 이 동기화가 먼저 isAlive:false를
      //   써버려, 직후 playerDefeated가 'already dead'로 건너뛰어 placement/rankings/ELO가 기록되지 않았음.
      //   사망 확정은 playerDefeated 단일 경로가 담당(순위·레이팅 정상 기록).
      multiplayerService.updatePlayerState(multiRoomId, user.uid, {
        wave:    state.wave,
        lives:   state.lives,
        money:   state.money,
        towers:  state.towers.length,
      });
    });
    return unsubscribe;
  }, [multiRoomId, user]);

  // ─── [V6-FIX-GL-2] Firebase isAlive=false 감지 → 로컬 gameOver 동기화 ─
  // [BUG-2 FIX] p.uid → p.userId (PlayerGameState 필드명 일치)
  useEffect(() => {
    if (!multiRoomId || !user) return;
    const unsubscribe = multiplayerService.onGameStateUpdate(multiRoomId, (players) => {
      const me = players.find(p => p.userId === user.uid);
      if (!me) return;
      // [V8-FIX-1-3] Firebase isAlive=false 감지 시 로컬 gameOver 동기화
      if (!me.isAlive && !defeatedRef.current) {
        defeatedRef.current = true;
        console.log("[GameLayout] Player defeated (from Firebase isAlive=false)");
        useGameStore.setState({ gameOver: true });
      }
    });
    return unsubscribe;
  }, [multiRoomId, user]);

  // ─── 타워 상세 정보 → Firebase 동기화 ─────────────────────────────
  useEffect(() => {
    if (!multiRoomId || !user) return;
    if (towers.length === 0) return;
    const towerDetails = buildTowerDetails(towers);
    // [FIX-IDLE] 올라갈 내용(구성·스탯·HP·기술)이 실제로 달라졌을 때만 올린다.
    //   towers 배열은 웨이브 중 쿨다운 때문에 매 프레임 새로 만들어지는데, 쿨다운은 서버로 가지 않는다.
    //   예전에는 그때마다 상세를 다시 만들어 업로드 함수를 불렀다(서비스가 3초 스로틀로 걸러 내긴 했다).
    const sig = towerDetailsSignature(towerDetails);
    if (sig === lastTowerSigRef.current) return;
    lastTowerSigRef.current = sig;
    multiplayerService.updatePlayerTowerDetails(multiRoomId, user.uid, towerDetails)
      .catch(err => {
        // 올리지 못했으면 지문을 지워, 다음 변화 때 같은 내용이라도 다시 올라가게 한다.
        lastTowerSigRef.current = "";
        console.warn("[GameLayout] 타워 상세 업로드 실패:", err);
      });
  }, [multiRoomId, user, towers]);

  // ─── [BUG-5 FIX] 웨이브 완료 감지 → markWaveCompleted ────────────
  // v1.23에서 통째로 누락된 웨이브 완료 감지 복원
  useEffect(() => {
    if (!multiRoomId || !user) return;
    const wasWaveActiveRef = { current: false };
    const unsubscribe = useGameStore.subscribe((state, prevState) => {
      if (defeatedRef.current) return;
      if (prevState.isWaveActive && !state.isWaveActive && wasWaveActiveRef.current) {
        console.log("[GameLayout] Wave completed, flushing tower data");
        const currentTowers = useGameStore.getState().towers;
        const towerDetails  = buildTowerDetails(currentTowers);
        multiplayerService.flushTowerUpdate(multiRoomId, user.uid, towerDetails)
          .then(() => multiplayerService.markWaveCompleted(multiRoomId, user.uid))
          .catch(err => {
            console.error("[GameLayout] flushTowerUpdate failed:", err);
            multiplayerService.markWaveCompleted(multiRoomId, user.uid);
          });
      }
      wasWaveActiveRef.current = state.isWaveActive;
    });
    return unsubscribe;
  }, [multiRoomId, user]);

  // ─── [BUG-6 FIX] 탈락 처리 — 로컬 lives <= 0 감지 ────────────────
  // v1.23에서 통째로 누락된 playerDefeated 호출 복원
  useEffect(() => {
    if (!multiRoomId || !user) return;
    const unsubscribe = useGameStore.subscribe((state) => {
      if (state.lives <= 0 && !defeatedRef.current) {
        defeatedRef.current = true;
        console.log("[GameLayout] Player defeated (from local lives=0)");
        multiplayerService.playerDefeated(multiRoomId, user.uid);
      }
    });
    return unsubscribe;
  }, [multiRoomId, user]);

  // ─── [V6-FIX-GL-3] 배틀 결과 → 로컬에 보상 적용 + 토스트 ──────────
  // [REWARD-LEDGER] 금액은 라운드가 아니라 **서버 누적 원장과의 차이**로 적용한다.
  //   예전엔 `roundNumber === currentRound` 인 순간에만 적용해서, 그 창에 접속이 끊겨
  //   있으면 패배 페널티가 영영 사라졌다(= 지겠다 싶으면 끊는 게 이득). 원장 차이 방식은
  //   창을 놓쳐도 다음 스냅샷에서, 아예 나갔다 와도 재접속 복원에서 정확히 한 번 정산한다.
  //   토스트만 라운드 단위로 남긴다.
  useEffect(() => {
    if (!multiRoomId || !user) return;
    const unsubscribe = multiplayerService.onGameStateUpdateWithPhase(multiRoomId, (state) => {
      if (!state) return;

      // 토스트(표시 전용) — 이번 라운드 내 결과가 처음 보일 때 한 번.
      const myResult = (state.battleResults || []).find(r =>
        r.roundNumber === state.currentRound &&
        r.roundNumber > lastAppliedRoundRef.current &&
        (r.player1Id === user.uid || r.player2Id === user.uid)
      );
      if (myResult) {
        lastAppliedRoundRef.current = myResult.roundNumber;
        const rw = user.uid === myResult.player1Id ? myResult.rewardP1 : myResult.rewardP2;
        if (rw) {
          setBattleResultToast({
            won:        user.uid === myResult.winnerId,
            goldDelta:  rw.gold,
            livesDelta: rw.lives,
            round:      myResult.roundNumber,
          });
          setTimeout(() => setBattleResultToast(null), 5000);
        }
      }

      // 금액 적용 — 복원이 끝나기 전엔 손대지 않는다(restore 가 원장 기준선을 세운다).
      if (!syncReadyRef.current || applyingRewardRef.current) return;
      const me = (state.players || []).find(p => p.userId === user.uid);
      const ledger = me?.rewardLedger;
      if (!ledger) return;
      const dGold  = ledger.gold  - appliedRewardRef.current.gold;
      const dLives = ledger.lives - appliedRewardRef.current.lives;
      if (dGold === 0 && dLives === 0) return;

      applyingRewardRef.current = true;
      try {
        const { addMoney, addLives } = useGameStore.getState();
        if (dGold  !== 0) addMoney(dGold);
        if (dLives !== 0) addLives(dLives);
      } finally {
        applyingRewardRef.current = false;
      }
      appliedRewardRef.current = { gold: ledger.gold, lives: ledger.lives };

      // lives/money 와 마커를 한 번에 올린다. 여기서 갈라지면 이중 적용이 생긴다.
      const s = useGameStore.getState();
      multiplayerService.updatePlayerState(multiRoomId, user.uid, {
        wave: s.wave, lives: s.lives, money: s.money, towers: s.towers.length,
        appliedReward: { ...appliedRewardRef.current },
      })
        .then(() => multiplayerService.flushPlayerState(multiRoomId, user.uid))
        .catch(err => console.warn('[GameLayout] 보상 정산 업로드 실패:', err));
    });
    return unsubscribe;
  }, [multiRoomId, user]);

  // ─── [BUG-7 FIX] 게임 종료 감지 ──────────────────────────────────
  // v1.23: (state as any).status === "finished" → MultiplayerGameState에 해당 필드 없음
  // 수정: onGameStateUpdate + alivePlayers.length <= 1 방식으로 복원 (v1.21 동일)
  useEffect(() => {
    if (!multiRoomId) return;
    const unsubscribe = multiplayerService.onGameStateUpdate(multiRoomId, (players, rankings) => {
      const alivePlayers = players.filter(p => p.isAlive);
      // 한 명만 남았거나, **살아 있는 사람이 없으면** 끝이다. 뒤쪽 조건이 없으면 AI 대전에서
      // 내가 먼저 탈락했을 때 남은 AI끼리 끝날 때까지 결과 화면이 뜨지 않는다.
      if ((alivePlayers.length <= 1 && players.length > 1) || noHumanLeft(players)) {
        gameEndedRef.current = true;
        setFinalPlayers(players);
        setFinalRankings(rankings);
        if (!gameOverClosedRef.current) setShowGameOverModal(true);
        import("../../services/AIPlayer").then(({ aiPlayerManager }) => aiPlayerManager.stopAll());
      }
    });
    return unsubscribe;
  }, [multiRoomId]);

  // ─── [C4-FIX] 연결끊김 몰수 워치독 ───────────────────────────────
  //   연결이 끊긴(브라우저 종료 등) 인간 플레이어는 isAlive가 true로 얼어붙어, 남은 라이프가
  //   깎이지 않으면 게임이 영영 안 끝나(3h TTL) 승자·ELO도 확정되지 않았음.
  //   생존 클라이언트 중 '심판'(살아있는 인간 userId 사전순 1위)이 프레즌스가 90초 이상 연속
  //   오프라인인 상대를 playerDefeated로 몰수 → 게임 정상 종료. (playerDefeated는 멱등이라 중복 안전)
  //   재접속하면 프레즌스가 다시 online → 카운터 해제되어 오탈락 없음. 90초 유예로 짧은 끊김은 무시.
  //
  //   심판 = 담당(aiHost.ts 의 aiHostOf) = 살아 있고 **접속해 있는** 사람 중 사전순 첫 번째.
  //   예전엔 '접속해 있는'이 없어서, 사전순 첫 사람이 끊기면 심판이 그 끊긴 사람 자신이었다 —
  //   아무도 정리하지 않아 판이 끝나지 않았고 AI도 멈췄다. presence 를 aiHost.ts 에 알려 주고
  //   (notePresence), 판정은 전부 그쪽 함수에 맡긴다.
  useEffect(() => {
    if (!isMultiplayer || !multiRoomId || !user) return;
    let players: PlayerGameState[] = [];
    let presence: Record<string, { online: boolean }> = {};
    aiPausedOfflineRef.current = false;
    resetPresenceTracking();

    const evaluate = () => {
      const nowMs = Date.now();
      notePresence(players, presence, nowMs);
      otherHumansAliveRef.current = players.some(p => p.isAlive && p.userId !== user.uid && !isAIPlayerId(p.userId));
      // presence 만 바뀌어도 담당이 바뀔 수 있다(게임 상태 구독은 그때 오지 않는다) → 여기서도 맞춘다.
      if (!gameEndedRef.current && players.length > 0 && !aiPausedOfflineRef.current) {
        syncAIHosting(multiRoomId, players, user.uid, useGameStore.getState().currentMap);
      }
      if (defeatedRef.current) return;
      for (const goneId of takeForfeits(players, user.uid, nowMs)) {
        // [PVP-SUB] 90초 안에 돌아오지 않았다 — 그 사람은 패배로 정산하고 자리는 AI가 이어받는다.
        //   (예전: 그냥 탈락 처리 → 3인 판이 2인 판이 됐다.) 트랜잭션이 멱등이라 중복 호출도 안전하다.
        console.log(`[GameLayout] Handing over long-disconnected player ${goneId} to AI`);
        multiplayerService.forfeitToAI(multiRoomId, goneId).catch(err => console.warn('[GameLayout] forfeitToAI failed:', err));
      }
    };

    const unsubP = multiplayerService.onPresenceUpdate(multiRoomId, (pres) => { presence = pres; evaluate(); });
    const unsubG = multiplayerService.onGameStateUpdate(multiRoomId, (pl) => { players = pl; evaluate(); });
    const iv = setInterval(evaluate, 15000);

    // 내가 한동안(AWAY_MS 이상) 끊겼다 돌아왔다면, 그 사이 다른 사람이 AI 담당을 이어받았을 수 있다.
    // 내 AI들은 끊긴 동안에도 혼자 돌고 있었으므로 그대로 이어 가면 그쪽이 쌓은 상태를 옛 값으로 덮는다.
    // 내려놓고 서버 값에서 다시 시작한다(다음 evaluate 가 담당이면 다시 띄운다 — AIPlayer.adopt).
    // AI 대전(로컬)에서는 연결 상태가 바뀌지 않아 아무 일도 없다.
    //
    // 끊긴 채로 AWAY_MS 가 지나면 **그때 바로** 내 AI들을 세운다(돌아올 때까지 기다리지 않는다).
    //   끊긴 동안 AI 타이머가 한 쓰기는 버려지지 않고 SDK 큐에 쌓였다가 재연결 때 한꺼번에 나간다 —
    //   보드는 통째로 덮어쓰고 돈·라이프도 절대값이라, 그 사이 다른 사람이 굴린 AI의 시간이 되감긴다.
    //   AWAY_MS 는 남들이 나를 담당에서 빼는 시점과 같다. 거기서 멈추면 큐에 남는 것은 '아직 내가 담당이던'
    //   마지막 몇 초뿐이고, 그건 새 담당의 다음 업로드가 다시 덮는다.
    let disconnectedAt: number | null = null;
    let awayTimer: ReturnType<typeof setTimeout> | null = null;
    const clearAwayTimer = () => { if (awayTimer) { clearTimeout(awayTimer); awayTimer = null; } };
    const unsubC = onRtdbConnected(isConnected => {
      if (!isConnected) {
        if (disconnectedAt === null) {
          disconnectedAt = Date.now();
          clearAwayTimer();
          // AI 대전은 연결이 원래 없다(이 콜백이 처음부터 false 로 온다) — 거기서 세우면 판이 멈춘다.
          if (!multiplayerService.isLocalMatch()) {
            awayTimer = setTimeout(() => {
              awayTimer = null;
              console.log('[GameLayout] Offline for a while — pausing my AI seats until reconnect');
              aiPausedOfflineRef.current = true;
              aiPlayerManager.stopAll();
            }, AWAY_MS);
          }
        }
        return;
      }
      clearAwayTimer();
      aiPausedOfflineRef.current = false;
      const wasAwayFor = disconnectedAt === null ? 0 : Date.now() - disconnectedAt;
      disconnectedAt = null;
      if (wasAwayFor >= AWAY_MS) {
        console.log(`[GameLayout] Reconnected after ${Math.round(wasAwayFor / 1000)}s — re-adopting AI seats from server`);
        aiPlayerManager.stopAll();
        evaluate();
      }
    });

    return () => { unsubP(); unsubG(); unsubC(); clearInterval(iv); clearAwayTimer(); resetPresenceTracking(); };
  }, [isMultiplayer, multiRoomId, user]);

  // ─── AI 정리 ────────────────────────────────────────────────────
  useEffect(() => {
    return () => { aiPlayerManager.stopAll(); };
  }, [multiRoomId]);

  // ─── [FIX-HOLD] 일시정지 버튼 · 세로 화면 가드 (싱글·스토리 전용) ──────────
  //   멀티는 모두가 같은 시계로 도는 판이라 혼자 멈출 수 없다 — 버튼도 가드 정지도 걸지 않는다.
  //   스토어의 isPaused 가 아니라 GameManager 의 '보류'를 쓴다(이유: GameManager.holds 주석).
  const [userPaused, setUserPaused] = useState(false);
  useEffect(() => {
    if (isMultiplayer) return;
    const gm = GameManager.getInstance();
    gm.setHold("user", userPaused);
    return () => gm.setHold("user", false);
  }, [isMultiplayer, userPaused]);

  //   세로 화면 가드: 예전에는 "가로로 돌려 주세요" 화면이 게임을 가리기만 하고 멈추지는 않았다 —
  //   폰을 세로로 든 동안에도 적이 걸어 들어와 라이프가 깎였다. 가드가 보이는 동안 게임을 세운다.
  useEffect(() => {
    if (isMultiplayer || typeof window === "undefined" || !window.matchMedia) return;
    const gm = GameManager.getInstance();
    const lists = PORTRAIT_GUARD_QUERIES.map(q => window.matchMedia(q));
    const apply = () => gm.setHold("portrait", lists.some(l => l.matches));
    apply();
    // 미디어쿼리 change 를 주지 않는 구형 브라우저 대비로 resize·orientationchange 도 듣는다.
    lists.forEach(l => l.addEventListener?.("change", apply));
    window.addEventListener("resize", apply);
    window.addEventListener("orientationchange", apply);
    return () => {
      lists.forEach(l => l.removeEventListener?.("change", apply));
      window.removeEventListener("resize", apply);
      window.removeEventListener("orientationchange", apply);
      gm.setHold("portrait", false);
    };
  }, [isMultiplayer]);

  // ── Handlers ──────────────────────────────────────────────────

  const handleStartWave = async () => {
    if (isWaveActive) return;
    // 막지는 않는다 — 되묻기만 한다.
    if (useGameStore.getState().towers.length === 0
      && (!(await askConfirm(t("alerts.startWithoutPokemon"), t("hud.startWave"))) || useGameStore.getState().isWaveActive)) return;
    nextWave();
    WaveSystem.getInstance().startWave(useGameStore.getState().wave);
  };

  const handleOpenPicker = () => {
    // [FIX-FULL-TEAM] 이미 6마리면 입장료(20G)를 받지 않고 안내만 한다.
    //   예전에는 20G 를 내고 포켓몬까지 고른 뒤, 맵에 놓는 순간에야 "최대 6마리"로 막혔다
    //   (포켓몬 값은 환불되지만 입장료는 돌아오지 않았다).
    if (useGameStore.getState().towers.length >= 6) { showToast(t("alerts.maxPokemon")); return; }
    // [STORY-FEE-FIX] 스토리 모드에서 배치 가능한 히어로가 하나도 없으면(전부 배치됨) 20G를 물리지 않는다.
    //   기존엔 20G 내고 '모두 배치됨' 안내만 보게 됐음 → 안내 화면은 무료로 연다.
    if (storyAccumulatedPool && storyAccumulatedPool.length > 0) {
      // [DUP-FIX] 진화하면 pokemonId가 바뀌어 같은 히어로가 '미배치'로 복귀하던 exploit 차단
      //   — 배치 당시 기본형(basePokemonId) 기준으로 판정.
      const placed = new Set(useGameStore.getState().towers.map(t => t.basePokemonId ?? t.pokemonId));
      const available = storyAccumulatedPool.filter(id => !placed.has(id));
      if (available.length === 0) { setShowPicker(true); return; }
    }
    if (!spendMoney(20)) { showToast(t("gameLayout.notEnoughMoneyPicker")); return; }
    setShowPicker(true);
  };

  // ─── 스토리 모드 초기화: location.state → gameStore ────────────────────────
  useEffect(() => {
    if (isStoryMode && storyChapterNumber !== null) {
      const enemyTypes = locationState.enemyTypes ?? null;
      useGameStore.setState({
        storyChapterNumber,
        storyTotalWaves,
        storyEnemyTypes: enemyTypes,
      });
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isStoryMode, storyChapterNumber, storyTotalWaves]);

  // ─── 이어하기 저장 — 싱글·스토리의 웨이브 사이 상태를 따라 적는다 ────────
  const runKind = isStoryMode ? "story" : "single";
  useEffect(() => {
    if (isMultiplayer) return;
    return runSaveService.track(runKind, isStoryMode ? locationState : null);
  // 판 하나 동안 바뀌지 않는다(location.state 는 입장할 때 한 번 정해진다).
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMultiplayer, runKind]);

  /** 끝난 판에서 나간다 — 이어 할 것이 없으니 저장본을 지운다. */
  const handleFinishRun = () => { runSaveService.clear(runKind); handleResetAndLeave(); };

  // ─── 스토리 챕터 클리어 처리 ─────────────────────────────────────────────
  const [crashSeen, setCrashSeen] = useState(false);
  const markCrashSeen = useCallback(() => setCrashSeen(true), []);
  const storyStars = () => StoryProgressService.computeStars({
    livesLost: Math.max(0, INITIAL_LIVES_SINGLE - useGameStore.getState().lives), totalLives: INITIAL_LIVES_SINGLE,
    wavesCleared: storyTotalWaves ?? 30, targetWaves: storyTotalWaves ?? 30,
  });
  const handleStoryClearComplete = useCallback(() => {
    if (!storyChapterId || storyChapterNumber === null) return;
    // 클리어 기록 저장
    const totalW = storyTotalWaves ?? 30;
    storyProgressService.markCleared(storyChapterId, {
      stars: storyStars(), // 이미 받은 별이 더 많으면 그쪽이 남는다
      bestWave: totalW,
    });
    // 챕터별 스토리 업적 달성
    achievementService.onStoryClear(storyChapterNumber);
    runSaveService.clear("story");
    // storyClear 플래그 초기화 후 /story 복귀
    useGameStore.setState({ storyClear: false, storyChapterNumber: null, storyTotalWaves: null });
    navigate('/story');
  }, [storyChapterId, storyChapterNumber, storyTotalWaves, navigate]);

  /**
   * 햄버거 메뉴의 "메인 메뉴로". 멀티에서 **살아 있는 채로** 나가면 되돌릴 수 없으므로 한 번 묻는다
   * (유저 대전: 패배로 정산되고 자리는 AI가 이어받는다 / AI 대전: 판이 끝난다).
   * 이미 탈락했거나 결과 화면에서 나가는 길은 묻지 않는다.
   */
  const handleLeaveFromMenu = async () => {
    if (isMultiplayer && !defeatedRef.current && !showGameOverModal) {
      // 유저 대전에서 남은 사람이 나뿐이면 자리를 이어받을 판이 없다 — 방이 닫히고 그 자리에서 정산된다.
      const key = multiplayerService.isLocalMatch() ? "gameLayout.leaveConfirmPve"
        : otherHumansAliveRef.current ? "gameLayout.leaveConfirmPvp"
        : "gameLayout.leaveConfirmPvpLast";
      if (!(await askConfirm(t(key)))) return;
    }
    handleResetAndLeave();
  };

  const handleResetAndLeave = () => {
    // [FIX] leaveRoom을 여기서 또 부르지 않는다. onLeaveGame(App.handleLeaveGame)이 이미
    //   같은 방에 leaveRoom을 부르는데, 둘이 동시에 나가면 같은 rooms/{id} 노드에 트랜잭션
    //   두 개가 붙는다. 한쪽이 방을 지우는 동안 다른 쪽이 재시도를 반복하면서 퇴장이
    //   늘어졌고, App 쪽은 그 await 뒤에 navigate 하므로 "메인 메뉴로"가 먹통으로 보였다.
    if (isMultiplayer) clearMatch();
    onLeaveGame(); // leaveRoom → resetGame() → navigate (순서는 App.handleLeaveGame 주석 참고)
    // 스토리 모드일 때는 /story로 오버라이드
    if (isStoryMode) navigate('/story');
  };

  const handleSpeedToggle = () =>
    setSpeed(gameSpeed === 1 ? 3 : gameSpeed === 3 ? 5 : 1);

  // ── Render ────────────────────────────────────────────────────

  // ── 맵 위 띠의 조각 ─────────────────────────────────────────
  // 수치는 라벨 대신 아이콘 — 이름은 title·aria-label 로 준다(폰 가로 폭이 모자라다).
  const hudTiles = (
            <>
              <HudTile title={t('hud.gold')} aria-label={t('hud.gold')}>
                <Emoji glyph="🪙" size={16} /><HudVal $c="gold">{money}G</HudVal>
              </HudTile>
              <HudTile title={t('hud.lives')} aria-label={t('hud.lives')}>
                <Emoji glyph="❤️" size={16} /><HudVal $c="red">{lives}</HudVal>
              </HudTile>
              <HudTile title={t('hud.wave')} aria-label={t('hud.wave')}>
                <Emoji glyph="🌊" size={16} />
                <HudVal $c="blue">{wave}{!isMultiplayer && <Sub>/{storyTotalWaves ?? 50}</Sub>}</HudVal>
              </HudTile>
              <HudTile title={t('hud.pokemon')} aria-label={t('hud.pokemon')}>
                <Emoji glyph="🎒" size={16} /><HudVal $c="white">{towers.length}<Sub>/6</Sub></HudVal>
              </HudTile>
            </>
  );
  const hudClock = (
          <>
            {isMultiplayer ? (
              <PhaseChip $phase={multiPhase}>
                <Emoji glyph={phaseEmoji(multiPhase)} size={13} />{" "}
                {getPhaseText(multiPhase, multiRound, multiCountdown, t)}
              </PhaseChip>
            ) : (
              <TimeRow>
                <TimeChip><Emoji glyph="⏰" size={12} /> {formatTime(gameTime)} <Emoji glyph={timeOfDay === "day" ? "☀️" : "🌙"} size={12} /></TimeChip>
                {/* [FIX-HOLD] 일시정지 — 아이콘만 두고 이름은 aria-label·title 로 준다(패널 폭이 좁다). */}
                <PauseBtn
                  type="button"
                  $on={userPaused}
                  disabled={gameOver}
                  aria-pressed={userPaused}
                  aria-label={userPaused ? pauseText.resume : pauseText.pause}
                  title={userPaused ? pauseText.resume : pauseText.pause}
                  onClick={() => setUserPaused(v => !v)}
                >
                  {userPaused ? <Play size={14} /> : <Pause size={14} />}
                </PauseBtn>
              </TimeRow>
            )}
          </>
  );
  // 시설(프렌들리숍·콘테스트 홀) 두 칸 — 띠 끝에 작은 칸으로, 열 수 있을 때만 누른다.
  const shopOpenable = !!shopOcc && shopOcc.tier >= 1 && !isWaveActive;
  const contestOpenable = !!contestOcc && contestOcc.tier >= 1 && !isWaveActive;
  const facilityChips = (
    <>
      <FacChip type="button" $on={!!shopOcc} disabled={!shopOpenable} title={t('facility.shop')}
        onClick={() => shopOcc && setManageTowerId(shopOcc.id)}>
        <Store size={13} /> {shopOcc ? `Lv.${shopOcc.tier}` : '—'}
      </FacChip>
      <FacChip type="button" $on={!!contestOcc} disabled={!contestOpenable} title={t('facility.contest')}
        onClick={() => contestOcc && setManageTowerId(contestOcc.id)}>
        <Award size={13} /> {contestOcc ? `Lv.${contestOcc.tier}` : '—'}
      </FacChip>
    </>
  );
  const centerPanel = (
        <CenterPanel>
          <GameCanvas />
          <WaveBanner />
          {!isMultiplayer && userPaused && !gameOver && (
            <PausedBanner role="status">{pauseText.pause}</PausedBanner>
          )}
          {multiRoomId && (
            <BattlePhaseUI roomId={multiRoomId} summaryHidden={showGameOverModal} onSummaryShown={handleSummaryShown} />
          )}
        </CenterPanel>
  );

  return (
    <AppContainer data-game>

      {/* Portrait guard – mobile/tablet 세로 화면 */}
      <PortraitGuard>
        <RotateEmoji><Emoji glyph="📱" size={40} /></RotateEmoji>
        <RotateMsg>{t('hud.rotateDevice')}</RotateMsg>
      </PortraitGuard>

      {/* Multiplayer loading overlay */}
      {isMultiplayer && multiLoading && (
        <MultiLoadingOverlay>
          <MultiLoadingBox>
            <LoadTitle>{t("gameLayout.loadingTitle")}</LoadTitle>
            <LoadDesc>{t("gameLayout.loadingDesc1")}<br />{t("gameLayout.loadingDesc2")}</LoadDesc>
            <LoadDots><span /><span /><span /></LoadDots>
          </MultiLoadingBox>
        </MultiLoadingOverlay>
      )}

      {/* ─── 배치: 맵 위 띠(시너지·수치·시계·시설) + 맵 | 오른쪽 기둥(상점·버튼) ───
           왼쪽 기둥을 두던 때는 노트북·태블릿에서 맵 위아래가 비고 맵이 작았다(2026-12-03 시안 비교, 맵 한 칸 +27~31%). */}
      <GamePane>

        {/* ▌TOP: 시너지 | 수치 · 시계 · 시설 */}
        <TopBar data-game-bar>
          <SynergyBar />
          <TopDivider aria-hidden="true" />
          <TopHud>{hudTiles}</TopHud>
          <TopClock>{hudClock}</TopClock>
          {/* 멀티플레이엔 알바 시스템이 없어 시설을 숨긴다 */}
          {!isMultiplayer && <TopFac>{facilityChips}</TopFac>}
        </TopBar>

        {/* ▌CENTER: 맵 */}
        <StageCell>
          <Backdrop aria-hidden style={{ backgroundImage: `url(${mapThumbnailById(currentMap)})` }} />
          {centerPanel}
        </StageCell>

        {/* ▌RIGHT: 상점 + 액션 버튼 */}
        <RightPanel>
          {/* 상점 영역 */}
          <ShopWrapper>
            <ShopHdr>
              <ShopHdrTitle><Emoji glyph="🏪" size={14} /> {t("shop.title")}</ShopHdrTitle>
            </ShopHdr>
            <Shop embedded />
          </ShopWrapper>

          {/* 액션 버튼 영역 */}
          <ActionArea>
            {/* 폰 가로에선 띠가 좁아 시설 칸을 여기로 내린다(띠의 TopFac 은 숨김) */}
            {!isMultiplayer && <PanelFac>{facilityChips}</PanelFac>}
            <BtnGrid>

              {/* 웨이브 시작 / 멀티 페이즈 */}
              {!isMultiplayer ? (
                <DsBtn $v="wave" $pulse={pulseWave}
                  onClick={handleStartWave} disabled={isWaveActive}>
                  <Ico><Emoji glyph="🎯" size={18} /></Ico>
                  <Lbl>{isWaveActive ? t("hud.inProgress") : t("hud.startWave")}</Lbl>
                </DsBtn>
              ) : (
                <DsBtn $v="wave" disabled>
                  <Ico><Emoji glyph={phaseEmoji(multiPhase)} size={18} /></Ico>
                  <Lbl>R{multiRound}</Lbl>
                </DsBtn>
              )}

              {/* 포켓몬 구입 */}
              <DsBtn $v="shop" $pulse={pulsePokemon} onClick={handleOpenPicker}>
                <Ico><Emoji glyph="🏪" size={18} /></Ico>
                <Lbl>{t("hud.addPokemon")}</Lbl>
              </DsBtn>

              {/* 포켓몬 관리 */}
              <DsBtn $v="manage" onClick={() => setShowPokemonManager(true)}>
                <Ico><Emoji glyph="🎒" size={18} /></Ico>
                <Lbl>{t("hud.managePokemon")}<LblSub> ({towers.length}/6)</LblSub></Lbl>
              </DsBtn>

              {/* 배속 / 상대방 보기 */}
              {!isMultiplayer ? (
                <DsBtn $v="speed" onClick={handleSpeedToggle}>
                  <Ico><Emoji glyph="⚡" size={18} /></Ico>
                  <Lbl>{gameSpeed}×</Lbl>
                </DsBtn>
              ) : multiRoomId ? (
                <DsBtn $v="rival" onClick={() => setShowMultiView(true)}>
                  <Ico><Emoji glyph="👁" size={18} /></Ico>
                  <Lbl>{t("hud.rival")}</Lbl>
                </DsBtn>
              ) : null}

            </BtnGrid>

            {/* 유틸 버튼 행 */}
            <UtilRow>
              <HamBtn onClick={() => setShowHamMenu(v => !v)}>
                <Emoji glyph="☰" size={14} /> {t('hud.menu')}
              </HamBtn>
              <CfgBtn onClick={() => setShowSettings(true)}>
                <Emoji glyph="⚙️" size={14} /> {t('nav.settings')}
              </CfgBtn>
            </UtilRow>
          </ActionArea>
        </RightPanel>
      </GamePane>

      {/* ─── Hamburger menu ─────────────────────────────────── */}
      {showHamMenu && (
        <>
          <HamBackdrop onClick={() => setShowHamMenu(false)} />
          <HamPanel>
            <HamHdr>
              <HamHdrTitle>{t('hud.menu')}</HamHdrTitle>
              <HamClose onClick={() => setShowHamMenu(false)}>✕</HamClose>
            </HamHdr>
            <HamItem onClick={() => { setShowAchievements(true);  setShowHamMenu(false); }}>
              <Emoji glyph="🏆" size={15} /> {t("gameLayout.navAchievements")}
            </HamItem>
            {/* [FREE-TIER] 오프라인 모드에서는 서버 의존 메뉴(전당/랭킹) 숨김 */}
            {!authService.isOfflineMode() && (
              <>
                <HamItem onClick={() => { setShowHallOfFame(true);    setShowHamMenu(false); }}>
                  <Emoji glyph="🏛️" size={15} /> {t("gameLayout.navHallOfFame")}
                </HamItem>
                <HamItem onClick={() => { setShowRankings(true);      setShowHamMenu(false); }}>
                  <Emoji glyph="📊" size={15} /> {t("gameLayout.navRankings")}
                </HamItem>
              </>
            )}
            {isMultiplayer && (
              <HamItem onClick={() => { setShowMultiView(true);   setShowHamMenu(false); }}>
                <Emoji glyph="👥" size={15} /> {t('hud.multiView')}
              </HamItem>
            )}
            <HamDivider />
            <HamItem $danger onClick={() => { setShowHamMenu(false); handleLeaveFromMenu(); }}>
              <Emoji glyph="🚪" size={15} color={C.red} /> {t("gameLayout.navMainMenu")}
            </HamItem>
          </HamPanel>
        </>
      )}

      {/* ─── Modals ─────────────────────────────────────────── */}
      {showPicker         && <PokemonPicker   onClose={() => setShowPicker(false)} storyHeroPool={storyAccumulatedPool} />}
      {showPokemonManager && <PokemonManager  onClose={() => setShowPokemonManager(false)} />}
      {showSettings       && <Settings        onClose={() => setShowSettings(false)} />}
      {showAchievements   && <AchievementsPanel onClose={() => setShowAchievements(false)} />}
      {showHallOfFame     && <HallOfFame      onClose={() => setShowHallOfFame(false)} />}
      {showRankings       && <Rankings        onClose={() => setShowRankings(false)} />}
      {showMultiView && multiRoomId && (
        <MultiplayerView roomId={multiRoomId} onClose={() => setShowMultiView(false)} />
      )}
      {showGameOverModal && multiRoomId && user && (
        <MultiplayerGameOverModal
          roomId={multiRoomId}
          players={finalPlayers}
          rankings={finalRankings}
          myUserId={user.uid}
          onClose={async () => {
            gameOverClosedRef.current = true;
            setShowGameOverModal(false);
            // [M2-FIX] finalizeGame(레이팅 계산·기록)을 반드시 await 완료한 뒤 방을 나간다.
            //   마지막 생존자는 leaveRoom이 방/게임상태를 삭제하는데, 예전엔 await 없이 병행 실행되어
            //   ELO 쓰기가 삭제와 경합해 조용히 유실될 수 있었음.
            try {
              await multiplayerService.finalizeGame(multiRoomId);
            } catch (err) {
              console.warn("[GameLayout] finalizeGame failed:", err);
            }
            handleResetAndLeave();
          }}
        />
      )}

      {/* ─── Floating overlays ──────────────────────────────── */}
      {/* 전 모드 보스 연출: 스토리 최종 보스=웅장 컷인 / 그 외 모든 보스=라이트 배너 */}
      <BossCutIn
        chapterNumber={isStoryMode ? storyChapterNumber : null}
        bossName={isStoryMode ? locationState.bossName : undefined}
      />
      {isStoryMode && !crashSeen && (() => {
        const ch = AEGIS_STORY_CHAPTERS.find(c => c.id === storyChapterId);
        return ch?.crashDialogue ? <StoryCrash chapter={ch} onSeen={markCrashSeen} /> : null;
      })()}
      <SynergyDetails />
      {/* ─── Modals 우선순위 시퀀스 제어 ─── */}
      {/* 1. 웨이브 보상 (최우선) */}
      {waveEndItemPick && !wave50Clear && !storyClear && <WaveEndPicker />}

      {/* 2. 알바 마일스톤 (웨이브 보상 완료 후) */}
      {clerkOrScoutPromptQueue && clerkOrScoutPromptQueue.length > 0 && !waveEndItemPick && <WorkMilestoneModal />}

      {/* 3. 진화 확인 (알바 마일스톤 완료 후) */}
      {/* [A3-FIX] 웨이브 진행 중엔 전체화면 진화 확인 모달을 띄우지 않는다(입력 차단 → 라이프 누수 방지). 웨이브 종료 후 표시. */}
      {evolutionConfirmQueue && evolutionConfirmQueue.length > 0 && !isWaveActive && !waveEndItemPick && clerkOrScoutPromptQueue.length === 0 && <EvolutionConfirmModal />}

      {/* 4. 스킬 픽커 (진화 확인 완료 후) */}
      {skillChoiceQueue && skillChoiceQueue.length > 0 && !waveEndItemPick && clerkOrScoutPromptQueue.length === 0 && evolutionConfirmQueue.length === 0 && <SkillPicker />}
      {storyClear && storyChapterId && (() => {
        const ch = AEGIS_STORY_CHAPTERS.find(c => c.id === storyChapterId);
        return ch ? (
          <StoryEnding
            chapter={ch}
            stars={storyStars()}
            withCrash={!crashSeen && crashDue(ch.chapterNumber, useGameStore.getState().towers)}
            onComplete={handleStoryClearComplete}
          />
        ) : null;
      })()}

      {wave50Clear && (
        <Wave50ClearModal
          onContinue={() => useGameStore.setState({ wave50Clear: false, isPaused: false })}
          onRestart={handleFinishRun}
        />
      )}

      {gameOver && !isMultiplayer && (
        <RunResultModal
          story={isStoryMode}
          onRetry={() => { runSaveService.clear(runKind); onRetry(isStoryMode ? locationState : undefined); }}
          onLeave={() => { runSaveService.clear(runKind); onLeaveGame(isStoryMode ? "/story" : undefined); }}
        />
      )}

      {vanished && (
        <GameOverOverlay>
          <GameOverModal role="alertdialog" aria-labelledby="vanished-title">
            <GameOverTitle id="vanished-title">{t("gameLayout.vanishedTitle")}</GameOverTitle>
            <p>{t(vanished.rated ? "gameLayout.vanishedRated" : "gameLayout.vanishedVoid")}</p>
            <RestartBtn autoFocus onClick={handleResetAndLeave}>{t("gameLayout.vanishedLeave")}</RestartBtn>
          </GameOverModal>
        </GameOverOverlay>
      )}

      {battleResultToast && isMultiplayer && !summaryShown && (
        <ResultToast $won={battleResultToast.won}>
          <ToastIco><Emoji glyph={battleResultToast.won ? "🏆" : "💔"} size={28} /></ToastIco>
          <ToastBody>
            <ToastTitle>
              {battleResultToast.won ? t("gameLayout.toastWin") : t("gameLayout.toastLose")}
            </ToastTitle>
            <ToastDetails>
              {battleResultToast.won ? (
                <ToastLine $pos={true}>{t("gameLayout.toastGoldEarned", { gold: battleResultToast.goldDelta })}</ToastLine>
              ) : (
                <>
                  <ToastLine $pos={false}>{t("gameLayout.toastLivesLost", { lives: battleResultToast.livesDelta })}</ToastLine>
                  {battleResultToast.goldDelta > 0 && (
                    <ToastLine $pos={true}>{t("gameLayout.toastConsolation", { gold: battleResultToast.goldDelta })}</ToastLine>
                  )}
                </>
              )}
            </ToastDetails>
          </ToastBody>
        </ResultToast>
      )}
    </AppContainer>
  );
};
// ─────────────────────────────────────────────────────────────────
// Styled Components — docs/DESIGN.md 의 디자인 시스템을 따른다.
// 값은 tokens.ts, 창틀·글자는 pixel.ts 에서만 가져온다.
// ─────────────────────────────────────────────────────────────────

// ── 반응형 헬퍼 (가로화면 고정 게임 전용) → lMedia 사용 ──────────

// ── Root ──────────────────────────────────────────────────────────

const AppContainer = styled.div`
  width: 100vw;
  height: 100vh;
  /* 폰 브라우저는 100vh 를 주소창이 접혔을 때 높이로 잡아, 주소창이 보이면 아래 HUD 가 화면 밖으로 밀린다
     (overflow: hidden 이라 스크롤로도 못 꺼낸다). 보이는 높이(dvh)를 아는 브라우저는 그걸 쓴다. */
  height: 100dvh;
  background: ${C.bg};
  color: ${C.text};
  ${pixelText}
  overflow: hidden;
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  /* 오른쪽 아래 「메뉴 · 설정」 줄의 높이 + 틈. 창(ModalOverlay)이 이만큼 아래를 비운다. */
  --util-clear: 56px;
  ${lMedia.compact} { --util-clear: 48px; }
`;

// Portrait orientation guard (모바일/태블릿 세로 전용)
const PortraitGuard = styled.div`
  display: none;
  @media (max-width: 1024px) and (orientation: portrait) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${SP.xl};
    position: fixed;
    inset: 0;
    background: ${C.bg};
    z-index: 99999;
  }
  /* [FIX] orientation 미디어쿼리 미지원 브라우저 대비 */
  @media (max-width: 500px) and (max-aspect-ratio: 1/1) {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: ${SP.xl};
    position: fixed;
    inset: 0;
    background: ${C.bg};
    z-index: 99999;
  }
`;
const RotateEmoji = styled.div`font-size: 48px; line-height: 1;`;
const RotateMsg   = styled.p`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl};
  color: ${C.blue};
  text-align: center;
  padding: 0 ${SP.xxl};
`;

// ── 배치 격자 ───────────────────────────────────────────────────
// 맵 위 띠 + 맵 | 오른쪽 기둥. 기둥 폭은 12px 글자를 담는 하한선에서 정한다(도트 폰트는 12px 미만에서 뭉개진다).

const GamePane = styled.div`
  display: grid;
  grid-template-columns: minmax(0, 1fr) 216px;
  grid-template-rows: auto minmax(0, 1fr);
  overflow: hidden;
  /* 맵 둘레 여백 색 */
  background: ${C.ink};
  border-top: ${SCALE}px solid ${C.divider};
  border-bottom: ${SCALE}px solid ${C.ink};

  /* [FIX] flex 자식으로서 남은 세로 공간을 채우고, 최소 높이 제한 제거 */
  flex: 1;
  min-height: 0;

  /* 넓은 화면 — 맵 옆 빈 곳을 오른쪽 칸에 준다. 안의 글(FONT.hud)도 함께 커진다 */
  ${lMedia.big} { grid-template-columns: minmax(0, 1fr) 300px; --hud-text: ${FONT.md}; }

  /* 태블릿 가로 (iPad 등, ≤1024px) */
  ${lMedia.tablet} { grid-template-columns: minmax(0, 1fr) 180px; }
  /* 폰 가로는 세로가 모자라 맵이 높이로 정해진다 — 기둥이 180px 이어도 맵이 줄지 않는다.
     152px 에선 액션 버튼 글자가 꺾였다. */
  ${lMedia.phone}   { grid-template-columns: minmax(0, 1fr) 180px; }
  ${lMedia.compact} { grid-template-columns: minmax(0, 1fr) 180px; }

  /* 세로 화면: PortraitGuard가 덮으므로 숨김 */
  @media (max-width: 1024px) and (orientation: portrait) { display: none; }
  /* [FIX] orientation 미디어쿼리 미지원 브라우저 대비: 극단적으로 좁은 세로 화면 */
  @media (max-width: 500px) and (max-aspect-ratio: 1/1) { display: none; }
`;

// ── HUD 수치 ──────────────────────────────────────────────────────

/** 한 단 파인 칸. 예전에는 반투명 유리 카드 + 대문자 라벨이라 게임 HUD가
    아니라 애널리틱스 위젯으로 읽혔다. */
const HudTile = styled.div`
  ${sunken()}
  padding: ${SP.sm};
  display: flex; flex-direction: column;
  min-width: 0;
  ${lMedia.compact} { padding: ${SP.xs}; }
`;

const HUD_COLOR: Record<string, string> = {
  gold: C.gold, red: C.red, blue: C.blue, white: C.text,
};
const HudVal = styled.span<{ $c: string }>`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl};
  line-height: 1.3;
  color: ${p => HUD_COLOR[p.$c] ?? C.text};
  white-space: nowrap;
  /* 폰 가로에서는 칸이 70px까지 줄어 24px 숫자가 넘친다. 12px이 도트 폰트의
     하한이므로 그 아래로는 내리지 않고 라벨과 같은 크기까지만 내린다. */
  ${lMedia.compact} { font-size: ${FONT.sm}; text-shadow: 1px 1px 0 ${C.textShadow}; }
`;

const Sub = styled.span`
  font-weight: 400;
  font-size: ${FONT.sm};
  color: ${C.textDim};
`;

const TimeChip = styled.div`
  ${sunken()}
  ${pixelText}
  font-size: ${FONT.sm};
  color: ${C.blue};
  padding: ${SP.sm} ${SP.xs};
  display: flex; align-items: center; justify-content: center; gap: ${SP.xs};
`;

/** 시계 칩 + 일시정지 버튼 한 줄(싱글·스토리). */
const TimeRow = styled.div`
  display: flex; align-items: stretch; gap: ${SP.xs};
  & > ${TimeChip} { flex: 1; min-width: 0; }
`;

/** 일시정지 토글 — 유틸 버튼(메뉴·설정)과 같은 얇은 창틀·같은 높이. 멈춰 있는 동안은 골드. */
const PauseBtn = styled.button<{ $on: boolean }>`
  ${p => btnThin(p.$on ? 'gold' : 'plain')}
  ${pixelBold}
  flex: 0 0 auto;
  min-width: 40px; min-height: 40px;
  display: flex; align-items: center; justify-content: center;
  color: ${C.text};
  touch-action: manipulation;
  appearance: none; -webkit-appearance: none;
  ${focusRing}
  &:disabled { cursor: default; opacity: 0.5; }
  ${lMedia.compact} { min-width: 36px; min-height: 36px; }
`;

/** 일시정지 중 맵 위 안내. 맵 조작(배치·이동)은 막지 않는다. 위쪽 가운데는 배치 취소 버튼 자리라 아래에 둔다. */
const PausedBanner = styled.div`
  ${win('plain')}
  ${pixelBold}
  ${shadowLg}
  position: absolute; bottom: ${SP.md}; left: 50%;
  transform: translateX(-50%);
  z-index: 5;
  font-size: ${FONT.lg};
  color: ${C.gold};
  white-space: nowrap;
  pointer-events: none;
`;

const PHASE_COLOR: Record<string, string> = {
  shopping:       C.gold,
  wave:           C.green,
  battle:         C.red,
  waiting_wave:   C.blue,
  waiting_battle: C.blue,
  loading:        C.blue,
};

const PhaseChip = styled.div<{ $phase: GamePhase }>`
  ${sunken()}
  ${pixelText}
  font-size: ${FONT.sm};
  padding: ${SP.sm} ${SP.xs};
  text-align: center;
  color: ${p => PHASE_COLOR[p.$phase] ?? C.blue};
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
`;

// ── Center Panel ──────────────────────────────────────────────────

const CenterPanel = styled.div`
  /* 맵 타일 15×10 → 3:2. 칸(StageCell) 안에서 가로·세로 어느 쪽이 모자라든 꽉 맞춘다. */
  aspect-ratio: 15 / 10;
  /* cqw/cqh 를 모르는 브라우저(iOS 15·Chrome 104 이하)용 대체값 — 없으면 폭이 0 이 되어 맵이 사라진다 */
  width: 100%; max-height: 100%;
  width: min(100cqw, 150cqh);
  flex: none;
  overflow: hidden;
  position: relative;
  z-index: 1;
  ${crisp}
`;

/** 맵 칸 — 크기를 재는 그릇(container query). 맵은 가운데. */
const StageCell = styled.div`
  grid-column: 1; grid-row: 2;
  position: relative;
  min-width: 0; min-height: 0;
  overflow: hidden;
  container-type: size;
  display: flex; align-items: center; justify-content: center;
`;
/** 판 둘레의 빈 곳 — 같은 맵의 작은 그림을 크게 깔고 어둡게 눌러, 판이 허공에 떠 있지 않게 한다. */
const Backdrop = styled.div`
  position: absolute; inset: 0; pointer-events: none;
  background-size: cover; background-position: center; image-rendering: pixelated;
  filter: brightness(0.32) saturate(0.7);
`;

// ── Right Panel ───────────────────────────────────────────────────

const RightPanel = styled.div`
  grid-column: 2; grid-row: 1 / span 2;
  background: ${C.panel};
  border-left: ${SCALE}px solid ${C.ink};
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

// ── 맵 위 띠 ──────────────────────────────────────────────────────
// 왼쪽: 「시너지」 + 칸들(SynergyBar, 남는 폭을 다 쓴다) | 오른쪽: 수치 · 시계 · 시설(고정 폭).
// 두 묶음 사이에 세로 구분선을 둬 시너지 칸과 골드 칸이 한 줄로 이어 붙어 보이지 않게 한다.

/** 띠 높이 = 칸 높이 + 위아래 여백(SP.xs) + 아래 선. 오른쪽 기둥의 「상점」 머리글도 이 높이라 두 선이 한 줄로 이어진다. */
const TOP_BAR_H = BAR_ITEM_H + 8 + SCALE;
const TOP_BAR_H_COMPACT = BAR_ITEM_H_COMPACT + 8 + SCALE;

const TopBar = styled.div`
  grid-column: 1; grid-row: 1;
  min-width: 0;
  box-sizing: border-box; height: ${TOP_BAR_H}px;
  background: ${C.panel};
  border-bottom: ${SCALE}px solid ${C.ink};
  display: flex; align-items: center; gap: ${SP.sm};
  padding: ${SP.xs} ${SP.sm};
  /* 시너지 목록 창이 띠 아래로 내려오므로 맵(z 1)보다 위 */
  position: relative; z-index: 5;
  /* 띠의 칸은 모두 같은 높이(시너지 칸과 같게 — SynergyBar 의 BAR_ITEM_H) */
  & ${HudTile}, & ${TimeChip}, & ${PhaseChip}, & ${PauseBtn} {
    box-sizing: border-box;
    height: ${BAR_ITEM_H}px; min-height: 0;
    padding-top: 0; padding-bottom: 0;
  }
  & ${PauseBtn} { min-width: ${BAR_ITEM_H}px; }
  & ${PhaseChip} { display: flex; align-items: center; justify-content: center; }
  ${lMedia.compact} {
    gap: ${SP.xs}; padding: ${SP.xs}; height: ${TOP_BAR_H_COMPACT}px;
    & ${HudTile}, & ${TimeChip}, & ${PhaseChip}, & ${PauseBtn} { height: ${BAR_ITEM_H_COMPACT}px; }
    & ${PauseBtn} { min-width: ${BAR_ITEM_H_COMPACT}px; }
  }
`;

const TopDivider = styled.div`
  flex: 0 0 auto;
  align-self: stretch;
  width: ${SCALE}px;
  margin: 0 ${SP.xs};
  background: ${C.ink};
  ${lMedia.compact} { margin: 0; }
`;

/** 수치 네 칸 — 아이콘과 숫자를 한 줄에. */
const TopHud = styled.div`
  flex: 0 0 auto;
  display: flex; gap: ${SP.xs};
  & > ${HudTile} { flex-direction: row; align-items: center; gap: ${SP.xs}; padding: ${SP.xs} ${SP.sm}; }
  & ${HudVal} { font-size: ${FONT.lg}; }
  ${lMedia.compact} {
    & > ${HudTile} { padding: ${SP.xs}; }
    & ${HudVal} { font-size: ${FONT.sm}; }
  }
`;

const TopFac = styled.div`
  flex: 0 0 auto;
  display: flex; gap: ${SP.xs};
  & > button { box-sizing: border-box; height: ${BAR_ITEM_H}px; min-height: 0; }
  ${lMedia.compact} { display: none; }
`;
/** 폰 가로 전용 — 오른쪽 기둥의 버튼 위 한 줄. */
const PanelFac = styled.div`
  display: none;
  ${lMedia.compact} {
    display: flex; gap: ${SP.xs};
    & > * { flex: 1; justify-content: center; }
  }
`;
const FacChip = styled.button<{ $on: boolean }>`
  ${p => btnThin(p.$on ? 'gold' : 'plain')}
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${p => (p.$on ? C.gold : C.textDim)};
  min-height: 40px;
  padding: 0 ${SP.sm};
  display: flex; align-items: center; gap: ${SP.xs};
  white-space: nowrap;
  ${focusRing}
  &:disabled { cursor: default; }
  ${lMedia.compact} { min-height: 36px; padding: 0 ${SP.xs}; }
`;

const TopClock = styled.div`
  flex: 0 0 auto;
  display: flex;
  & > * { flex: 1; }
  /* 작은 폰(폭 ≤700): 게임 시계는 숨기고 일시정지 버튼만 — 시너지 자리를 남긴다. */
  @media (max-width: 700px) and (orientation: landscape) { & ${TimeChip} { display: none; } }
`;

const ShopWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;

/* 상점 머리글 — 한 단 파인 띠에 골드 글자. 높이는 맵 위 띠와 같게(아래 선이 한 줄로 이어진다). */
const ShopHdr = styled.div`
  background: ${C.panelSunk};
  border-bottom: ${SCALE}px solid ${C.ink};
  box-sizing: border-box; height: ${TOP_BAR_H}px;
  padding: 0 ${SP.md};
  display: flex; align-items: center; justify-content: space-between;
  gap: ${SP.xs};
  flex-shrink: 0;
  ${lMedia.compact} { padding: 0 ${SP.sm}; height: ${TOP_BAR_H_COMPACT}px; }
`;

const ShopHdrTitle = styled.span`
  ${pixelBold}
  font-size: ${FONT.hud};
  color: ${C.gold};
  display: inline-flex; align-items: center; gap: ${SP.xs};
`;

const ActionArea = styled.div`
  flex-shrink: 0;
  padding: ${SP.sm};
  display: flex; flex-direction: column; gap: ${SP.sm};
  border-top: ${SCALE}px solid ${C.ink};
  ${lMedia.compact} { padding: ${SP.xs}; gap: ${SP.xs}; }
`;

// ── Action buttons ────────────────────────────────────────────────

/** 버튼 종류 → 창틀 액센트. 글자는 전부 흰색이고 정체성은 테두리가 진다. */
const BTN_COLOR = {
  wave:   'green',
  shop:   'gold',
  manage: 'blue',
  speed:  'purple',
  rival:  'red',
} as const satisfies Record<string, BtnColor>;

/**
 * 주목 신호 — 계단식 깜빡임.
 * 예전에는 1.5초마다 초록/주황 글로우가 바깥으로 번졌는데, 번지는 빛은 도트 UI에
 * 없는 표현이라 그것만으로 화면이 웹앱으로 읽힌다. 포켓몬 UI가 "지금 눌러라"를
 * 알리는 방법은 중간값 없는 깜빡임이다.
 */
const attn = keyframes`
  0%,  49%  { opacity: 1;    }
  50%, 100% { opacity: 0.45; }
`;

const BtnGrid = styled.div`
  display: grid; grid-template-columns: 1fr 1fr; gap: ${SP.xs};
`;

const DsBtn = styled.button<{ $v: keyof typeof BTN_COLOR; $pulse?: boolean }>`
  ${p => btn(BTN_COLOR[p.$v])}
  ${pixelBold}
  color: ${C.text};
  font-size: ${FONT.hud};
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 2px; height: 80px; width: 100%;
  padding: 0 2px;
  overflow: hidden;
  touch-action: manipulation;
  outline: none; appearance: none; -webkit-appearance: none;
  ${focusRing}
  ${focusRing}

  ${lMedia.big} { height: 96px; }

  ${p => p.$pulse && css`
    & > * { animation: ${attn} 0.9s steps(1, end) infinite; }
  `}

  ${lMedia.compact}  {
    /* 폰 가로에서 패널이 152px까지 줄어든다. 12px 창틀을 그대로 쓰면 버튼
       한 칸(70px) 중 24px이 테두리라 글자가 들어갈 자리가 없다 → 얇은 창틀에
       아이콘을 빼고 글자만 남긴다.
       폭이 넉넉해도(812~932px) 높이가 520px 이하면 같은 모양을 쓴다 — 80px 버튼 두 줄이
       세로를 다 먹어 시너지·상점 목록이 한 줄도 안 남았다(lMedia.compact). */
    ${p => btnThin(BTN_COLOR[p.$v])}
    height: 48px;
    padding: 0 2px;
  }
`;

const Ico = styled.span`
  font-size: ${ICON.lg}px; line-height: 1;
  ${lMedia.compact} { display: none; }
`;

const Lbl = styled.span`
  font-size: ${FONT.hud};
  line-height: 1.3;
  text-align: center;
  width: 100%;
  word-break: keep-all; overflow-wrap: break-word;
  ${lMedia.compact} { text-shadow: 1px 1px 0 ${C.textShadow}; }
`;

/** 라벨 뒤에 붙는 보유 수 등. 폰 가로에서는 줄바꿈이 한 줄 더 생겨 버튼을
    넘치므로 감춘다 — 같은 값이 왼쪽 HUD 칸에 이미 있다. */
const LblSub = styled.span`
  ${lMedia.tablet} { display: none; }
`;

// ── Util buttons (☰ / ⚙️) ─────────────────────────────────────────

const UtilRow = styled.div`
  display: flex; gap: ${SP.xs};
  /* [FIX] 메뉴·설정은 전체화면 모달(ModalOverlay, z-index 1000) 위에 남긴다.
     웨이브 보상·알바 마일스톤·진화 확인이 큐에 쌓여 있으면 오버레이가 HUD를 통째로 덮어
     "메뉴" 자체를 누를 수 없었다 → 모달을 전부 소화하기 전엔 게임에서 나갈 방법이 없었다.
     햄버거 백드롭(4000)/패널(4001)보다는 낮게 둬서 메뉴가 열리면 정상적으로 덮인다. */
  position: relative; z-index: 1100;
`;

/** 작은 컨트롤이라 얇은 창틀. btn()의 12px 테두리는 32px 높이를 잡아먹는다. */
const utilBase = css`
  ${pixelBold}
  flex: 1; min-height: 40px; min-width: 0;
  display: flex; align-items: center; justify-content: center; gap: ${SP.xs};
  font-size: ${FONT.hud};
  color: ${C.text};
  touch-action: manipulation;
  outline: none; appearance: none; -webkit-appearance: none;
  ${focusRing}
  ${focusRing}
  ${lMedia.compact} { min-height: 36px; }
`;

const HamBtn = styled.button`
  ${btnThin('plain')}
  ${utilBase}
`;
const CfgBtn = styled.button`
  ${btnThin('blue')}
  ${utilBase}
`;

// ── Hamburger menu panel ──────────────────────────────────────────

const HamBackdrop = styled.div`
  position: fixed; inset: 0; z-index: 4000;
`;

const HamPanel = styled.div`
  ${win('plain')}
  position: fixed;
  bottom: 72px; right: 14px;
  z-index: 4001;
  padding: 0 0 ${SP.sm};
  min-width: 208px;
  display: flex; flex-direction: column;
  ${lMedia.tablet} { right: 10px; bottom: 60px; min-width: 192px; }
  ${lMedia.phone}  { right: 8px;  bottom: 52px; min-width: 176px; }
`;

/**
 * 머리띠 — 창틀 '안쪽'을 꽉 채운다.
 * 모달(ModalHeader)은 좌우를 -FRAME_W 만큼 당겨 창틀 위까지 덮는 전면 띠지만,
 * 이 창은 200px 남짓이라 같은 방식을 쓰면 띠가 창틀 밖으로 삐져나와 보인다.
 * HamPanel이 좌우 패딩을 두지 않으므로 마진 없이도 안쪽 끝까지 닿는다.
 */
const HamHdr = styled.div`
  display: flex; align-items: center; justify-content: space-between;
  gap: ${SP.sm};
  margin: 0 0 ${SP.xs};
  padding: ${SP.xs} ${SP.xs} ${SP.xs} ${SP.md};
  background: ${C.panelSunk};
  border-bottom: ${SCALE}px solid ${C.ink};
`;
const HamHdrTitle = styled.span`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.gold};
`;

/** 닫기 — 창틀을 씌우지 않는다. 글리프 하나로 충분하고, 테두리를 두르면
    작은 컨트롤이 부풀어 올라 메뉴 항목보다 먼저 눈에 들어온다. */
const HamClose = styled.button`
  ${pixelBold}
  background: none; border: none; cursor: pointer;
  width: 28px; height: 28px; padding: 0; flex-shrink: 0;
  font-size: ${FONT.sm};
  color: ${C.textDim};
  display: flex; align-items: center; justify-content: center;
  transition: none;
  @media (hover: hover) { &:hover { color: ${C.text}; } }
  ${focusRing}
`;

/** 목록 항목 — hover 배경 대신 금색 한 겹(cursorOn)으로 선택을 표시한다. */
const HamItem = styled.button<{ $danger?: boolean }>`
  ${pixelText}
  ${cursorMark}
  background: none; border: none;
  /* 창틀이 없는 항목 — 바깥 창의 창틀 두께(--frame-w)를 물려받지 않게 0 으로 */
  --frame-w: 0px;
  padding: ${SP.sm} ${SP.md};
  font-size: ${FONT.sm};
  /* 나가기 항목도 글자는 흰색 — 빨간 12px 글자는 창 바탕 위 2.65:1. 경고색은 아이콘이 진다. */
  color: ${C.text};
  cursor: pointer; text-align: left;
  display: flex; align-items: center; gap: ${SP.sm};
  touch-action: manipulation;
  @media (hover: hover) { &:hover { ${cursorOn} } }
  &:focus-visible { outline: none; ${cursorOn} }
  ${lMedia.phone} { padding: ${SP.xs} ${SP.sm}; }
`;

const HamDivider = styled.div`
  height: ${SCALE}px; background: ${C.ink}; margin: ${SP.xs} 0;
`;

// ── Game over ─────────────────────────────────────────────────────

const GameOverOverlay = styled.div`
  position: fixed; inset: 0;
  background: rgba(20, 16, 26, 0.86);
  display: flex; justify-content: center; align-items: center;
  z-index: 9999;
`;
const GameOverModal = styled.div`
  ${win('red')}
  ${pixelText}
  padding: ${SP.xl};
  text-align: center;
  color: ${C.text};
  max-width: 90vw;
  font-size: ${FONT.sm};
  ${lMedia.phone} { padding: ${SP.lg}; }
`;
const GameOverTitle = styled.h2`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.display};
  color: ${C.red};
  margin-bottom: ${SP.lg};
  ${lMedia.phone} { font-size: ${FONT.xl}; margin-bottom: ${SP.sm}; }
`;
const RestartBtn = styled.button`
  ${btn('blue')}
  ${pixelBold}
  margin-top: ${SP.lg};
  padding: ${SP.sm} ${SP.xl};
  font-size: ${FONT.sm};
  color: ${C.text};
`;

// ── Multiplayer loading ───────────────────────────────────────────

const MultiLoadingOverlay = styled.div`
  position: fixed; inset: 0;
  /* backdrop-filter 는 쓰지 않는다 — 도트 UI 뒤가 흐려지면 즉시 웹앱으로 읽힌다. */
  background: rgba(20, 16, 26, 0.9);
  display: flex; justify-content: center; align-items: center;
  z-index: 99999;
`;
const MultiLoadingBox = styled.div`
  ${win('blue')}
  ${pixelText}
  display: flex; flex-direction: column; align-items: center; gap: ${SP.lg};
  padding: ${SP.xxl};
  ${lMedia.phone} { padding: ${SP.xl}; gap: ${SP.md}; }
`;
const LoadTitle = styled.div`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl};
  color: ${C.text};
  ${lMedia.phone} { font-size: ${FONT.sm}; }
`;
const LoadDesc  = styled.div`
  ${pixelText}
  font-size: ${FONT.sm};
  color: ${C.textSub};
  text-align: center; line-height: 1.6;
`;

/**
 * 로딩 표시 — 네모 블록 3개가 순서대로 켜진다.
 * 예전에는 원형 스피너가 돌고 그 아래 둥근 점이 부드럽게 튀었는데, 원과 이징은
 * 도트 UI에 없는 문법이다. steps()로 끊어 도트 게임의 대기 표시에 맞춘다.
 */
const dotStep = keyframes`
  0%,  32%  { opacity: 1;    }
  33%, 100% { opacity: 0.22; }
`;
const LoadDots = styled.div`
  display: flex; gap: ${SP.sm};
  span {
    width: 12px; height: 12px; background: ${C.blue};
    animation: ${dotStep} 0.9s steps(1, end) infinite;
    &:nth-child(1) { animation-delay: 0s;   }
    &:nth-child(2) { animation-delay: 0.3s; }
    &:nth-child(3) { animation-delay: 0.6s; }
  }
`;

// ── Battle result toast ───────────────────────────────────────────

const toastSlide = keyframes`
  0%  {opacity:0;transform:translateX(60px);}
  15% {opacity:1;transform:translateX(0);}
  80% {opacity:1;transform:translateX(0);}
  100%{opacity:0;transform:translateX(60px);}
`;
const ResultToast = styled.div<{ $won: boolean }>`
  ${p => win(p.$won ? 'green' : 'red')}
  ${pixelText}
  position: fixed; top: 80px; right: 20px; z-index: 9997;
  display: flex; align-items: center; gap: ${SP.md};
  min-width: 240px;
  animation: ${toastSlide} 5s ease forwards;
  pointer-events: none;
  ${lMedia.tablet} { right: 12px; min-width: 216px; }
  ${lMedia.phone}  { right: 8px;  min-width: 192px; gap: ${SP.sm}; }
`;
const ToastIco   = styled.div`
  font-size: 28px; line-height: 1; flex-shrink: 0;
  ${lMedia.phone} { font-size: ${ICON.lg}px; }
`;
const ToastBody  = styled.div`display:flex;flex-direction:column;gap:${SP.xs};min-width:0;`;
const ToastTitle = styled.div`
  ${pixelBold}
  font-size: ${FONT.xl};
  color: ${C.text};
  ${lMedia.phone} { font-size: ${FONT.sm}; text-shadow: 1px 1px 0 ${C.textShadow}; }
`;
const ToastDetails = styled.div`display:flex;flex-direction:column;gap:2px;`;
const ToastLine  = styled.div<{ $pos: boolean }>`
  ${pixelText}
  font-size: ${FONT.sm};
  color: ${p => (p.$pos ? C.gold : C.textSub)};
`;
