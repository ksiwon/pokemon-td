// src/App.tsx
// ──────────────────────────────────────────────────────────────────
// [V5-FIX-APP-1] handleLeaveGame에서 cleanupGame(immediate=false) 호출
//   - 게임 진행 중 의도적 나가기 시 leaveRoom만 호출하면 다른 플레이어가 남아있을 수 있어
//     방을 즉시 삭제하면 안 됨 → leaveRoom이 알아서 처리
//   - 추가로 방에 본인만 남아 있으면 leaveRoom이 deleteRoom 호출
//
// [V5-FIX-APP-2] 멀티플레이어 게임 종료 시 finalizeGame 트리거
//   - 마지막 생존자가 결정되면 GameLayout이 게임오버 모달을 띄움
//   - 모달 닫힘 시 finalizeGame 호출하면 레이팅 업데이트 + finished 표기
//   - 5분 후 cleanupExpiredRooms가 자동으로 방 삭제

import { useState, useEffect, useCallback, useRef, lazy, Suspense, type ComponentType } from "react";
import styled, { keyframes } from "styled-components";
import { C, FONT } from './styles/tokens';
import { sunken, pixelText, pixelBold, shadowLg } from './styles/pixel';
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { authService } from "./services/AuthService";
import { User } from "./types/multiplayer";
import { useGameStore } from "./store/gameStore";
import { multiplayerService } from "./services/MultiplayerService";
import { saveService } from "./services/SaveService";
import { pokeAPI } from './api/pokeapi';
import { getMapById } from './data/maps';
import { useTranslation } from './i18n';
import { onChunkLoadError } from './utils/chunkReload';

/** 멀티 퇴장 정리를 기다려 주는 상한(ms). 넘으면 정리는 백그라운드에 맡기고 화면부터 뺀다. */
const LEAVE_ROOM_NAV_TIMEOUT = 2000;

import { Emoji } from "./components/shared/Emoji";
import { LoginScreen } from "./components/auth/LoginScreen";
import { MainMenu } from "./components/menu/MainMenu";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { FloatingSettings } from "./components/ui/FloatingSettings";
import { ToastHost } from "./components/shared/Toast";

// [PERF] 라우트 레벨 코드 스플리팅 — 초기 로드는 로그인/메뉴만.
//   무거운 서브트리(게임 UI, 스토리 대사, 멀티 로비)는 진입 시 로드.
//   (서비스 싱글톤들은 main 청크에 남음 — SaveService/GameManager가 정적 참조하기 때문)

/**
 * [STALE-CHUNK] lazy()에 "새 배포면 새로고침" 처리를 씌운 버전.
 * 배포 중 탭을 열어둔 유저는 사라진 청크를 요청하게 되는데(→ chunkReload.ts 주석),
 * 그때 에러 화면 대신 조용히 최신 버전으로 다시 들어오게 한다.
 * 새로고침이 시작되면 영원히 pending인 Promise를 돌려줘 Suspense 로딩 화면을 유지한다
 * — 여기서 throw하면 리로드가 실행되기 전 찰나에 에러 화면이 번쩍인다.
 */
const lazyRoute = <T extends ComponentType<any>>(load: () => Promise<{ default: T }>) =>
  lazy<T>(() => load().catch((err) => onChunkLoadError<{ default: T }>(err)));

const MultiplayerLobby = lazyRoute(() => import("./components/multiplayer/MultiplayerLobby").then(m => ({ default: m.MultiplayerLobby })));
const MultiModeSelect = lazyRoute(() => import("./components/multiplayer/MultiModeSelect").then(m => ({ default: m.MultiModeSelect })));
const PveSetup = lazyRoute(() => import("./components/multiplayer/MultiModeSelect").then(m => ({ default: m.PveSetup })));
const MapSelector = lazyRoute(() => import("./components/ui/MapSelector").then(m => ({ default: m.MapSelector })));
const GameLayout = lazyRoute(() => import("./components/game/GameLayout").then(m => ({ default: m.GameLayout })));
const StorySelector = lazyRoute(() => import('./components/story/StorySelector').then(m => ({ default: m.StorySelector })));

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;

