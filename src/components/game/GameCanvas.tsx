// src/components/game/GameCanvas.tsx

import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Stage,
  Layer,
  Rect,
  Line,
} from "react-konva";
import styled, { keyframes } from "styled-components";
import { useTranslation } from "../../i18n";
import { achievementService } from '../../services/AchievementService';
import { useGameStore } from "../../store/gameStore";
import { useShallow } from "zustand/react/shallow";
import { GameManager } from "../../game/GameManager";
import { getMapById, activeTeraTiles } from "../../data/maps";
import { obstacleTileSet } from "../../data/mapObstacles";
import { BoardView, BoardOverlay } from "./BoardView";
import { useSteadyTowers } from "../../hooks/useSteadyTowers";
import type { FacilitySpot } from "../../game/render/boardPaint";
import { saveService, SETTINGS_CHANGED_EVENT } from "../../services/SaveService";
import {
  activeFacilityTiles, isWorkLocked, isWorking, movePatch, WORK_FREE_WITHDRAW_WAVES,
} from "../../utils/facility.utils";
import { GamePokemon } from "../../types/game";
import { lMedia, isMobileOrTablet, isTouchDevice } from "../../utils/responsive.utils";
import { buyableHeldItems, shopTier, wavesToNextTier, getHeldItem } from "../../data/heldItems";
import { getAchievementById, resolveAchievementText } from "../../data/achievements";
import { Emoji } from "../shared/Emoji";
import { abilityEffectText } from '../../utils/abilities';
import { TypeBadge } from "../shared/TypeBadge";
import { showToast } from "../shared/Toast";
import { captureError } from "../../utils/sentry";
import { C, FONT, SP, SCALE, TYPE_COLOR, ICON } from "../../styles/tokens";
import { win, winThin, btnThin, sunken, pixelText, pixelBold, focusRing } from "../../styles/pixel";

/** 진화 알림의 글. 메가진화·거다이맥스·합체는 앞뒤 이름이 같아 한 번만 쓴다. */
const EVO_TOAST = { evo: 'game.evoToast', mega: 'game.megaToast', gmax: 'game.gmaxToast', fusion: 'game.fusionToast' } as const;
const TILE_SIZE = 64;
const MAP_WIDTH = 15;
const MAP_HEIGHT = 10;

// ─── 맵 배경 타입별 타일 테마 ─────────────────────────────────────────────────
type BackgroundType = 'grass' | 'desert' | 'snow' | 'cave' | 'water';

interface TileTheme {
  tileA: string;
  tileB: string;
  pathFill: string;
  stroke: string;
  pathStroke: string;
  pathLineStroke: string;
  pathLineOpacity: number;
}

const TILE_THEMES: Record<BackgroundType, TileTheme> = {
  grass: {
    tileA: '#4a7c3f', tileB: '#3d6b34', pathFill: '#7a5c3a',
    stroke: '#2d4f28', pathStroke: '#5c3f20', pathLineStroke: '#4a2e10', pathLineOpacity: 0.6,
  },
  desert: {
    tileA: '#c4a256', tileB: '#b8924a', pathFill: '#8a6a30',
    stroke: '#9a7830', pathStroke: '#6b4f22', pathLineStroke: '#5a3e18', pathLineOpacity: 0.6,
  },
  snow: {
    tileA: '#d0e8f5', tileB: '#b8d4e8', pathFill: '#7fb3d3',
    stroke: '#8ab4cc', pathStroke: '#5a90b8', pathLineStroke: '#3a70a0', pathLineOpacity: 0.55,
  },
  cave: {
    tileA: '#3a3240', tileB: '#2e2734', pathFill: '#1a1520',
    stroke: '#1e1824', pathStroke: '#0f0c14', pathLineStroke: '#080610', pathLineOpacity: 0.7,
  },
  water: {
    tileA: '#2a6fa8', tileB: '#235e90', pathFill: '#1a4a72',
    stroke: '#184060', pathStroke: '#102d4a', pathLineStroke: '#081e30', pathLineOpacity: 0.65,
  },
};

const getTileTheme = (bgType?: string): TileTheme =>
  TILE_THEMES[(bgType as BackgroundType) ?? 'grass'] ?? TILE_THEMES.grass;

// ─── 포켓몬 타입 색상 (테라스탈 타일·뱃지용) ────────────────────────────────
// 단일 출처는 tokens.ts 의 TYPE_COLOR. 여기 자체 팔레트(3세대풍 웹 색)를 들고 있어서
// **같은 '불꽃'이 캔버스에선 #F08030, 시너지 패널에선 #ff9d55** 로 갈라져 있었다.
// 테라 타일과 그 타일을 설명하는 툴팁이 서로 다른 색이던 셈이라 특히 눈에 띈다.
const typeColor = (t?: string) => (t && TYPE_COLOR[t]) || C.plain;
// 타입 한글/영문 라벨은 i18n(types.*)으로 처리한다 → 컴포넌트 내 typeLabel() 헬퍼 사용.

const AchievementToastDisplay: React.FC = () => {
  const { t } = useTranslation();
  const achievementToast = useGameStore(s => s.achievementToast);
  if (!achievementToast) return null;
  const ap = achievementToast.earnedAP ?? 3;
  const tierColor = ap >= 100 ? '#ff80ff' : ap >= 50 ? '#b9f2ff' : ap >= 25 ? '#FFD700' : ap >= 10 ? '#c0c0c0' : '#cd7f32';
  const isFirst = achievementToast.isFirstTime;
  // 세이브에 굳은 이름(achievementToast.name)이 아니라 정의를 통해 푼다 — 구버전 세이브는 한국어다.
  const def = getAchievementById(achievementToast.id);
  const label = def ? resolveAchievementText(def, t, 'name') : achievementToast.name;
  return (
    <AchievementToastPill key={achievementToast.timestamp} $color={tierColor} $first={isFirst}>
      <Emoji glyph={isFirst ? '🏆' : '✅'} size={14} />{' '}
      <AchPillName $first={isFirst}>{label}</AchPillName>
      {isFirst && <AchPillAP $color={tierColor}> +{ap}AP</AchPillAP>}
    </AchievementToastPill>
  );
};

