// src/components/game/GameCanvas.tsx

import React, { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import {
  Stage,
  Layer,
  Group,
  Rect,
  Line,
  Circle,
  Text,
  Shape,
  Image as KonvaImage,
} from "react-konva";
import Konva from "konva";
import styled, { keyframes } from "styled-components";
import { useTranslation } from "../../i18n";
import { useGameStore } from "../../store/gameStore";
import { useShallow } from "zustand/react/shallow";
import { GameManager } from "../../game/GameManager";
import { getMapById, activeTeraTiles } from "../../data/maps";
import { obstacleTileSet } from "../../data/mapObstacles";
import { combatFx, loadSprite, spriteSilhouette } from "../../game/combatFx";
import { saveService, SETTINGS_CHANGED_EVENT } from "../../services/SaveService";
import {
  activeFacilityTiles, isWorkLocked, isWorking, movePatch, WORK_FREE_WITHDRAW_WAVES,
} from "../../utils/facility.utils";
import { GamePokemon } from "../../types/game";
import { lMedia, isMobileOrTablet, isTouchDevice } from "../../utils/responsive.utils";
import { buyableHeldItems, shopTier, wavesToNextTier, getHeldItem } from "../../data/heldItems";
import { getAchievementById, resolveAchievementText } from "../../data/achievements";
import { Emoji } from "../shared/Emoji";
import { TypeBadge } from "../shared/TypeBadge";
import { showToast } from "../shared/Toast";
import { captureError } from "../../utils/sentry";
import { C, FONT, SP, SCALE, TYPE_COLOR, ICON } from "../../styles/tokens";
import { win, winThin, btnThin, sunken, pixelText, pixelBold, focusRing } from "../../styles/pixel";

const TILE_SIZE = 64;
const MAP_WIDTH = 15;
const MAP_HEIGHT = 10;

/**
 * 타일 격자 — 설정 「그리드 표시」. 배치 칸을 가늠하게 하는 보조선이라 맵 그림을 가리지 않게 옅게 둔다:
 * 창틀 외곽선 색(C.ink) 1px · 불투명도 0.3. 바깥 테두리는 무대 가장자리와 겹치니 안쪽 선만 긋는다.
 * 노드 하나(Shape)로 그리고 hit 검사에서 빼서(listening=false) 클릭·호버 판정에 끼지 않는다.
 */
const TileGrid = React.memo(() => (
  <Shape
    listening={false}
    perfectDrawEnabled={false}
    stroke={C.ink}
    strokeWidth={1}
    opacity={0.3}
    sceneFunc={(ctx, shape) => {
      const W = MAP_WIDTH * TILE_SIZE, H = MAP_HEIGHT * TILE_SIZE;
      ctx.beginPath();
      for (let x = 1; x < MAP_WIDTH; x++) { ctx.moveTo(x * TILE_SIZE, 0); ctx.lineTo(x * TILE_SIZE, H); }
      for (let y = 1; y < MAP_HEIGHT; y++) { ctx.moveTo(0, y * TILE_SIZE); ctx.lineTo(W, y * TILE_SIZE); }
      ctx.strokeShape(shape);
    }}
  />
));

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

// ─── 포켓몬 이미지 렌더링 헬퍼 ───────────────────────────────────────────────
const PokemonImage: React.FC<{
  src: string;
  x: number;
  y: number;
  isFainted: boolean;
  size?: number;
  /** 전투 연출 — 스케일(찌그러짐)·좌우 반전(-1 = 오른쪽을 봄). 위치 오프셋은 x/y에 더해서 준다. */
  scaleX?: number;
  scaleY?: number;
  /** 피격 섬광(0~1) — 같은 자리에 흰 실루엣을 이 불투명도로 겹친다. */
  flash?: number;
}> = ({ src, x, y, isFainted, size = 64, scaleX = 1, scaleY = 1, flash = 0 }) => {
  // 스프라이트는 combatFx 의 캐시에서 받는다 — 같은 종의 적이 또 나오면 첫 프레임부터 그려지고,
  // 기절 연출(시체)·흰 실루엣이 같은 이미지를 다시 받지 않는다.
  const [image, setImage] = useState<HTMLImageElement | null>(() => {
    const e = loadSprite(src);
    return e && e.ready ? e.img : null;
  });
  const imageRef = useRef<any>(null);
  const imageSize = size;

  useEffect(() => {
    if (!src) return;
    let alive = true;
    const e = loadSprite(src, () => { if (alive) setImage(loadSprite(src)?.img ?? null); });
    if (e && e.ready) setImage(e.img);
    return () => { alive = false; };
  }, [src]);

  useEffect(() => {
    if (imageRef.current) {
      if (isFainted) {
        imageRef.current.cache();
        imageRef.current.filters([Konva.Filters.Grayscale]);
      } else {
        // [REVIVE-FIX] 필터만 비우면 캐시된 회색조 비트맵이 남아 부활 후에도 회색으로 보임.
        //   캐시를 해제해 원본 컬러로 다시 렌더.
        imageRef.current.filters([]);
        imageRef.current.clearCache();
      }
    }
  }, [isFainted, image]);

  if (!image) return null;
  const sil = flash > 0.02 && !isFainted ? spriteSilhouette(loadSprite(src)) : null;

  return (
    <>
      <KonvaImage
        ref={imageRef}
        image={image || undefined}
        x={x}
        y={y + imageSize / 2}
        offsetX={imageSize / 2}
        offsetY={imageSize}
        scaleX={scaleX}
        scaleY={scaleY}
        width={imageSize}
        height={imageSize}
        opacity={isFainted ? 0.4 : 1}
        imageSmoothingEnabled={false}
      />
      {sil && (
        <KonvaImage
          image={sil}
          x={x}
          y={y + imageSize / 2}
          offsetX={imageSize / 2}
          offsetY={imageSize}
          scaleX={scaleX}
          scaleY={scaleY}
          width={imageSize}
          height={imageSize}
          opacity={Math.min(1, flash)}
          listening={false}
          imageSmoothingEnabled={false}
        />
      )}
    </>
  );
};

// ─── 전투 연출 오버레이 (Canvas 2D) ──────────────────────────────────────────
// 엔진 투사체(스토어)를 타입별 모양으로 그리고, combatFx 의 피격 폭발·섬광·베기 등을 얹는다.
// 화면 흔들림은 여기서 계산해 무대(stageWrapRef)와 이 캔버스에 같이 건다(어긋나지 않게).
// (예전: 타입 색만 다른 유리구슬 하나 — 공격·피격의 구분이 없었다.)

interface CombatFxOverlayProps {
  projectiles: Array<{ id: string; current: { x: number; y: number }; type: string; isAOE: boolean; damageClass?: string }>;
  /** 상태이상 표시용(화상 불씨·얼음 결정·잠듦 z …). */
  enemies: Array<{ id: string; position: { x: number; y: number }; isBoss: boolean; statusEffect?: { type: string } }>;
  stageWrapRef: React.RefObject<HTMLDivElement>;
}

const CombatFxOverlay: React.FC<CombatFxOverlayProps> = ({ projectiles, enemies, stageWrapRef }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const projectilesRef = useRef(projectiles);
  projectilesRef.current = projectiles;
  const enemiesRef = useRef(enemies);
  enemiesRef.current = enemies;

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const W = MAP_WIDTH * TILE_SIZE, H = MAP_HEIGHT * TILE_SIZE;
    let raf = 0, last = performance.now(), shaking = false, dirty = false;
    const frame = (now: number) => {
      const dt = now - last; last = now;
      const projs = projectilesRef.current, ens = enemiesRef.current;
      let anyStatus = false;
      for (let i = 0; i < ens.length; i++) if (ens[i].statusEffect) { anyStatus = true; break; }
      // 그릴 게 없으면 지우지도 그리지도 않는다(웨이브 사이 대기 중 매 프레임 960×640 을 지우던 것).
      if (projs.length > 0 || anyStatus || combatFx.active(now)) {
        ctx.clearRect(0, 0, W, H);
        for (const p of projs) {
          combatFx.drawProjectile(ctx, p.id, p.current.x, p.current.y, p.type, p.damageClass === 'physical' ? 'physical' : 'special', !!p.isAOE, now);
        }
        combatFx.draw(ctx, now, dt);
        if (anyStatus) {
          for (const e of ens) {
            if (e.statusEffect) combatFx.status(ctx, e.id, e.position.x, e.position.y, e.statusEffect.type, now, e.isBoss ? 96 : 64);
          }
        }
        dirty = true;
      } else if (dirty) {
        ctx.clearRect(0, 0, W, H);
        dirty = false;
      }
      const sh = combatFx.shakeOffset(now);
      if (sh.x || sh.y || shaking) {
        // 캔버스는 StageWrapper 안에 있으니 판 전체를 흔들면 같이 흔들린다.
        if (stageWrapRef.current) stageWrapRef.current.style.translate = sh.x || sh.y ? `${sh.x}px ${sh.y}px` : '';
        shaking = !!(sh.x || sh.y);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [stageWrapRef]);

  return (
    <canvas
      ref={canvasRef}
      width={MAP_WIDTH * TILE_SIZE}
      height={MAP_HEIGHT * TILE_SIZE}
      // 판(StageWrapper) 안, Konva 무대 바로 위에 겹친다 — 판과 같은 변환·흔들림을 받고, 판의 overflow:hidden 에
      // 잘려 판 밖(아래 HUD 위)으로 파편·연기가 새어 나오지 않는다. 예전엔 판 바깥 형제로 따로 띄워서
      // 판 테두리(3px)만큼 어긋났고, 크기가 바뀔 때 판만 0.3초 전환을 타 잠깐 따로 놀았다.
      style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none', zIndex: 2 }}
    />
  );
};

// ─── 보스 글로우 pulse 오버레이 (Canvas 2D) ──────────────────────────────────
// [수정②] 적당한 강도의 붉은 pulse 글로우 — 너무 과하지 않게 조정

interface BossGlowOverlayProps {
  enemies: Array<{ id: string; position: { x: number; y: number }; isBoss: boolean }>;
}

const BossGlowOverlay: React.FC<BossGlowOverlayProps> = ({ enemies }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animFrameRef = useRef<number | null>(null);
  const enemiesRef = useRef(enemies);
  enemiesRef.current = enemies;
  const startTimeRef = useRef(performance.now());

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const W = MAP_WIDTH * TILE_SIZE;
    const H = MAP_HEIGHT * TILE_SIZE;

    let dirty = false;
    const draw = (now: number) => {
      // 보스가 없으면 지우지도 그리지도 않는다(대부분의 웨이브가 그렇다).
      let anyBoss = false;
      for (const enemy of enemiesRef.current) if (enemy.isBoss) { anyBoss = true; break; }
      if (!anyBoss) {
        if (dirty) { ctx.clearRect(0, 0, W, H); dirty = false; }
        animFrameRef.current = requestAnimationFrame(draw);
        return;
      }
      dirty = true;
      ctx.clearRect(0, 0, W, H);

      const elapsed = (now - startTimeRef.current) / 1000;

      for (const enemy of enemiesRef.current) {
        if (!enemy.isBoss) continue;

        const cx = enemy.position.x;
        const cy = enemy.position.y;

        // pulse: 1.6초 주기 사인파, 0~1
        const pulse = (Math.sin(elapsed * (Math.PI * 2 / 1.6)) + 1) / 2;

        // [수정①] 글로우 반경을 줄임: 38~50px (기존 44~62px)
        const glowR = 38 + pulse * 12;
        // [수정①] 투명도도 낮춤: 0.10~0.24 (기존 0.18~0.42)
        const outerAlpha = 0.05 + pulse * 0.07;
        const innerAlpha = 0.10 + pulse * 0.08;

        // 외부 넓은 글로우
        const outerGrad = ctx.createRadialGradient(cx, cy, glowR * 0.25, cx, cy, glowR);
        outerGrad.addColorStop(0, `rgba(255, 50, 20, ${innerAlpha})`);
        outerGrad.addColorStop(0.6, `rgba(210, 20, 0, ${outerAlpha})`);
        outerGrad.addColorStop(1, 'rgba(180, 0, 0, 0)');

        ctx.beginPath();
        ctx.arc(cx, cy, glowR, 0, Math.PI * 2);
        ctx.fillStyle = outerGrad;
        ctx.fill();

        // 내부 코어 글로우 (작고 은은하게)
        const coreR = 16 + pulse * 5;
        const coreGrad = ctx.createRadialGradient(cx, cy, 0, cx, cy, coreR);
        coreGrad.addColorStop(0, `rgba(255, 100, 60, ${0.12 + pulse * 0.10})`);
        coreGrad.addColorStop(1, 'rgba(255, 40, 10, 0)');

        ctx.beginPath();
        ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
        ctx.fillStyle = coreGrad;
        ctx.fill();
      }

      animFrameRef.current = requestAnimationFrame(draw);
    };

    animFrameRef.current = requestAnimationFrame(draw);
    return () => {
      if (animFrameRef.current !== null) cancelAnimationFrame(animFrameRef.current);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      width={MAP_WIDTH * TILE_SIZE}
      height={MAP_HEIGHT * TILE_SIZE}
      // 판(StageWrapper) 안에 겹친다 — 연출 캔버스와 같은 이유(판 테두리 3px 어긋남, 화면 흔들림에서 혼자 안 움직임).
      style={{ position: 'absolute', top: 0, left: 0, pointerEvents: 'none', zIndex: 1 }}
    />
  );
};

// HP 바 컴포넌트
const HPBar: React.FC<{
  x: number;
  y: number;
  current: number;
  max: number;
  width?: number;
  level?: number;
}> = ({ x, y, current, max, width = 50, level }) => {
  const ratio = Math.max(0, Math.min(1, current / max));
  const color = ratio > 0.5 ? "#2ecc71" : ratio > 0.25 ? "#f39c12" : "#e74c3c";

  return (
    <>
      {level !== undefined && (
        <Text
          x={x - width / 2 - 28}
          y={y - 38}
          text={`Lv.${level}`}
          fontSize={11}
          fill="#ffffff"
          fontStyle="bold"
          stroke="#000"
          strokeWidth={0.5}
          shadowColor="#000"
          shadowBlur={3}
          shadowOpacity={0.8}
        />
      )}
      <Rect
        x={x - width / 2}
        y={y - 35}
        width={width}
        height={6}
        fill="#2c3e50"
        stroke="#1a242f"
        strokeWidth={1}
      />
      <Rect
        x={x - width / 2}
        y={y - 35}
        width={width * ratio}
        height={6}
        fill={color}
      />
    </>
  );
};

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
  // [FIX-CANVAS-RERENDER] 새 객체를 만드는 셀렉터를 비교 없이 쓰면 스토어의 **어떤** 값이 바뀌어도(매 프레임 gameTime)
  //   다시 그렸다 — 웨이브 사이 대기 중에도 Konva 트리 전체가 60fps 로 재조정됐다. 필드별 얕은 비교로 감싼다.
  //   (전투 중엔 enemies·projectiles 가 실제로 매 프레임 바뀌므로 렌더 횟수가 그대로다 — 효과는 대기 중.)
  const {
    pokemonToPlace, setPokemonToPlace, addTower, spendMoney, addMoney,
    isWaveActive, towers, enemies, projectiles, currentMap, evolutionToast,
  } = useGameStore(useShallow((state) => ({
    pokemonToPlace: state.pokemonToPlace,
    setPokemonToPlace: state.setPokemonToPlace,
    addTower: state.addTower,
    spendMoney: state.spendMoney,
    addMoney: state.addMoney,
    isWaveActive: state.isWaveActive,
    towers: state.towers,
    enemies: state.enemies,
    projectiles: state.projectiles,
    currentMap: state.currentMap,
    evolutionToast: state.evolutionToast,
  })));

  const [mousePos, setMousePos] = useState({ x: 0, y: 0 });
  const [rawMousePos, setRawMousePos] = useState({ x: 0, y: 0 });
  const [placementImage, setPlacementImage] = useState<HTMLImageElement | null>(null);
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

  // ── 전투 연출 재렌더 ── 전투 중엔 적·투사체가 매 프레임 바뀌어 어차피 다시 그린다. 마지막 적이 쓰러진
  //   직후처럼 스토어가 멈췄는데 돌진·넉백이 진행 중이면 스프라이트가 중간 자세로 굳으므로, 그때만 프레임을 민다.
  const fxNow = performance.now();
  const lastRenderRef = useRef(fxNow);
  lastRenderRef.current = fxNow;
  const [, bumpFx] = useState(0);
  useEffect(() => {
    let raf = 0;
    let wasActive = false;
    const loop = (now: number) => {
      // flushSync: 커밋을 이 콜백 안에서 끝내야 Konva 의 다음 프레임 그리기 예약이 걸린다(아래 게임 루프 주석 참고).
      // wasActive: 연출이 끝난 바로 다음 프레임에 한 번 더 그린다 — 안 그러면 마지막으로 그린 프레임의
      //   남은 섬광·밀림이 다음 스토어 변경까지(웨이브 사이 내내) 화면에 굳는다.
      const active = combatFx.active(now);
      if (active) wasActive = true;
      if ((active || wasActive) && now - lastRenderRef.current > 12) {
        flushSync(() => bumpFx(n => (n + 1) & 0xffff));
        if (!active) wasActive = false;
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);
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
    if (pokemonToPlace?.sprite) {
      const img = new window.Image();
      img.src = pokemonToPlace.sprite;
      img.crossOrigin = "Anonymous";
      img.onload = () => setPlacementImage(img);
    } else {
      setPlacementImage(null);
    }
  }, [pokemonToPlace]);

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
    const img = new window.Image();
    img.src = tw.sprite; img.crossOrigin = "Anonymous";
    img.onload = () => setPlacementImage(img);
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

  const isValidPlacement = (x: number, y: number, excludeId?: string) => {
    if (x < 0 || x >= MAP_WIDTH * TILE_SIZE || y < 0 || y >= MAP_HEIGHT * TILE_SIZE) return false;
    const ntx = Math.floor(x / TILE_SIZE), nty = Math.floor(y / TILE_SIZE);
    if (!buildableTileSet.has(`${ntx}-${nty}`)) return false;
    const occ = new Set(towers.filter(t => !excludeId || t.id !== excludeId)
      .map(t => `${Math.floor(t.position.x / TILE_SIZE)}-${Math.floor(t.position.y / TILE_SIZE)}`));
    if (occ.has(`${ntx}-${nty}`)) return false;
    if (wouldFormLine(ntx, nty, occ)) return false;
    return true;
  };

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
        if (!isValidPlacement(snappedX, snappedY, A.id)) { showToast(t('alerts.cannotPlaceHere')); return; }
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
          const img = new window.Image(); img.src = clicked.sprite; img.crossOrigin = "Anonymous"; img.onload = () => setPlacementImage(img);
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
    if (!isValidPlacement(snappedX, snappedY)) { showToast(t('alerts.cannotPlaceHere')); return; }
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

  const placementOverlay = React.useMemo(() => {
    if (!pokemonToPlace && !selectedTowerForReposition) return null;
    const overlays: React.ReactNode[] = [];
    for (const key of buildableTileSet) {
      const [x, y] = key.split('-').map(Number);
      overlays.push(<Rect key={`overlay-${key}`} x={x*TILE_SIZE} y={y*TILE_SIZE} width={TILE_SIZE} height={TILE_SIZE}
        fill={validPlacementSet.has(key) ? 'rgba(46,204,113,0.25)' : 'rgba(231,76,60,0.25)'} />);
    }
    return overlays;
  }, [pokemonToPlace, selectedTowerForReposition, buildableTileSet, validPlacementSet]);

  // ─── 테라스탈 타일 (크리스털) ──────────────────────────────────────────────
  const teraTileNodes = React.useMemo(() => {
    const tiles = activeTera;
    if (tiles.length === 0) return null;
    // 은은하게: 얇은 점선 테두리 + 작은 모서리 결정만.
    return tiles.map((tile, i) => {
      const c = typeColor(tile.type);
      const x0 = tile.x * TILE_SIZE, y0 = tile.y * TILE_SIZE;
      const gx = x0 + 11, gy = y0 + 11; // 좌상단 모서리 결정
      return (
        <Group key={`tera-${i}`}>
          <Rect x={x0} y={y0} width={TILE_SIZE} height={TILE_SIZE} fill={c} opacity={0.1} cornerRadius={8} />
          <Rect x={x0 + 1.5} y={y0 + 1.5} width={TILE_SIZE - 3} height={TILE_SIZE - 3}
            stroke={c} strokeWidth={1.5} cornerRadius={8} opacity={0.6} dash={[4, 4]} />
          <Line points={[gx, gy - 6, gx + 5, gy, gx, gy + 6, gx - 5, gy]} closed
            fill={c} stroke="#ffffff" strokeWidth={0.8} opacity={0.9} shadowColor={c} shadowBlur={5} />
        </Group>
      );
    });
  }, [activeTera]);

  // ─── 프렌들리숍 타일 ───────────────────────────────────────────────────────
  const shopTileNodes = React.useMemo(() => {
    const tiles = facility.shopTiles;
    if (tiles.length === 0) return null;
    const SHOP = '#e0a030';
    // 은은하게: 얇은 점선 테두리 + 작은 모서리 🏪. 점유 시에만 상태 라벨.
    return tiles.map((tile, i) => {
      const x0 = tile.x * TILE_SIZE, y0 = tile.y * TILE_SIZE;
      const clerk = towers.find(t => Math.floor(t.position.x / TILE_SIZE) === tile.x && Math.floor(t.position.y / TILE_SIZE) === tile.y);
      const waves = clerk?.shopWavesHeld ?? 0;
      const tier = shopTier(waves);
      const label = !clerk ? '' : tier === 0 ? t('facility.tileWorking', { n: wavesToNextTier(waves) }) : t('facility.tileOpen', { n: tier });
      return (
        <Group key={`shop-${i}`}>
          <Rect x={x0} y={y0} width={TILE_SIZE} height={TILE_SIZE} fill={SHOP} opacity={0.1} cornerRadius={8} />
          <Rect x={x0 + 1.5} y={y0 + 1.5} width={TILE_SIZE - 3} height={TILE_SIZE - 3}
            stroke={SHOP} strokeWidth={1.5} cornerRadius={8} opacity={0.6} dash={[4, 4]} />
          <Text text="🏪" fontSize={14} x={x0 + TILE_SIZE - 19} y={y0 + 3} shadowColor="#000" shadowBlur={3} />
          {label && (
            <Text text={label} fontSize={10} x={x0 - 8} y={y0 + TILE_SIZE - 13} width={TILE_SIZE + 16} align="center"
              fill={tier === 0 ? '#ffb0b0' : '#ffe9b0'} fontStyle="bold" shadowColor="#000" shadowBlur={3} />
          )}
        </Group>
      );
    });
  }, [map, towers]);

  // ─── 콘테스트 홀 타일 ──────────────────────────────────────────────────────
  const contestTileNodes = React.useMemo(() => {
    const tiles = facility.contestTiles;
    if (tiles.length === 0) return null;
    const CON = '#e070b0';
    return tiles.map((tile, i) => {
      const x0 = tile.x * TILE_SIZE, y0 = tile.y * TILE_SIZE;
      const scout = towers.find(t => Math.floor(t.position.x / TILE_SIZE) === tile.x && Math.floor(t.position.y / TILE_SIZE) === tile.y);
      const waves = scout?.shopWavesHeld ?? 0;
      const tier = shopTier(waves);
      const label = !scout ? '' : tier === 0 ? t('facility.tileContestPrep', { n: wavesToNextTier(waves) }) : t('facility.tileContest', { n: tier });
      return (
        <Group key={`contest-${i}`}>
          <Rect x={x0} y={y0} width={TILE_SIZE} height={TILE_SIZE} fill={CON} opacity={0.1} cornerRadius={8} />
          <Rect x={x0 + 1.5} y={y0 + 1.5} width={TILE_SIZE - 3} height={TILE_SIZE - 3}
            stroke={CON} strokeWidth={1.5} cornerRadius={8} opacity={0.6} dash={[4, 4]} />
          <Text text="🎀" fontSize={14} x={x0 + TILE_SIZE - 19} y={y0 + 3} shadowColor="#000" shadowBlur={3} />
          {label && (
            <Text text={label} fontSize={10} x={x0 - 8} y={y0 + TILE_SIZE - 13} width={TILE_SIZE + 16} align="center"
              fill={tier === 0 ? '#ffc0e0' : '#ffd6ec'} fontStyle="bold" shadowColor="#000" shadowBlur={3} />
          )}
        </Group>
      );
    });
  }, [map, towers]);

  return (
    <CanvasContainer ref={containerRef} onMouseLeave={handleMouseLeave}>
      {evolutionToast && (
        <EvolutionToast>
          <span><Emoji glyph="✨" size={14} /> {t('game.evoToast', { fromName: evolutionToast.fromName, toName: evolutionToast.toName })}</span>
          <EvolutionToastButton onClick={() => useGameStore.setState({ evolutionToast: null })}><Emoji glyph="❌" size={13} /></EvolutionToastButton>
        </EvolutionToast>
      )}

      {/* [FIX-PLACE-CANCEL] 터치·키보드용 취소 버튼(Stage 밖 DOM — 캔버스 클릭으로 새지 않는다). */}
      {canCancelPlacement && (
        <PlacementCancelButton type="button" $belowToast={!!evolutionToast} onClick={cancelPlacement}>
          <Emoji glyph="❌" size={13} /> {pokemonToPlace?.originalCost ? t('shop.cancelRefund') : t('common.cancel')}
        </PlacementCancelButton>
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
          <Layer>
            {mapBgImage ? (
              <>
                <KonvaImage image={mapBgImage} x={0} y={0} width={MAP_WIDTH*TILE_SIZE} height={MAP_HEIGHT*TILE_SIZE} imageSmoothingEnabled={true} />
              </>
            ) : (
              <>
                {staticTiles}
                {map && map.paths.map((path, i) => (
                  <Line key={`path-${i}`} points={path.flatMap(p => [p.x, p.y])} stroke={theme.pathLineStroke}
                    strokeWidth={TILE_SIZE - 2} lineJoin="round" lineCap="round" opacity={theme.pathLineOpacity} />
                ))}
              </>
            )}

            {/* 타일 격자(설정 「그리드 표시」) — 64px 칸 경계만 가늘고 옅게. 안쪽 선 14+9개를 한 경로로 한 번에 긋는다. */}
            {showGrid && <TileGrid />}

            {/* 테라스탈 타일 */}
            {teraTileNodes}

            {/* 프렌들리숍 타일 */}
            {shopTileNodes}

            {/* 콘테스트 홀 타일 */}
            {contestTileNodes}

            {placementOverlay}

            {/* 입구 마커 */}
            {map && map.spawns.map((spawn, idx) => {
              const cx = Math.max(TILE_SIZE/2, Math.min(MAP_WIDTH*TILE_SIZE-TILE_SIZE/2, spawn.x));
              const cy = Math.max(TILE_SIZE/2, Math.min(MAP_HEIGHT*TILE_SIZE-TILE_SIZE/2, spawn.y));
              const fp = map.paths.find(p => Math.abs(p[0].x-spawn.x) < TILE_SIZE*2 && Math.abs(p[0].y-spawn.y) < TILE_SIZE*2);
              const dir = fp && fp.length > 1 ? { dx: fp[1].x-fp[0].x, dy: fp[1].y-fp[0].y } : { dx: 1, dy: 0 };
              return (
                <React.Fragment key={`spawn-${idx}`}>
                  <Circle x={cx} y={cy} radius={16} fillRadialGradientStartPoint={{x:0,y:0}} fillRadialGradientStartRadius={0}
                    fillRadialGradientEndPoint={{x:0,y:0}} fillRadialGradientEndRadius={16}
                    fillRadialGradientColorStops={[0,'#ff6b6b',1,'#c0392b']} stroke="#fff" strokeWidth={2} shadowColor="#e74c3c" shadowBlur={10} />
                  <Line x={cx} y={cy} points={[-2,-6,4,0,-2,6]} stroke="#fff" strokeWidth={3} lineCap="round" lineJoin="round"
                    rotation={(Math.atan2(dir.dy, dir.dx) * 180) / Math.PI} />
                </React.Fragment>
              );
            })}

            {/* 출구 마커 */}
            {map && map.objectives.map((obj, idx) => {
              const cx = Math.max(TILE_SIZE/2, Math.min(MAP_WIDTH*TILE_SIZE-TILE_SIZE/2, obj.x));
              const cy = Math.max(TILE_SIZE/2, Math.min(MAP_HEIGHT*TILE_SIZE-TILE_SIZE/2, obj.y));
              return (
                <React.Fragment key={`obj-${idx}`}>
                  <Circle x={cx} y={cy} radius={16} fillRadialGradientStartPoint={{x:0,y:0}} fillRadialGradientStartRadius={0}
                    fillRadialGradientEndPoint={{x:0,y:0}} fillRadialGradientEndRadius={16}
                    fillRadialGradientColorStops={[0,'#4facfe',1,'#1b8de8']} stroke="#fff" strokeWidth={2} shadowColor="#00f2fe" shadowBlur={10} />
                  <Rect x={cx} y={cy} width={10} height={10} offsetX={5} offsetY={5} fill="#fff" rotation={45} cornerRadius={2} />
                </React.Fragment>
              );
            })}

            {/* 타워 */}
            {towers.map((tower) => (
              <React.Fragment key={tower.id}>
                {/* 받침판: 배치된 칸 전체를 회색 반투명 판으로 덮음 (라운드·여백 없이 풀타일) */}
                <Rect x={tower.position.x - TILE_SIZE / 2} y={tower.position.y - TILE_SIZE / 2} width={TILE_SIZE} height={TILE_SIZE}
                  fill="rgba(120,124,130,0.42)" />
                {selectedTowerForReposition?.id === tower.id && (
                  <Circle x={tower.position.x} y={tower.position.y} radius={40} stroke="#4cafff" strokeWidth={3} dash={[10,5]} opacity={0.8} />
                )}
                {(() => {
                  // 전투 연출: 공격 돌진/반동·피격 넉백. 공격한 쪽을 바라본다(원본 스프라이트는 왼쪽을 봄).
                  const mo = combatFx.motion(tower.id, fxNow);
                  const face = combatFx.facing(tower.id) === 1 ? -1 : 1;
                  // 기절 표시는 쓰러뜨린 공격이 닿을 때까지 미룬다(판정은 이미 났지만, 맞기도 전에 회색이 되지 않게).
                  const shownFainted = tower.isFainted && !combatFx.faintHeld(tower.id, fxNow);
                  return <PokemonImage src={tower.sprite} x={tower.position.x + mo.dx} y={tower.position.y + mo.dy}
                    scaleX={mo.sx * face} scaleY={mo.sy} isFainted={shownFainted} flash={mo.white ? 1 : mo.flash * 0.7} />;
                })()}
                <HPBar x={tower.position.x} y={tower.position.y} current={tower.currentHp} max={tower.maxHp} level={tower.level} />
                {/* 지닌 도구 뱃지(좌하단 이모지) */}
                {tower.heldItem && (
                  <Text text={getHeldItem(tower.heldItem)?.icon ?? '🎒'} fontSize={16}
                    x={tower.position.x - TILE_SIZE / 2 + 1} y={tower.position.y + TILE_SIZE / 2 - 17}
                    shadowColor="#000" shadowBlur={3} />
                )}
                {/* 테라스탈 변환 뱃지(왕관형 결정) — 변환 타입을 한눈에 표시 */}
                {tower.teraType && (() => {
                  const c = typeColor(tower.teraType);
                  const bx = tower.position.x + TILE_SIZE / 2 - 9;
                  const by = tower.position.y - TILE_SIZE / 2 + 9;
                  return (
                    <React.Fragment>
                      <Circle x={bx} y={by} radius={9} fill="#1a1a22" stroke={c} strokeWidth={1.5} shadowColor={c} shadowBlur={6} />
                      <Line points={[bx, by - 6, bx + 5, by, bx, by + 6, bx - 5, by]} closed fill={c} stroke="#fff" strokeWidth={0.8} />
                    </React.Fragment>
                  );
                })()}
              </React.Fragment>
            ))}

            {/* 적 */}
            {enemies.map((enemy) => (
              <React.Fragment key={enemy.id}>
                {enemy.sprite ? (
                  (() => {
                    // 걷는 방향을 바라본다 + 피격 넉백·공격 돌진 + 걷는 출렁임.
                    //   세로로 걷는 구간에서는 마지막 좌우 방향을 유지한다(예전: 세로 구간마다 왼쪽으로 홱 돌아봤다).
                    const mo = combatFx.motion(enemy.id, fxNow);
                    const nxt = enemy.path?.[enemy.pathIndex + 1];
                    const ddx = nxt ? nxt.x - enemy.position.x : 0;
                    if (Math.abs(ddx) > 1) combatFx.setFacing(enemy.id, ddx > 0 ? 1 : -1);
                    const face = combatFx.facing(enemy.id) === 1 ? -1 : 1;
                    const st = enemy.statusEffect?.type;
                    const frozen = st === 'freeze' || st === 'sleep';
                    const bob = frozen ? null : combatFx.walkBob(enemy.id, enemy.position.x, enemy.position.y);
                    const jx = combatFx.statusJitter(enemy.id, st, fxNow);
                    return <PokemonImage src={enemy.sprite} x={enemy.position.x + mo.dx + jx} y={enemy.position.y + mo.dy + (bob ? bob.dy : 0)}
                      scaleX={mo.sx * face} scaleY={mo.sy * (bob ? bob.sy : 1)} isFainted={false} size={enemy.isBoss ? 96 : 64}
                      flash={mo.white ? 1 : mo.flash * 0.7} />;
                  })()
                ) : (
                  <Circle x={enemy.position.x} y={enemy.position.y} radius={enemy.isBoss ? 32 : 15}
                    fill={enemy.isBoss ? "#e74c3c" : "#95a5a6"} stroke={enemy.isBoss ? "#ff2020" : "#1a242f"}
                    strokeWidth={enemy.isBoss ? 4 : 3} shadowColor={enemy.isBoss ? "#ff1010" : undefined}
                    shadowBlur={enemy.isBoss ? 16 : 0} shadowOpacity={enemy.isBoss ? 0.6 : 0} />
                )}
                <HPBar x={enemy.position.x} y={enemy.position.y} current={enemy.hp} max={enemy.maxHp} width={enemy.isBoss ? 70 : 50} />
              </React.Fragment>
            ))}

            {/* 데미지 숫자는 연출 캔버스(combatFx.number)가 그린다 — 톡 튀어나와 떠오르고 사라지며, 겹치지 않게 벌어진다.
                예전 Konva Text 는 외곽선+그림자 때문에 숫자마다 버퍼 캔버스를 한 번씩 더 그렸다. */}

            {/* 배치 모드 */}
            {pokemonToPlace && (
              <>
                <Text x={rawMousePos.x+40} y={rawMousePos.y-40} text={pokemonToPlace.originalCost ? `${pokemonToPlace.originalCost}${t('common.money')}` : ''}
                  fill="#f39c12" fontSize={18} fontStyle="bold" stroke="black" strokeWidth={2} />
                <KonvaImage image={placementImage||undefined} x={rawMousePos.x-32} y={rawMousePos.y-32} width={64} height={64} opacity={0.6} imageSmoothingEnabled={false} />
                <Circle x={mousePos.x} y={mousePos.y} radius={3*TILE_SIZE} stroke="#fff" strokeWidth={2} opacity={0.4} dash={[10,5]} />
              </>
            )}

            {selectedTowerForReposition && (
              <KonvaImage image={placementImage||undefined} x={rawMousePos.x-32} y={rawMousePos.y-32} width={64} height={64} opacity={0.6} imageSmoothingEnabled={false} />
            )}
          </Layer>
        </Stage>
        {/* 보스 글로우 pulse — 판 안에서 무대 위(1), 전투 연출(2) 아래 */}
        <BossGlowOverlay enemies={enemies} />
        {/* 전투 연출 — 타입별 투사체·피격 폭발·흔들림·숫자·상태이상 */}
        <CombatFxOverlay projectiles={projectiles} enemies={enemies} stageWrapRef={stageWrapRef} />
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
  color: ${C.purple}; font-size: ${FONT.sm};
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
const PlacementCancelButton = styled.button<{ $belowToast: boolean }>`
  ${btnThin('plain')}
  ${pixelBold}
  position: absolute; left: 50%; transform: translateX(-50%);
  top: ${p => (p.$belowToast ? `calc(${SP.xl} * 3)` : SP.lg)};
  z-index: 1000;
  min-height: calc(${SP.xxl} + ${SP.md});
  display: flex; align-items: center; gap: ${SP.xs};
  color: ${C.text}; font-size: ${FONT.sm};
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
  font-size: ${FONT.sm}; color: ${C.red};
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