const PreloadingOverlay = styled.div`
  position: fixed;
  top: 0; left: 0; right: 0; bottom: 0;
  background: ${C.bg};
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  z-index: 9999;
  animation: ${fadeIn} 0.3s ease-out;
  gap: 24px;
`;

const LoadingTitle = styled.h1`
  ${pixelBold}
  font-size: ${FONT.xl};
  color: ${C.text};
  ${shadowLg}
  margin: 0;
`;

/** 진행 게이지 — 한 단 파인 트랙 + 각진 단색 막대. */
const ProgressBarOuter = styled.div`
  ${sunken()}
  width: 320px;
  height: 16px;
  padding: 0;
  overflow: hidden;
  max-width: 90vw;
`;

const ProgressBarInner = styled.div<{ $pct: number }>`
  height: 100%;
  width: ${p => p.$pct}%;
  background: ${C.gold};
`;

const ProgressText = styled.p`
  ${pixelText}
  font-size: ${FONT.sm};
  color: ${C.textSub};
  margin: 0;
`;

function preloadMapBackground(mapId: string): Promise<void> {
  return new Promise((resolve) => {
    const map = getMapById(mapId);
    if (!map?.backgroundImage) {
      resolve();
      return;
    }
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => {
      console.warn(`Map background image failed to load: ${map.backgroundImage}`);
      resolve();
    };
    img.src = map.backgroundImage;
  });
}