export const GameCanvas: React.FC = () => {
  const { t } = useTranslation();
  /** 게임 루프 effect(마운트 1회)가 최신 번역을 쓰게 — 루프는 언어가 바뀌어도 다시 걸지 않는다. */
  const tRef = useRef(t);
  tRef.current = t;
  // 적·투사체는 여기서 구독하지 않는다 — BoardView 가 매 프레임 스토어에서 바로 읽어 그린다.
  // [FIX-CANVAS-RERENDER] 새 객체를 만드는 셀렉터를 비교 없이 쓰면 스토어의 **어떤** 값이 바뀌어도(매 프레임 gameTime)
  //   다시 그렸다 — 웨이브 사이 대기 중에도 Konva 트리 전체가 60fps 로 재조정됐다. 필드별 얕은 비교로 감싼다.
  const {
    pokemonToPlace, setPokemonToPlace, addTower, spendMoney, addMoney,
    isWaveActive, currentMap, evolutionToast,
  } = useGameStore(useShallow((state) => ({
    pokemonToPlace: state.pokemonToPlace,
    setPokemonToPlace: state.setPokemonToPlace,
    addTower: state.addTower,
    spendMoney: state.spendMoney,
    addMoney: state.addMoney,
    isWaveActive: state.isWaveActive,
    currentMap: state.currentMap,
    evolutionToast: state.evolutionToast,
  })));
  const towers = useSteadyTowers();

  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [rawMousePos, setRawMousePos] = useState({ x: 0, y: 0 });
  const [canvasScale, setCanvasScale] = useState(1);
  const [stageTop, setStageTop] = useState(16); // 판 위쪽 여백 = 여백의 절반(위아래 균등)
  const [hoveredTower, setHoveredTower] = useState<GamePokemon | null>(null);
  const [hoveredTile, setHoveredTile] = useState<{ kind: 'tera' | 'shop' | 'contest'; type?: string } | null>(null);
  const [repositionMode, setRepositionMode] = useState(false);
  const [selectedTowerForReposition, setSelectedTowerForReposition] = useState<GamePokemon | null>(null);
  const [touchStartPos, setTouchStartPos] = useState<{ x: number; y: number } | null>(null);
  const [mapBgImage, setMapBgImage] = useState<HTMLImageElement | null>(null);
  // 「그리드 표시」 설정 — 판 도중 설정 모달에서 바꾸면 SETTINGS_CHANGED_EVENT 로 바로 반영한다.
  const [showGrid, setShowGrid] = useState(() => saveService.load().settings?.showGrid === true);
  useEffect(() => {
    const onChange = () => setShowGrid(saveService.load().settings?.showGrid === true);
    window.addEventListener(SETTINGS_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(SETTINGS_CHANGED_EVENT, onChange);
  }, []);
  // 알바 회수 배치 대기열 — 선두 한 마리씩 플레이어가 칸을 찍는다.
  const pendingWorkWithdrawId = useGameStore(s => s.pendingWorkWithdrawIds[0] ?? null);
  const manageTowerId = useGameStore(s => s.manageTowerId);
  const setManageTowerId = useGameStore(s => s.setManageTowerId);
  const money = useGameStore(s => s.money);
  const heldItemInventory = useGameStore(s => s.heldItemInventory);
  const wave = useGameStore(s => s.wave);

  const lastTimeRef = useRef(performance.now());
  const containerRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<any>(null);
  const stageWrapRef = useRef<HTMLDivElement>(null);

  const map = React.useMemo(() => getMapById(currentMap), [currentMap]);
  // 활성 테라 타일(위치는 N웨이브마다 후보 spots 사이로 순환; 쉬는 시간에 미리 이동)
  const activeTera = React.useMemo(
    () => activeTeraTiles(map, wave, isWaveActive),
    [map, wave, isWaveActive]
  );
  // 시설(프렌들리숍·콘테스트 홀) = 길에서 가장 먼 칸 자동 계산. 멀티플레이는 빈 목록(알바 없음).
  const facility = React.useMemo(() => activeFacilityTiles(map), [map]);

  // ── i18n 헬퍼 ──────────────────────────────────────────────────────────────
  const typeLabel = (ty?: string) => (ty ? t(`types.${ty}`) : '');
  const heldName = (id?: string) => { const it = getHeldItem(id); return it ? t(`heldItems.${it.id}.name`) : ''; };
  const heldDesc = (id?: string) => { const it = getHeldItem(id); return it ? t(`heldItems.${it.id}.desc`) : ''; };

  // 테라스탈 타일 점유 동기화: 타워가 (현재 활성) teraTile 위에 있으면 teraType 세팅, 벗어나면 해제.
  useEffect(() => {
    const updateTower = useGameStore.getState().updateTower;
    for (const tower of towers) {
      const tx = Math.floor(tower.position.x / TILE_SIZE);
      const ty = Math.floor(tower.position.y / TILE_SIZE);
      const want = activeTera.find((t) => t.x === tx && t.y === ty)?.type;
      if (tower.teraType !== want) updateTower(tower.id, { teraType: want });
    }
  }, [towers, activeTera]);

  useEffect(() => {
    const updateScale = () => {
      if (!containerRef.current) return;
      const container = containerRef.current;
      // 폭이 좁거나(≤768) 세로가 짧은 폰 가로(높이 ≤520)는 촘촘 여백 — 폰 가로는 맵이 높이로 정해져 32px 여백이 그대로 맵을 줄였다.
      const tight = isMobileOrTablet() || window.innerHeight <= 520;
      const padding = tight ? 8 : 32;
      const scaleX = (container.clientWidth - padding) / (MAP_WIDTH * TILE_SIZE);
      const scaleY = (container.clientHeight - padding) / (MAP_HEIGHT * TILE_SIZE);
      const maxScale = isMobileOrTablet() ? 1.2 : 1.5;
      setCanvasScale(Math.min(scaleX, scaleY, maxScale));
      // 예전엔 위쪽이 늘 16px 이라 촘촘 여백(8px)일 때 판 아래가 8px 잘렸다.
      setStageTop(padding / 2);
    };
    updateScale();
    window.addEventListener("resize", updateScale);
    window.addEventListener("orientationchange", updateScale);
    return () => { window.removeEventListener("resize", updateScale); window.removeEventListener("orientationchange", updateScale); };
  }, []);

  useEffect(() => {
    let rafId: number | null = null;
    let intervalId: ReturnType<typeof setInterval> | null = null;
    const BG_FPS = 30;
    /** 한 번에 넘기는 게임 시간 상한(초) — 큰 dt 한 번에 적이 칸을 건너뛰지 않게. */
    const MAX_STEP = 0.1;
    /** [FIX-HIDDEN-TAB] 숨은 탭 한 번의 타이머에서 따라잡는 최대 걸음 수(= 최대 2초). */
    const MAX_CATCHUP_STEPS = 20;
    // performance.now() — 단조 시계라 시스템 시간이 뒤로 가도 dt 가 음수가 되지 않는다(Date.now 는 그럴 수 있다).
    const elapsed = () => {
      const now = performance.now();
      const sec = Math.max(0, (now - lastTimeRef.current) / 1000 || 0);
      lastTimeRef.current = now;
      return sec;
    };
    // [E1] 틱 하나가 던지면 예전엔 rAF 사슬이 거기서 끊겨 화면이 조용히 굳었다(숨은 탭 setInterval 은 반대로
    //   매 틱 같은 오류를 쏟았다). 한 번 튄 오류는 다음 프레임에 이어 가고, 연달아 계속 던지면 루프를 멈추고 알린다.
    //   오류 경계 밖이라 Sentry 전역 핸들러에 기대지 않고 연속 실패의 첫 건을 직접 보고한다.
    const MAX_TICK_FAILS = 60;
    let failStreak = 0;
    let halted = false;
    const step = (dt: number): boolean => {
      if (halted) return false;
      try {
        GameManager.getInstance().update(dt);
        failStreak = 0;
        return true;
      } catch (err) {
        if (failStreak++ === 0) {
          console.error("[GameCanvas] 게임 틱 오류:", err);
          captureError(err, { where: "GameManager.update" });
        }
        if (failStreak >= MAX_TICK_FAILS) {
          halted = true;
          stopLoops();
          showToast(tRef.current("game.loopError"));
        }
        return false;
      }
    };
    const tick = () => { step(Math.min(elapsed(), MAX_STEP)); };
    // [FIX-HIDDEN-TAB] 브라우저는 숨은 탭의 setInterval 을 1초에 한 번 이하로 늦춘다. 예전엔 그 1초 동안에도
    //   0.1초만 흘려서 숨은 탭의 게임이 실시간의 1/10 로 기어갔다(멀티에서 나만 웨이브가 안 끝나 판을 붙잡는다).
    //   지난 시간을 0.1초 걸음으로 나눠 따라잡는다 — 걸음 하나하나는 보이는 탭의 느린 프레임과 같은 크기라
    //   게임 규칙은 그대로다. 아주 길게 멈췄다 돌아온 경우(분 단위 절전)는 2초까지만 따라잡고 나머지는 버린다.
    const bgTick = () => {
      let left = elapsed();
      for (let i = 0; i < MAX_CATCHUP_STEPS && left > 0; i++) {
        const dt = Math.min(left, MAX_STEP);
        if (!step(dt)) break;
        left -= dt;
      }
    };
    const stopLoops = () => {
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      if (intervalId !== null) { clearInterval(intervalId); intervalId = null; }
    };
    const startRaf = () => {
      if (halted || rafId !== null) return;
      if (intervalId !== null) { clearInterval(intervalId); intervalId = null; }
      lastTimeRef.current = performance.now();
      // [FIX-KONVA-30FPS] 스토어는 매 프레임 바뀌는데 Konva 는 한 프레임 걸러 한 번만 그렸다(측정: 91프레임에 46회).
      //   React 가 이 콜백이 끝난 뒤(마이크로태스크)에 커밋하면, Konva 의 batchDraw 예약이 **이 루프의 다음
      //   rAF 보다 뒤에** 줄을 선다. 다음 프레임엔 루프가 먼저 돌아 또 커밋하는데, 그때는 아직 앞 프레임의
      //   그리기 예약이 처리 전(_waitingForDraw)이라 새 예약이 버려진다 → 격프레임. 커밋을 여기서 끝내고
      //   (flushSync) 그 **뒤에** 다음 rAF 를 걸면 Konva 그리기가 항상 먼저 줄을 서서 매 프레임 그린다.
      //   스프라이트의 돌진·넉백·걷기가 30fps 로 끊기던 원인.
      const loop = () => { tick(); flushSync(() => {}); if (!halted) rafId = requestAnimationFrame(loop); };
      rafId = requestAnimationFrame(loop);
    };
    const startInterval = () => {
      if (halted || intervalId !== null) return;
      if (rafId !== null) { cancelAnimationFrame(rafId); rafId = null; }
      lastTimeRef.current = performance.now();
      intervalId = setInterval(bgTick, 1000 / BG_FPS);
    };
    const handleVisibility = () => { if (document.hidden) startInterval(); else startRaf(); };
    document.addEventListener('visibilitychange', handleVisibility);
    document.hidden ? startInterval() : startRaf();
    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      stopLoops();
    };
  }, []);

  useEffect(() => {
    if (!map?.backgroundImage) { setMapBgImage(null); return; }
    const img = new window.Image();
    img.src = map.backgroundImage;
    img.onload = () => setMapBgImage(img);
    img.onerror = () => setMapBgImage(null);
  }, [map?.backgroundImage]);

  useEffect(() => {
    if (!isWaveActive && towers.length > 0) setRepositionMode(true);
    else if (isWaveActive) {
      // 회수 배치를 마치지 않은 채 웨이브를 시작하면 임의의 빈 칸으로 폴백 배치(갇힘 방지).
      // completeWorkWithdraw()는 어떤 경로로도 큐 선두를 제거하므로 루프는 반드시 끝난다.
      let guard = 0;
      while (useGameStore.getState().pendingWorkWithdrawIds.length > 0 && guard++ < 8) {
        useGameStore.getState().completeWorkWithdraw();
      }
      setRepositionMode(false); setSelectedTowerForReposition(null);
    }
  }, [isWaveActive, towers.length]);

  // [회수 배치] 회수를 고르면 곧바로 배치 모드로 넘겨 원하는 칸을 찍게 한다.
  useEffect(() => {
    if (!pendingWorkWithdrawId) return;
    const tw = useGameStore.getState().towers.find(t => t.id === pendingWorkWithdrawId);
    if (!tw) return;
    setRepositionMode(true);
    setSelectedTowerForReposition(tw);
    showToast(t('work.placeHint', { name: tw.displayName }), 'info');
  }, [pendingWorkWithdrawId]);

  const handleTouchStart = (e: any) => {
    if (!isTouchDevice()) return;
    const pos = e.target.getStage().getPointerPosition();
    if (pos) setTouchStartPos({ x: pos.x, y: pos.y });
  };

  const handleTouchMove = (e: any) => {
    if (!isTouchDevice() || !touchStartPos) return;
    const pos = e.target.getStage().getPointerPosition();
    if (pos) {
      setRawMousePos({ x: pos.x, y: pos.y });
      if (pokemonToPlace || selectedTowerForReposition) {
        setMousePos({ x: Math.floor(pos.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2, y: Math.floor(pos.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2 });
      }
    }
  };

  const handleTouchEnd = (e: any) => {
    if (!isTouchDevice() || !touchStartPos) return;
    const pos = e.target.getStage().getPointerPosition();
    if (pos && Math.abs(pos.x - touchStartPos.x) < 10 && Math.abs(pos.y - touchStartPos.y) < 10) handleClick(e);
    setTouchStartPos(null);
  };

  const handleMouseLeave = () => {
    setHoveredTower(null);
    setHoveredTile(null);
  };

  const handleMouseMove = (e: any) => {
    const pos = e.target.getStage().getPointerPosition();
    if (pos) setRawMousePos({ x: pos.x, y: pos.y });
    if (pokemonToPlace && pos) {
      setMousePos({ x: Math.floor(pos.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2, y: Math.floor(pos.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2 });
    } else if (selectedTowerForReposition && pos) {
      setMousePos({ x: Math.floor(pos.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2, y: Math.floor(pos.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2 });
    } else {
      setMousePos(pos || { x: 0, y: 0 });
      if (pos) {
        const tower = towers.find(t => Math.abs(t.position.x - pos.x) < 32 && Math.abs(t.position.y - pos.y) < 32) || null;
        setHoveredTower(tower);
        // 타워가 없을 때만 특수 타일(테라/숍) 힌트 표시
        if (!tower) {
          const tx = Math.floor(pos.x / TILE_SIZE), ty = Math.floor(pos.y / TILE_SIZE);
          const tera = activeTera.find(t => t.x === tx && t.y === ty);
          const shop = facility.shopTiles.some(s => s.x === tx && s.y === ty);
          const contest = facility.contestTiles.some(s => s.x === tx && s.y === ty);
          setHoveredTile(tera ? { kind: 'tera', type: tera.type } : shop ? { kind: 'shop' } : contest ? { kind: 'contest' } : null);
        } else {
          setHoveredTile(null);
        }
      }
    }
  };

  const theme = React.useMemo(() => getTileTheme(map?.backgroundType), [map?.backgroundType]);

  const pathTileSet = React.useMemo(() => {
    const set = new Set<string>();
    if (!map) return set;
    for (let ty = 0; ty < MAP_HEIGHT; ty++) {
      for (let tx = 0; tx < MAP_WIDTH; tx++) {
        const cx = tx * TILE_SIZE + TILE_SIZE / 2;
        const cy = ty * TILE_SIZE + TILE_SIZE / 2;
        for (const path of map.paths) {
          for (let i = 0; i < path.length - 1; i++) {
            const s = path[i], e = path[i + 1];
            if (cx >= Math.min(s.x, e.x) - TILE_SIZE / 2 && cx <= Math.max(s.x, e.x) + TILE_SIZE / 2 &&
                cy >= Math.min(s.y, e.y) - TILE_SIZE / 2 && cy <= Math.max(s.y, e.y) + TILE_SIZE / 2) {
              set.add(`${tx}-${ty}`); break;
            }
          }
        }
      }
    }
    return set;
  }, [map]);

  // 자유 배치(울타리 폐기): 길 타일과 입구/출구 3칸 keepout만 제외하면 어디든 배치 가능.
  // 길에서 먼 '잉여 타일'도 허용해야 프렌들리숍 타일 운용이 가능하므로 길-인접 규칙은 두지 않는다.
  const buildableTileSet = React.useMemo(() => {
    const set = new Set<string>();
    // 입구/출구 타일 (맵 밖 좌표는 화면상 마커처럼 맵 안으로 클램프해서 거리 측정)
    // objectiveKeepout === false 면 출구 3칸 제한 미적용(중앙 방어형 맵)
    const clamp = (p: { x: number; y: number }) => ({
      tx: Math.max(0, Math.min(MAP_WIDTH - 1, Math.floor(p.x / TILE_SIZE))),
      ty: Math.max(0, Math.min(MAP_HEIGHT - 1, Math.floor(p.y / TILE_SIZE))),
    });
    const endpoints = [
      ...(map?.spawns ?? []).map(clamp),
      ...(map?.objectiveKeepout === false ? [] : (map?.objectives ?? []).map(clamp)),
    ];
    const obstacles = obstacleTileSet(map?.id);
    for (let ty = 0; ty < MAP_HEIGHT; ty++) {
      for (let tx = 0; tx < MAP_WIDTH; tx++) {
        const key = `${tx}-${ty}`;
        if (pathTileSet.has(key)) continue; // 길은 항상 제외
        if (obstacles.has(key)) continue; // 배경의 나무·바위·물·벽 칸
        if (endpoints.some(e => Math.max(Math.abs(tx - e.tx), Math.abs(ty - e.ty)) < 3)) continue; // 입출구 3칸 이내 금지
        set.add(key);
      }
    }
    return set;
  }, [map, pathTileSet]);

  // 인접 직선 3개 금지: 새 타일을 놓으면 좌우 또는 상하로 3연속이 되는지 검사.
  // occ = 점유 타일 집합. true면 일직선 3+ 형성 → 배치 불가.
  const wouldFormLine = (ntx: number, nty: number, occ: Set<string>) => {
    const run = (dx: number, dy: number) => { let n = 0, cx = ntx + dx, cy = nty + dy; while (occ.has(`${cx}-${cy}`)) { n++; cx += dx; cy += dy; } return n; };
    return (1 + run(-1, 0) + run(1, 0) >= 3) || (1 + run(0, -1) + run(0, 1) >= 3);
  };

  const occupiedTileSet = React.useMemo(() =>
    new Set(towers.map(t => `${Math.floor(t.position.x / TILE_SIZE)}-${Math.floor(t.position.y / TILE_SIZE)}`)),
    [towers]);

  const validPlacementSet = React.useMemo(() => {
    const set = new Set<string>();
    for (const key of buildableTileSet) {
      const [tx, ty] = key.split('-').map(Number);
      if (occupiedTileSet.has(key)) continue;
      if (wouldFormLine(tx, ty, occupiedTileSet)) continue; // 일직선 3연속 방지
      set.add(key);
    }
    return set;
  }, [buildableTileSet, occupiedTileSet]);

  /** 놓을 수 없는 까닭(alerts 의 번역 키). 놓을 수 있으면 null. */
  const placementIssue = (x: number, y: number, excludeId?: string): string | null => {
    if (x < 0 || x >= MAP_WIDTH * TILE_SIZE || y < 0 || y >= MAP_HEIGHT * TILE_SIZE) return 'cannotPlaceHere';
    const ntx = Math.floor(x / TILE_SIZE), nty = Math.floor(y / TILE_SIZE);
    if (!buildableTileSet.has(`${ntx}-${nty}`)) {
      if (pathTileSet.has(`${ntx}-${nty}`)) return 'placeOnPath';
      return obstacleTileSet(map?.id).has(`${ntx}-${nty}`) ? 'placeOnObstacle' : 'placeNearGate';
    }
    const occ = new Set(towers.filter(t => !excludeId || t.id !== excludeId)
      .map(t => `${Math.floor(t.position.x / TILE_SIZE)}-${Math.floor(t.position.y / TILE_SIZE)}`));
    if (occ.has(`${ntx}-${nty}`)) return 'placeTaken';
    return wouldFormLine(ntx, nty, occ) ? 'placeInLine' : null;
  };
  const isValidPlacement = (x: number, y: number, excludeId?: string) => placementIssue(x, y, excludeId) === null;

  const handleClick = (e: any) => {
    // getPointerPosition()이 null인 경우(일부 터치/합성 이벤트) 직전 hover 좌표로 폴백
    const pos = e.target.getStage().getPointerPosition() || rawMousePos;
    if (!pos) return;
    const snappedX = Math.floor(pos.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2;
    const snappedY = Math.floor(pos.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2;

    if (repositionMode && !pokemonToPlace) {
      // 근무 잠금 — 근무 중이라도 최고 등급(15웨이브)이면 자유롭게 옮길 수 있다.
      const isLocked = (tw: GamePokemon) => isWorkLocked(tw, currentMap);
      const updateTower = useGameStore.getState().updateTower;

      if (selectedTowerForReposition) {
        const A = selectedTowerForReposition;
        const isWithdrawing = pendingWorkWithdrawId === A.id;
        // 클릭 칸에 다른 타워(B)가 있으면 A·B 위치 교환
        const B = towers.find(t => t.id !== A.id && Math.floor(t.position.x / TILE_SIZE) === Math.floor(snappedX / TILE_SIZE) && Math.floor(t.position.y / TILE_SIZE) === Math.floor(snappedY / TILE_SIZE));
        if (B) {
          // 회수 배치 중에는 교환 불가 — 근무 타일을 비우는 게 목적이므로 빈 칸만 허용
          if (isWithdrawing) { showToast(t('work.placeOnEmpty')); return; }
          if (isLocked(A) || isLocked(B)) {
            showToast(t('facility.alertCannotMoveSwap'));
            return;
          }
          updateTower(A.id, movePatch(A, currentMap, { x: B.position.x, y: B.position.y }));
          updateTower(B.id, movePatch(B, currentMap, { x: A.position.x, y: A.position.y }));
          setSelectedTowerForReposition(null);
          return;
        }
        const issue = placementIssue(snappedX, snappedY, A.id);
        if (issue) { showToast(t(`alerts.${issue}`)); return; }
        if (!isWithdrawing && isLocked(A)) {
          showToast(t('facility.alertCannotMove'));
          return;
        }
        if (isWithdrawing) {
          // 회수 확정 — 누적 근무 초기화까지 store가 처리
          useGameStore.getState().completeWorkWithdraw({ x: snappedX, y: snappedY });
        } else {
          updateTower(A.id, movePatch(A, currentMap, { x: snappedX, y: snappedY }));
        }
        setSelectedTowerForReposition(null);
      } else {
        const clicked = towers.find(t => Math.abs(t.position.x - pos.x) < 32 && Math.abs(t.position.y - pos.y) < 32);
        if (clicked) {
          // 근무 중인 포켓몬은 집어 올리는 대신 시설 모달을 연다.
          // (최고 등급이라 잠금이 풀렸어도, 실수로 끌어내 누적을 날리는 사고를 막고
          //  모달 안의 '회수하기' 버튼으로만 명시적으로 빼게 한다)
          if (isWorking(clicked, currentMap)) {
            setManageTowerId(clicked.id);
            return;
          }
          setSelectedTowerForReposition(clicked);
        }
      }
      return;
    }

    // 배치/재배치 중이 아닐 때 타워 클릭 → 관리 모달(상점/지닌도구). 점원이면 상점 섹션 노출.
    if (!pokemonToPlace && !repositionMode) {
      const ctx = Math.floor(snappedX / TILE_SIZE), cty = Math.floor(snappedY / TILE_SIZE);
      const clicked = towers.find(tw => Math.floor(tw.position.x / TILE_SIZE) === ctx && Math.floor(tw.position.y / TILE_SIZE) === cty);
      if (clicked) { setManageTowerId(clicked.id); return; }
    }

    if (!pokemonToPlace) return;
    if (towers.length >= 6) { showToast(t('alerts.maxPokemon')); if (pokemonToPlace.originalCost) addMoney(pokemonToPlace.originalCost); setPokemonToPlace(null); return; }
    const issue = placementIssue(snappedX, snappedY);
    if (issue) { showToast(t(`alerts.${issue}`)); return; }
    if (!spendMoney(pokemonToPlace.cost || 0)) { showToast(t('alerts.notEnoughMoneyWithCost', { cost: pokemonToPlace.cost })); setPokemonToPlace(null); return; }

    const poke = pokemonToPlace;
    addTower({
      id: `tower-${Date.now()}`, pokemonId: poke.id, basePokemonId: poke.id, name: poke.name, displayName: poke.displayName,
      level: 1, experience: 0, currentHp: poke.stats.hp, maxHp: poke.stats.hp,
      baseAttack: poke.stats.attack, attack: poke.stats.attack, defense: poke.stats.defense,
      specialAttack: poke.stats.specialAttack, specialDefense: poke.stats.specialDefense, speed: poke.stats.speed,
      types: poke.types, position: { x: snappedX, y: snappedY }, equippedMoves: poke.equippedMoves,
      rejectedMoves: poke.rejectedMoves || [], isFainted: false, sprite: poke.sprite, range: 3,
      sellValue: Math.floor((poke.originalCost || 100) * 0.5), kills: 0, damageDealt: 0,
      gender: poke.gender, ability: poke.ability, targetEnemyId: null,
    });
    achievementService.onPlaced({ pokemonId: poke.id, types: poke.types });
    setPokemonToPlace(null);
  };

  /**
   * [FIX-PLACE-CANCEL] 배치 취소 — 결제된 배치면 환불하고, 집어 든 타워도 내려놓는다.
   * 예전엔 우클릭(Konva onContextMenu)이 유일한 경로라 터치 기기·키보드로는 취소·환불할 수 없었다.
   * 환불은 **한 번만**: 렌더 때 값이 아니라 스토어의 최신값을 읽는다 — 버튼 연타·ESC 연타로 두 번째 호출이 오면
   * pokemonToPlace 가 이미 null 이라 아무 일도 없다(setPokemonToPlace 는 동기).
   */
  const cancelPlacement = () => {
    const placing = useGameStore.getState().pokemonToPlace;
    if (placing?.originalCost) useGameStore.getState().addMoney(placing.originalCost);
    setPokemonToPlace(null);
    setSelectedTowerForReposition(null);
  };

  const handleRightClick = (e: any) => {
    e.evt.preventDefault();
    cancelPlacement();
  };

  // [FIX-PLACE-CANCEL] 알바 회수 배치 중엔 취소 버튼·ESC 를 막는다 — 선택만 풀면 회수 대기열 선두가 남아 꼬인다
  //   (웨이브 시작 때의 폴백 배치가 정리한다). 우클릭은 예전 동작 그대로 둔다.
  const isWithdrawPlacement = pendingWorkWithdrawId !== null && pendingWorkWithdrawId === selectedTowerForReposition?.id;
  const canCancelPlacement = (!!pokemonToPlace || !!selectedTowerForReposition) && !isWithdrawPlacement;
  const cancelPlacementRef = useRef(cancelPlacement);
  cancelPlacementRef.current = cancelPlacement;

  // [FIX-PLACE-CANCEL] ESC 로 취소 — 배치·집어 든 상태일 때만 건다.
  useEffect(() => {
    if (!canCancelPlacement) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      cancelPlacementRef.current();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canCancelPlacement]);

  const staticTiles = React.useMemo(() => {
    const tiles: React.ReactNode[] = [];
    for (let y = 0; y < MAP_HEIGHT; y++)
      for (let x = 0; x < MAP_WIDTH; x++) {
        const isPath = pathTileSet.has(`${x}-${y}`);
        tiles.push(<Rect key={`${x}-${y}`} x={x*TILE_SIZE} y={y*TILE_SIZE} width={TILE_SIZE} height={TILE_SIZE}
          fill={isPath ? theme.pathFill : (x+y)%2===0 ? theme.tileA : theme.tileB}
          stroke={isPath ? theme.pathStroke : theme.stroke} strokeWidth={isPath ? 1 : 0.8} />);
      }
    return tiles;
  }, [pathTileSet, theme]);

  // 길은 배경 그림에 그려져 있다(v2 배경 — 경로 데이터로 만든 가이드를 따라 생성, 가장자리 오차 ~3px).
  // 예전에는 경로와 어긋난 배경 위에 반투명 도로 선을 덧그렸다. 배경이 없을 때만 아래 폴백 타일이 길을 그린다.
  // 생성 파이프라인: assets-src/maps/gen/ (경로를 바꾸면 배경도 다시 만들어야 한다).

  // ─── 특수 칸(테라·프렌들리숍·콘테스트 홀)과 배치 상태 → 그림 겹(BoardView)에 넘긴다 ───────────
  const spots = (tiles: { x: number; y: number }[], working: string, open: string): FacilitySpot[] => tiles.map(tile => {
    const who = towers.find(tw => Math.floor(tw.position.x / TILE_SIZE) === tile.x && Math.floor(tw.position.y / TILE_SIZE) === tile.y);
    const waves = who?.shopWavesHeld ?? 0, tier = shopTier(waves);
    return { x: tile.x, y: tile.y, tier, occupied: !!who, label: !who ? '' : tier === 0 ? t(working, { n: wavesToNextTier(waves) }) : t(open, { n: tier }) };
  });
  const moving = pokemonToPlace ?? selectedTowerForReposition;
  const hoverTile = {
    x: Math.floor(rawMousePos.x / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2,
    y: Math.floor(rawMousePos.y / TILE_SIZE) * TILE_SIZE + TILE_SIZE / 2,
  };
  // 포인터가 아직 판에 들어온 적이 없으면 미리보기를 판 밖에 둔다.
  const ghostTile = rawMousePos.x || rawMousePos.y ? hoverTile : { x: -999, y: -999 };
  const overlayRef = useRef<BoardOverlay>(null as unknown as BoardOverlay);
  overlayRef.current = {
    map, tera: activeTera, typeColor, grid: showGrid,
    shops: spots(facility.shopTiles, 'facility.tileWorking', 'facility.tileOpen'),
    contests: spots(facility.contestTiles, 'facility.tileContestPrep', 'facility.tileContest'),
    selectedId: selectedTowerForReposition?.id ?? null,
    hovered: moving ? null : hoveredTower,
    hoverTile: moving ? null : hoverTile,
    placing: moving ? {
      valid: validPlacementSet, all: buildableTileSet, sprite: moving.sprite, tile: ghostTile, raw: rawMousePos,
      // 재배치는 다른 타워가 선 칸도 고를 수 있다(자리 맞바꾸기)
      ok: isValidPlacement(ghostTile.x, ghostTile.y, selectedTowerForReposition?.id)
        || (!!selectedTowerForReposition && towers.some(tw => tw.id !== selectedTowerForReposition.id && tw.position.x === ghostTile.x && tw.position.y === ghostTile.y)),
      range: selectedTowerForReposition?.range ?? 3,
      price: pokemonToPlace?.originalCost ? `${pokemonToPlace.originalCost}${t('common.money')}` : '',
    } : null,
  };

  return (
    <CanvasContainer ref={containerRef} onMouseLeave={handleMouseLeave}>
      {evolutionToast && (
        <EvolutionToast>
          <span><Emoji glyph="✨" size={14} /> {t(EVO_TOAST[evolutionToast.kind ?? 'evo'], { fromName: evolutionToast.fromName, toName: evolutionToast.toName })}</span>
          <EvolutionToastButton onClick={() => useGameStore.setState({ evolutionToast: null })}><Emoji glyph="❌" size={13} /></EvolutionToastButton>
        </EvolutionToast>
      )}

      {/* [FIX-PLACE-CANCEL] 터치·키보드용 취소 버튼(Stage 밖 DOM — 캔버스 클릭으로 새지 않는다). */}
      {canCancelPlacement && (
        <PlacementBar $belowToast={!!evolutionToast}>
          {/* 집어 들면 도구를 끼울 길이 없어 보였다 — 관리 창으로 바로 간다. */}
          {selectedTowerForReposition && !pokemonToPlace && (
            <PlacementButton type="button" onClick={() => { const id = selectedTowerForReposition.id; cancelPlacement(); setManageTowerId(id); }}>
              <Emoji glyph="🎒" size={13} /> {t('facility.manageItems')}
            </PlacementButton>
          )}
          <PlacementButton type="button" onClick={cancelPlacement}>
            <Emoji glyph="❌" size={13} /> {pokemonToPlace?.originalCost ? t('shop.cancelRefund') : t('common.cancel')}
          </PlacementButton>
        </PlacementBar>
      )}

      {hoveredTower && !pokemonToPlace && !selectedTowerForReposition && (
        <Tooltip style={tooltipPos(mousePos, canvasScale)}>
          <TooltipTitle>{hoveredTower.displayName} (Lv.{hoveredTower.level})</TooltipTitle>
          <TooltipTypes>
            {hoveredTower.types.map(type => <TypeBadge key={type} type={type} variant="inline" />)}
          </TooltipTypes>
          <TooltipStats>
            <TooltipStatRow>HP: {Math.floor(hoveredTower.currentHp)}/{hoveredTower.maxHp}</TooltipStatRow>
            <TooltipStatRow>{t('picker.attack')}: {hoveredTower.attack} | {t('picker.defense')}: {hoveredTower.defense}</TooltipStatRow>
            <TooltipStatRow>{t('picker.spAttack')}: {hoveredTower.specialAttack} | {t('picker.spDefense')}: {hoveredTower.specialDefense}</TooltipStatRow>
            <TooltipStatRow>{t('picker.speed')}: {hoveredTower.speed}</TooltipStatRow>
            {hoveredTower.equippedMoves[0] && <TooltipMove><Emoji glyph="⚔️" size={12} /> {hoveredTower.equippedMoves[0].displayName} ({hoveredTower.equippedMoves[0].power})</TooltipMove>}
            {hoveredTower.ability?.effect && <TooltipStatRow>{t('picker.ability')}: {hoveredTower.ability.displayName} ({abilityEffectText(hoveredTower.ability, t)})</TooltipStatRow>}
            {hoveredTower.teraType && (
              <TooltipMove style={{ color: typeColor(hoveredTower.teraType) }}>
                <Emoji glyph="💎" size={12} /> {t('facility.teraInline', { type: typeLabel(hoveredTower.teraType) })}
                {hoveredTower.equippedMoves.some(m => m.type === hoveredTower.teraType)
                  ? ` ${t('facility.teraStabOn')}`
                  : ` ${t('facility.teraDefConv')}`}
              </TooltipMove>
            )}
            {hoveredTower.heldItem && getHeldItem(hoveredTower.heldItem) && (
              <TooltipMove style={{ color: C.gold }}>
                <Emoji glyph={getHeldItem(hoveredTower.heldItem)!.icon} size={12} /> {heldName(hoveredTower.heldItem)}
              </TooltipMove>
            )}
          </TooltipStats>
        </Tooltip>
      )}

      {/* 특수 타일 호버 힌트 (테라/숍) — 타워가 없을 때만. 우측 타일은 툴팁을 왼쪽으로 띄워 패널에 안 가리게. */}
      {hoveredTile && !hoveredTower && !pokemonToPlace && !selectedTowerForReposition && (
        <Tooltip style={tooltipPos(mousePos, canvasScale)}>
          {hoveredTile.kind === 'tera' ? (
            <>
              <TooltipTitle style={{ color: typeColor(hoveredTile.type) }}><Emoji glyph="💎" size={13} /> {t('facility.teraTileTitle')}</TooltipTitle>
              <TooltipStats>
                <TooltipStatRow>{t('facility.teraTileL1', { type: typeLabel(hoveredTile.type) })}</TooltipStatRow>
                <TooltipStatRow>{t('facility.teraTileL2')}</TooltipStatRow>
                <TooltipStatRow style={{ color: C.textDim }}>{t('facility.teraTileL3')}</TooltipStatRow>
              </TooltipStats>
            </>
          ) : hoveredTile.kind === 'shop' ? (
            <>
              <TooltipTitle style={{ color: C.gold }}><Emoji glyph="🏪" size={13} /> {t('facility.shopTileTitle')}</TooltipTitle>
              <TooltipStats>
                <TooltipStatRow>{t('facility.shopTileL1')}</TooltipStatRow>
                <TooltipStatRow>{t('facility.shopTileL2')}</TooltipStatRow>
                <TooltipStatRow style={{ color: C.textDim }}>{t('facility.shopTileL3')}</TooltipStatRow>
              </TooltipStats>
            </>
          ) : (
            <>
              <TooltipTitle style={{ color: C.purple }}><Emoji glyph="🎀" size={13} /> {t('facility.contestTileTitle')}</TooltipTitle>
              <TooltipStats>
                <TooltipStatRow>{t('facility.contestTileL1')}</TooltipStatRow>
                <TooltipStatRow>{t('facility.contestTileL2')}</TooltipStatRow>
                <TooltipStatRow style={{ color: C.textDim }}>{t('facility.contestTileL3')}</TooltipStatRow>
              </TooltipStats>
            </>
          )}
        </Tooltip>
      )}

      <StageWrapper ref={stageWrapRef} style={{ top: stageTop, transform: `translate(-50%, 0) scale(${canvasScale})` }}>
        <Stage ref={stageRef} width={MAP_WIDTH * TILE_SIZE} height={MAP_HEIGHT * TILE_SIZE}
          onMouseMove={handleMouseMove} onClick={handleClick} onContextMenu={handleRightClick}
          onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}>
          {/* 무대는 클릭·호버·터치를 받는 투명한 판이다. 배경 그림을 못 받았을 때만 칸을 칠해 길을 보여준다. */}
          {/* 투명 판 하나는 반드시 듣고 있어야 한다 — Konva 는 도형에 닿은 touchstart 에서만 기본 동작을 막는다.
              없으면 폰에서 탭 한 번 뒤에 브라우저의 가짜 클릭이 또 와서 handleClick 이 두 번 돈다. */}
          <Layer><Rect width={960} height={640} fill="transparent" /></Layer>
          <Layer listening={false}>
            {!mapBgImage && (
              <>
                {staticTiles}
                {map && map.paths.map((path, i) => (
                  <Line key={`path-${i}`} points={path.flatMap(p => [p.x, p.y])} stroke={theme.pathLineStroke}
                    strokeWidth={TILE_SIZE - 2} lineJoin="round" lineCap="round" opacity={theme.pathLineOpacity} />
                ))}
              </>
            )}
          </Layer>
        </Stage>
        <BoardView overlay={overlayRef} bg={mapBgImage} scale={canvasScale} stageWrapRef={stageWrapRef} />
        <AchievementToastDisplay />
      </StageWrapper>



      {/* 포켓몬 관리: 프렌들리숍(점원) + 지닌 도구 장착 */}
      {(() => {
        const tower = towers.find(t => t.id === manageTowerId);
        if (!tower) return null;
        const tTx = Math.floor(tower.position.x / TILE_SIZE), tTy = Math.floor(tower.position.y / TILE_SIZE);
        const isClerk = facility.shopTiles.some(s => s.x === tTx && s.y === tTy);
        const isScout = facility.contestTiles.some(s => s.x === tTx && s.y === tTy);
        const waves = tower.shopWavesHeld ?? 0;
        const tier = (isClerk || isScout) ? shopTier(waves) : 0;
        const buyable = isClerk && tier > 0 ? buyableHeldItems(tier) : [];
        const canEquip = !isWaveActive;
        const close = () => setManageTowerId(null);
        const buy = (id: string, cost: number) => {
          if (money < cost) { showToast(t('alerts.notEnoughMoneyWithCost', { cost })); return; }
          if (!spendMoney(cost)) return;
          useGameStore.getState().addHeldItem(id);
        };
        // 보관함을 id별로 그룹화
        const invCounts = heldItemInventory.reduce<Record<string, number>>((m, id) => { m[id] = (m[id] ?? 0) + 1; return m; }, {});
        const equipped = getHeldItem(tower.heldItem);
        return (
          <ShopOverlay onClick={close}>
            <ShopModal onClick={e => e.stopPropagation()}>
              <ShopHeader>
                <h3><Emoji glyph={isClerk ? '🏪' : isScout ? '🎀' : '🎒'} size={16} /> {isClerk ? t('facility.shop') : isScout ? t('facility.contest') : t('facility.heldItemsTitle')}</h3>
                <ShopCloseBtn onClick={close}><Emoji glyph="❌" size={14} /></ShopCloseBtn>
              </ShopHeader>
              <ShopSub>
                <b>{tower.displayName}</b>
                {isClerk && <ShopGradeBadge>{tier > 0 ? t('facility.badgeOpen', { n: tier }) : t('facility.badgeWorking')}</ShopGradeBadge>}
                {isScout && <ShopGradeBadge>{tier > 0 ? t('facility.badgeContest', { n: tier }) : t('facility.badgeContestPrep')}</ShopGradeBadge>}
                <span style={{ marginLeft: 8, color: '#f0b840' }}><Emoji glyph="💰" size={13} /> {money}{t('common.money')}</span>
              </ShopSub>

              {/* 근무 회수 — 최고 등급(15웨이브)부터는 웨이브 사이에 언제든 뺄 수 있다 */}
              {(isClerk || isScout) && (
                waves >= WORK_FREE_WITHDRAW_WAVES
                  ? (
                    <WithdrawRow>
                      <span>{t('work.freeWithdrawNote')}</span>
                      <WithdrawBtn
                        disabled={isWaveActive}
                        onClick={() => {
                          if (isWaveActive) { showToast(t('work.withdrawBetweenWaves')); return; }
                          const res = useGameStore.getState().beginWorkWithdraw(tower.id);
                          if (!res.success && res.message) showToast(t(res.message));
                        }}
                      >
                        <Emoji glyph="🎒" size={13} /> {t('work.btnWithdraw')}
                      </WithdrawBtn>
                    </WithdrawRow>
                  )
                  : <ShopLockNote>{t('work.lockedUntilFree', { n: WORK_FREE_WITHDRAW_WAVES - waves })}</ShopLockNote>
              )}

              {/* 콘테스트 홀 상태 */}
              {isScout && (
                tier === 0
                  ? <ShopLockNote><Emoji glyph="🎀" size={13} /> {t('facility.contestPrepNote', { n: wavesToNextTier(waves) })}</ShopLockNote>
                  : <ShopGradeNote>{t('facility.contestActiveNote', { waves, tier })}</ShopGradeNote>
              )}

              {/* 상점 (점원만) */}
              {isClerk && (
                <>
                  {tier === 0 ? (
                    <ShopLockNote><Emoji glyph="🧹" size={13} /> {t('facility.shopLockNote', { n: wavesToNextTier(waves) })}</ShopLockNote>
                  ) : (
                    <ShopGradeNote>
                      {t('facility.shopGradeNote', { waves })}
                    </ShopGradeNote>
                  )}
                  {buyable.map(item => {
                    const poor = money < item.cost;
                    return (
                      <ShopItemRow key={item.id} $locked={poor}>
                        <span className="icon"><Emoji glyph={item.icon} size={20} /></span>
                        <div className="info">
                          <div className="name">{t(`heldItems.${item.id}.name`)} <span style={{ color: '#7e8da0', fontWeight: 'normal' }}>Lv.{item.grade}{item.consumable ? `·${t('facility.once')}` : ''}</span></div>
                          <div className="desc">{t(`heldItems.${item.id}.desc`)}</div>
                        </div>
                        <ShopBuyBtn $disabled={poor} onClick={() => buy(item.id, item.cost)}>{item.cost}{t('common.money')}</ShopBuyBtn>
                      </ShopItemRow>
                    );
                  })}
                </>
              )}

              {/* 지닌 도구 (장착/교체/회수) */}
              <ShopSectionTitle>{t('facility.equippedTitle')}</ShopSectionTitle>
              <ShopItemRow $owned={!!equipped}>
                <span className="icon">{equipped ? <Emoji glyph={equipped.icon} size={20} /> : '—'}</span>
                <div className="info">
                  <div className="name">{equipped ? heldName(equipped.id) : t('facility.noneEquipped')}</div>
                  <div className="desc">{equipped ? heldDesc(equipped.id) : t('facility.equipHint')}</div>
                </div>
                {equipped && (
                  <ShopGhostBtn disabled={!canEquip} style={{ opacity: canEquip ? 1 : 0.4 }}
                    onClick={() => canEquip && useGameStore.getState().unequipHeldItem(tower.id)}>{t('facility.withdraw')}</ShopGhostBtn>
                )}
              </ShopItemRow>

              <ShopSectionTitle>{t('facility.inventoryTitle')} {canEquip ? '' : t('facility.inventoryWaveOnly')}</ShopSectionTitle>
              {Object.keys(invCounts).length === 0 ? (
                <ShopGradeNote>{t('facility.inventoryEmpty')}</ShopGradeNote>
              ) : (
                Object.entries(invCounts).map(([id, n]) => {
                  const it = getHeldItem(id); if (!it) return null;
                  return (
                    <ShopItemRow key={id}>
                      <span className="icon"><Emoji glyph={it.icon} size={20} /></span>
                      <div className="info">
                        <div className="name">{heldName(it.id)} {n > 1 && <span style={{ color: '#7e8da0' }}>×{n}</span>}</div>
                        <div className="desc">{heldDesc(it.id)}</div>
                      </div>
                      <ShopBuyBtn $disabled={!canEquip} onClick={() => canEquip && useGameStore.getState().equipHeldItem(tower.id, id)}>
                        {tower.heldItem ? t('facility.swap') : t('facility.equip')}
                      </ShopBuyBtn>
                    </ShopItemRow>
                  );
                })
              )}
            </ShopModal>
          </ShopOverlay>
        );
      })()}
    </CanvasContainer>
  );
};

// ─── Styled Components ────────────────────────────────────────────────────────

const CanvasContainer = styled.div`
  width: 100%; height: 100%;
  position: relative;
  overflow: hidden;          /* [FIX] 960px Stage가 컨테이너 밖으로 넘치는 것을 방지 */
  touch-action: none;
`;

const EvolutionToast = styled.div`
  ${winThin('purple')}
  ${pixelBold}
  position: absolute; top: 20px; left: 50%; transform: translateX(-50%);
  z-index: 1000;
  animation: slideInDown 0.3s ease-out;
  color: ${C.purple}; font-size: ${FONT.hud};
  display: flex; align-items: center; gap: ${SP.sm};
`;

/** 닫기 — 배경도 테두리도 없이 글리프만. */
const EvolutionToastButton = styled.button`
  background: none; border: none; padding: 0;
  width: 20px; height: 20px; color: ${C.textDim}; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: none;
  @media (hover: hover) { &:hover { color: ${C.text}; } }
  ${focusRing}
`;

/**
 * [FIX-PLACE-CANCEL] 배치 취소 버튼 — 진화 토스트와 같은 자리(캔버스 상단 중앙)에 뜬다.
 * 토스트가 떠 있으면 그 아래로 내려 겹치지 않게. 터치 대상 높이 44px(32+12) 이상.
 */
const PlacementBar = styled.div<{ $belowToast: boolean }>`
  position: absolute; left: 50%; transform: translateX(-50%);
  top: ${p => (p.$belowToast ? `calc(${SP.xl} * 3)` : SP.lg)};
  z-index: 1000;
  display: flex; gap: ${SP.sm};
`;
const PlacementButton = styled.button`
  ${btnThin('plain')}
  ${pixelBold}
  min-height: calc(${SP.xxl} + ${SP.md});
  display: flex; align-items: center; gap: ${SP.xs};
  color: ${C.text}; font-size: ${FONT.hud};
  white-space: nowrap;
  ${focusRing}
`;

/**
 * 툴팁 위치 — 맵 패널(overflow:hidden) 안에 머물게 네 방향으로 뒤집는다.
 * 커서가 오른쪽 60% 밖이면 왼쪽으로, 아래 절반이면 위쪽으로 편다.
 */
const tooltipPos = (m: { x: number; y: number }, scale: number): React.CSSProperties => {
  const w = MAP_WIDTH  * TILE_SIZE;
  const h = MAP_HEIGHT * TILE_SIZE;
  const horiz = m.x > w * 0.6
    ? { right: `${(w - m.x) * scale + 80}px` }
    : { left:  `${m.x * scale + 80}px` };
  const vert = m.y > h * 0.5
    ? { bottom: `${(h - m.y) * scale - 20}px` }
    : { top:    `${m.y * scale - 20}px` };
  return { ...horiz, ...vert };
};

/* 창틀 안에 담는다. 예전에는 반투명 유리 카드 + 둥근 모서리 + 번지는 그림자였고,
   글자도 8~10px이라 도트 폰트가 뭉개졌다. 12px이 하한이므로 그 아래로 내리지 않는다. */
const Tooltip = styled.div`
  ${winThin('plain')}
  ${pixelText}
  position: absolute;
  padding: ${SP.sm};
  color: ${C.text};
  font-size: ${FONT.sm};
  pointer-events: none; z-index: 1001;
  min-width: 180px; max-width: 260px;
  ${lMedia.phone} { min-width: 156px; max-width: 200px; padding: ${SP.xs}; }
`;

const TooltipTitle = styled.div`
  ${pixelBold}
  margin-bottom: ${SP.xs};
  color: ${C.blue};
  font-size: ${FONT.sm};
`;
const TooltipTypes = styled.div`
  color: ${C.textSub}; margin-bottom: ${SP.xs};
  display: flex; gap: ${SP.xs}; align-items: center;
`;
const TooltipStats = styled.div``;
const TooltipStatRow = styled.div``;
const TooltipMove = styled.div`margin-top: ${SP.xs}; color: ${C.gold};`;

// ─── 프렌들리숍(지닌 도구) 모달 ──────────────────────────────────────────────
const ShopOverlay = styled.div`
  position: absolute; inset: 0; background: rgba(0,0,0,0.4);
  display: flex; align-items: center; justify-content: center; z-index: 1200;
`;
/* 프렌들리숍 창 — 공유 modal.styles 를 쓰지 못하는 자리(캔버스 안 오버레이)라
   같은 문법을 창틀 믹스인으로 직접 적용한다. */
const ShopModal = styled.div`
  ${win('gold')}
  ${pixelText}
  width: min(440px, 92%); max-height: 86%; overflow-y: auto;
  color: ${C.text};

  &::-webkit-scrollbar { width: 10px; }
  &::-webkit-scrollbar-track { background: ${C.panelSunk}; border: ${SCALE}px solid ${C.ink}; }
  &::-webkit-scrollbar-thumb { background: ${C.divider}; border: ${SCALE}px solid ${C.ink}; }
`;
const ShopHeader = styled.div`
  display: flex; align-items: center; justify-content: space-between;
  gap: ${SP.sm};
  h3 {
    ${pixelBold}
    margin: 0; font-size: ${FONT.sm}; color: ${C.gold};
  }
`;
const ShopSub = styled.div`font-size: ${FONT.sm}; color: ${C.textSub}; margin-bottom: ${SP.sm};`;
const ShopGradeBadge = styled.span`
  ${pixelBold}
  display: inline-block; margin-left: ${SP.sm}; padding: 0 ${SP.xs};
  background: ${C.panelSunk};
  border: 2px solid ${C.ink};
  color: ${C.gold}; font-size: ${FONT.sm};
`;
const ShopItemRow = styled.div<{ $owned?: boolean; $locked?: boolean }>`
  ${sunken()}
  display: flex; align-items: center; gap: ${SP.sm};
  padding: ${SP.sm}; margin-bottom: ${SP.xs};
  ${p => p.$owned && `box-shadow: inset 0 0 0 ${SCALE}px ${C.green};`}
  opacity: ${p => (p.$locked ? 0.45 : 1)};
  .icon { font-size: ${ICON.xl}px; width: 28px; text-align: center; }
  .info { flex: 1; min-width: 0; }
  .name { font-weight: 700; font-size: ${FONT.sm}; }
  .desc { font-size: ${FONT.sm}; color: ${C.textSub}; }
`;
const ShopBuyBtn = styled.button<{ $disabled?: boolean }>`
  ${btnThin('gold')}
  ${pixelBold}
  padding: ${SP.xs} ${SP.sm}; font-size: ${FONT.sm};
  cursor: ${p => (p.$disabled ? 'not-allowed' : 'pointer')};
  color: ${p => (p.$disabled ? C.textDim : C.gold)};
  white-space: nowrap;
  ${focusRing}
`;
/* 닫기 — 창틀도 배경도 없이 글리프만. 공유 ModalCloseBtn과 같은 룩. */
const ShopCloseBtn = styled.button`
  width: 32px; height: 32px; flex-shrink: 0;
  background: none; border: none; padding: 0;
  color: rgba(255,255,255,0.45); font-size: ${FONT.sm}; cursor: pointer;
  display: flex; align-items: center; justify-content: center;
  transition: none;
  @media (hover: hover) { &:hover { color: #fff; } }
  ${focusRing}
`;
const ShopGradeNote = styled.div`
  font-size: ${FONT.sm}; color: ${C.textDim}; margin: ${SP.xs} 0 ${SP.sm};
`;
const ShopSectionTitle = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.gold}; margin: ${SP.md} 0 ${SP.sm};
  border-top: ${SCALE}px solid ${C.ink}; padding-top: ${SP.sm};
`;
const ShopGhostBtn = styled.button`
  ${btnThin('plain')}
  ${pixelBold}
  color: ${C.textSub};
  padding: ${SP.xs} ${SP.sm}; font-size: ${FONT.sm};
  white-space: nowrap;
  ${focusRing}
`;
const ShopLockNote = styled.div`
  ${winThin('red')}
  font-size: ${FONT.sm}; color: ${C.text};
  text-shadow: 1px 1px 0 ${C.textShadow};
  margin-bottom: ${SP.sm};
`;
// 근무 회수(최고 등급 해금 후) 행
const WithdrawRow = styled.div`
  ${winThin('green')}
  display: flex; align-items: center; justify-content: space-between; gap: ${SP.sm};
  font-size: ${FONT.sm}; color: ${C.green};
  text-shadow: 1px 1px 0 ${C.textShadow};
  margin-bottom: ${SP.sm};
`;
const WithdrawBtn = styled.button<{ disabled?: boolean }>`
  ${btnThin('green')}
  ${pixelBold}
  flex-shrink: 0;
  color: ${C.green};
  padding: ${SP.xs} ${SP.sm}; font-size: ${FONT.sm};
  white-space: nowrap;
  opacity: ${p => p.disabled ? 0.45 : 1};
  display: flex; align-items: center; gap: ${SP.xs};
  ${focusRing}
`;

const StageWrapper = styled.div`
  /* [FIX] position:absolute → 레이아웃 흐름에서 제거, 960px 고정 크기가 부모를 밀지 않음 */
  position: absolute;
  top: 16px; left: 50%;
  transform-origin: center top;
  border: ${SCALE}px solid ${C.ink}; overflow: hidden;
  transition: transform 0.3s ease;
`;

// 최초 달성: 2.5s 슬라이드인→유지→페이드아웃 (작고 빠름)
const achSlideIn = keyframes`0%{opacity:0;transform:translateX(40px);}12%{opacity:1;transform:translateX(0);}72%{opacity:1;transform:translateX(0);}100%{opacity:0;transform:translateX(20px);}`;
// 반복 달성: 1.5s 빠른 페이드
const achSlideInRepeat = keyframes`0%{opacity:0;transform:translateX(16px);}12%{opacity:0.6;transform:translateX(0);}72%{opacity:0.6;}100%{opacity:0;}`;

const AchievementToastPill = styled.div<{ $color: string; $first: boolean }>`
  ${winThin('gold')}
  ${pixelBold}
  position: absolute; top: ${SP.sm}; right: ${SP.sm}; z-index: 1002;
  display: flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm};
  color: ${C.text};
  animation: ${p => p.$first ? achSlideIn : achSlideInRepeat} ${p => p.$first ? '2.5s' : '1.5s'} ease forwards;
  pointer-events: none;
  white-space: nowrap;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const AchPillName = styled.span<{ $first: boolean }>`
  color: ${p => (p.$first ? C.text : C.textSub)};
  overflow: hidden; text-overflow: ellipsis;
`;
const AchPillAP = styled.span<{ $color: string }>`
  color: ${p => p.$color}; font-size: ${FONT.sm}; flex-shrink: 0;
`;