function App() {
  const [user, setUser] = useState<User | null>(null);
  const [isAuthLoading, setIsAuthLoading] = useState(true);
  const [isGamePreloading, setIsGamePreloading] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState({ loaded: 0, total: 1025 });
  const [loadingStage, setLoadingStage] = useState<'pokemon' | 'map' | 'done'>('pokemon');

  const navigate = useNavigate();
  const location = useLocation();
  const resetGame = useGameStore((state) => state.reset);
  const { t } = useTranslation();

  // [QUOTA-FIX] 예전엔 deps에 location.pathname이 있어 '라우트 이동마다' 재구독 → 즉시 콜백이
  //   syncAchievementsFromDB(Firestore 전체 읽기 + 무조건 bulk 쓰기)를 매번 실행, 무료 쿼터를 빠르게 소모했음.
  //   구독은 1회만 하고, 실제 uid가 바뀔 때만 동기화한다. 로그인 리다이렉트는 window.location으로 현재값 조회.
  const lastSyncedUidRef = useRef<string | null>(null);
  useEffect(() => {
    const unsubscribe = authService.onAuthStateChange((authedUser) => {
      setUser(authedUser);
      setIsAuthLoading(false);
      if (authedUser) {
        // [FREE-TIER] 오프라인 모드는 Firestore 동기화 시도하지 않음. 같은 uid 반복 동기화도 생략.
        if (!authService.isOfflineMode() && lastSyncedUidRef.current !== authedUser.uid) {
          lastSyncedUidRef.current = authedUser.uid;
          saveService.syncAchievementsFromDB().catch(err =>
            console.warn('[App] Failed to sync achievements:', err)
          );
        }
        if (window.location.pathname === '/login') {
          navigate('/');
        }
      } else {
        lastSyncedUidRef.current = null;
      }
    });
    return unsubscribe;
  }, [navigate]);

  const handlePreloadAndNavigate = useCallback(
    async (mapId: string, gameMode: 'single' | 'multi', storyData?: object) => {
      resetGame();
      useGameStore.getState().setMap(mapId);

      if (gameMode === 'single') {
        multiplayerService.clearCurrentRoom();
      }

      setIsGamePreloading(true);
      setPreloadProgress({ loaded: 0, total: 1025 });
      setLoadingStage('pokemon');

      try {
        await pokeAPI.preloadRarities((loaded, total) => {
          setPreloadProgress({ loaded, total });
        });

        setLoadingStage('map');
        await preloadMapBackground(mapId);

        setLoadingStage('done');
        navigate('/game', { state: storyData ? { ...storyData, mode: 'story' } : undefined });
        setIsGamePreloading(false);
      } catch (err) {
        console.error('Failed to preload game data', err);
        setIsGamePreloading(false);
        // 네트워크 일시 장애 대응: 새로고침 없이 즉시 재시도 가능하게
        if (window.confirm(t('loading.retryConfirm'))) {
          return handlePreloadAndNavigate(mapId, gameMode, storyData);
        }
      }
    },
    [resetGame, navigate, t]
  );

  /**
   * [V5-FIX-APP-1] 게임에서 나갈 때 — 멀티는 leaveRoom 호출
   *   leaveRoom이 자동으로:
   *     - 본인을 players에서 제거
   *     - 유저 대전에서 게임 중이면 내 자리를 AI에게 넘기고 레이팅을 정산
   *     - 대기방의 방장이면 방을 닫는다(hostId 는 규칙상 바꿀 수 없다)
   *     - 본인이 마지막 사람이면 방 삭제 (모든 관련 데이터 정리)
   *   따라서 별도 cleanupGame 호출 불필요. 단, 게임이 finished 상태일 때만
   *   서비스가 알아서 cleanupGame을 트리거.
   */
  const handleLeaveGame = useCallback(async () => {
    const multiRoomId = multiplayerService.getCurrentRoomId();
    // AI 대전에서 나가면 유저 대전 로비가 아니라 모드 고르는 화면으로 돌아간다
    // (오프라인 모드에서는 로비에 들어갈 수 없어, 로비로 보내면 튕겨 나온다).
    const wasLocal = multiplayerService.isLocalMatch();
    if (!multiRoomId) {
      resetGame();
      multiplayerService.clearCurrentRoom();
      navigate('/map-select');
      return;
    }
    // [순서가 중요하다] leaveRoom 을 **먼저** 부르고 그 다음에 스토어를 비운다.
    //   게임 화면의 '스토어 → 서버' 구독은 이 시점에 아직 살아 있다. 예전엔 resetGame() 이 먼저라
    //   초기값(웨이브 0 · 500골드 · 라이프 50)이 서버로 올라갔고, 유저 대전에서 내 자리를 이어받는
    //   AI가 그 값을 물려받았다. leaveRoom 은 첫 줄(동기 구간)에서 '나가는 중' 걸쇠를 걸어 그 뒤의
    //   업로드를 버리고, 그 전에 쌓인 내 마지막 실제 상태만 올린 뒤 자리를 넘긴다.
    //   (시뮬 클라이언트 sim/multi2/client.ts 의 leave() 가 이 순서를 그대로 따른다.)
    //
    // [FIX] 퇴장 정리가 늦어도 화면 전환은 막지 않는다.
    //   예전엔 leaveRoom을 무조건 끝까지 await 한 뒤에 navigate 해서, RTDB 트랜잭션이
    //   경합·재시도로 늘어지면 "메인 메뉴로"를 눌러도 게임 화면에 그대로 갇혔다.
    //   정리는 백그라운드에서 계속되고, 실패해도 방 만료 정리·고아 회수 큐가 받아준다.
    const leaving = multiplayerService.leaveRoom(multiRoomId)
      .catch(err => { console.warn('[App] leaveRoom failed:', err); });
    resetGame();
    await Promise.race([leaving, new Promise(r => setTimeout(r, LEAVE_ROOM_NAV_TIMEOUT))]);
    // 타임아웃/실패 경로에서도 방 상태를 남기지 않는다. AI 대전은 leaveRoom 이 이미 비웠다 —
    // 여기서 한 번 더 부르면 (저장소가 진짜로 돌아온 뒤라) 유저 대전의 재접속 기록을 지워 버린다.
    if (!wasLocal || multiplayerService.isLocalMatch()) multiplayerService.clearCurrentRoom();
    navigate(wasLocal ? '/multi' : '/lobby');
  }, [resetGame, navigate]);


  if (isAuthLoading) {
    return (
      <PreloadingOverlay>
        <LoadingTitle>{t('loading.checkingUser')}</LoadingTitle>
      </PreloadingOverlay>
    );
  }

  if (isGamePreloading) {
    const pct = preloadProgress.total > 0
      ? Math.floor((preloadProgress.loaded / preloadProgress.total) * 100)
      : 0;

    const almostDone = loadingStage !== 'map' && pct >= 100;
    const stageText = loadingStage === 'map'
      ? t('loading.map')
      : almostDone
        ? t('loading.almostDone')
        : t('loading.pokemon');

    return (
      <PreloadingOverlay>
        <LoadingTitle>{stageText}{almostDone && <> <Emoji glyph="✨" size={18} /></>}</LoadingTitle>
        <ProgressBarOuter>
          <ProgressBarInner $pct={loadingStage === 'map' ? 100 : pct} />
        </ProgressBarOuter>
        <ProgressText>
          {loadingStage === 'map'
            ? t('loading.mapDetail')
            : `${preloadProgress.loaded} / ${preloadProgress.total} (${pct}%)`}
        </ProgressText>
      </PreloadingOverlay>
    );
  }

  return (
    <>
    <Suspense fallback={
      <PreloadingOverlay>
        <LoadingTitle>{t('loading.checkingUser')}</LoadingTitle>
      </PreloadingOverlay>
    }>
    <Routes>
      <Route path="/login" element={<LoginScreen />} />

      <Route path="/" element={
        <ProtectedRoute>
          <MainMenu />
        </ProtectedRoute>
      } />

      {/* 멀티는 두 갈래 — AI 대전(/multi/ai, 이 기기 안에서만 돈다)과 유저 대전(/lobby, 서버). */}
      <Route path="/multi" element={
        <ProtectedRoute>
          <MultiModeSelect
            onBack={() => navigate('/')}
            onPickPve={() => navigate('/multi/ai')}
            onPickPvp={() => navigate('/lobby')}
          />
        </ProtectedRoute>
      } />

      <Route path="/multi/ai" element={
        <ProtectedRoute>
          <PveSetup
            onBack={() => navigate('/multi')}
            onStartGame={(_roomId, mapId) => {
              handlePreloadAndNavigate(mapId, 'multi');
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/lobby" element={
        <ProtectedRoute>
          <MultiplayerLobby
            onBack={() => navigate('/multi')}
            onStartGame={(_roomId, mapId) => {
              handlePreloadAndNavigate(mapId, 'multi');
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/map-select" element={
        <ProtectedRoute>
          <MapSelector
            onSelect={(mapId) => {
              handlePreloadAndNavigate(mapId, 'single');
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/story" element={
        <ProtectedRoute>
          <StorySelector
            onStart={(data) => {
              handlePreloadAndNavigate(data.mapId, 'single', data);
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/game" element={
        <ProtectedRoute>
          <GameLayout onLeaveGame={handleLeaveGame} />
        </ProtectedRoute>
      } />

      <Route path="*" element={<Navigate to={user ? "/" : "/login"} replace />} />
    </Routes>
    </Suspense>
    {/* 떠 있는 설정 버튼 — 로그인과 메인 메뉴는 상단에 자기 설정 버튼이 있어 겹치지 않게 뺀다. */}
    {!['/game', '/', '/login'].includes(location.pathname) && <FloatingSettings />}
    {/* alert() 대체 — 라우트 밖 최상단에 한 번만 둔다(화면 전환에도 살아남아야 함) */}
    <ToastHost />
    </>
  );
}

export default App;