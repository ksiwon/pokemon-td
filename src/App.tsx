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
import styled from "styled-components";
import { C, FONT, SCALE } from './styles/tokens';
import { sunken, pixelText } from './styles/pixel';
import { LoadingScreen } from './components/shared/scene';
import { Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import { authService } from "./services/AuthService";
import { User } from "./types/multiplayer";
import { useGameStore } from "./store/gameStore";
import { multiplayerService } from "./services/MultiplayerService";
import { saveService } from "./services/SaveService";
import { startAccountScope } from "./services/accountScope";
import { pokeAPI } from './api/pokeapi';
import { getMapById } from './data/maps';
import { translateIn, useTranslation } from './i18n';
import { onChunkLoadError } from './utils/chunkReload';

/** 멀티 퇴장 정리를 기다려 주는 상한(ms). 넘으면 정리는 백그라운드에 맡기고 화면부터 뺀다. */
const LEAVE_ROOM_NAV_TIMEOUT = 2000;

/**
 * [FIX-AUTH-READY] 로그인 화면에서 인증되면 원래 가려던 화면으로 돌려보낸다 — 단 이 목록에 있는 곳만.
 * `/game` 은 넣지 않는다(프리로드·맵 설정 없이 들어가면 안 된다 — 아래 /game 가드 참고).
 */
const LOGIN_RETURN_PATHS = new Set(['/', '/multi/ai', '/lobby', '/map-select', '/story']);

/**
 * [FIX-AUTH-READY] 정상 입장 없이 /game 에 왔을 때 보낼 곳.
 * 유저 대전 방 기록이 남아 있으면 로비(재접속 확인창), 스토리 판이었으면 스토리 선택, 그 외 맵 선택.
 */
function gameEntryFallbackPath(state: unknown): string {
  if (!multiplayerService.isLocalMatch() && multiplayerService.getCurrentRoomId()) return '/lobby';
  if ((state as { mode?: string } | null)?.mode === 'story') return '/story';
  return '/map-select';
}

import { runSaveService, type SavedRun } from "./services/RunSaveService";
import { Emoji } from "./components/shared/Emoji";
import { LoginScreen } from "./components/auth/LoginScreen";
import { MainMenu } from "./components/menu/MainMenu";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { ToastHost } from "./components/shared/Toast";
import { ConfirmHost, askConfirm } from "./components/shared/Confirm";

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
const PveSetup = lazyRoute(() => import("./components/multiplayer/MultiModeSelect").then(m => ({ default: m.PveSetup })));
const MapSelector = lazyRoute(() => import("./components/ui/MapSelector").then(m => ({ default: m.MapSelector })));
const GameLayout = lazyRoute(() => import("./components/game/GameLayout").then(m => ({ default: m.GameLayout })));
const StorySelector = lazyRoute(() => import('./components/story/StorySelector').then(m => ({ default: m.StorySelector })));

/**
 * 진행 게이지 — 한 단 파인 트랙 + **칸으로 끊긴** 막대.
 * 매끈하게 차오르는 막대는 웹의 프로그레스 바다. 도트 게임의 게이지는 칸 단위로 찬다 —
 * 얼마나 왔는지도 칸을 세면 되어 더 잘 읽힌다.
 */
const SEG = SCALE * 4;       // 한 칸 12px
const SEG_GAP = SCALE;       // 칸 사이 3px
const ProgressBarOuter = styled.div`
  ${sunken()}
  /* 칸 20개가 딱 들어가는 폭 */
  width: ${(SEG + SEG_GAP) * 20 + SEG_GAP + SCALE * 2}px;
  height: ${SCALE * 8}px;
  padding: ${SEG_GAP}px;
  overflow: hidden;
  max-width: 90vw;
`;

const ProgressBarInner = styled.div<{ $pct: number }>`
  height: 100%;
  width: ${p => p.$pct}%;
  background: repeating-linear-gradient(to right, ${C.gold} 0 ${SEG}px, transparent ${SEG}px ${SEG + SEG_GAP}px);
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
    setTimeout(resolve, 10_000); // 답이 오지 않아도 판은 연다(못 받은 때와 같다)
  });
}

function App() {
  // [FIX-AUTH-READY] 로그인 상태가 이미 정해졌으면(오프라인 세션 복원 등) 로딩 화면 없이 그 값으로 시작한다.
  const [user, setUser] = useState<User | null>(() => (authService.isReady() ? authService.getCurrentUser() : null));
  const [isAuthLoading, setIsAuthLoading] = useState(() => !authService.isReady());
  const [isGamePreloading, setIsGamePreloading] = useState(false);
  const [preloadProgress, setPreloadProgress] = useState({ loaded: 0, total: 1025 });
  const [loadingStage, setLoadingStage] = useState<'pokemon' | 'map' | 'done'>('pokemon');

  const navigate = useNavigate();
  const location = useLocation();
  const resetGame = useGameStore((state) => state.reset);
  const { t, language } = useTranslation();

  // 이름을 정하지 않은 오프라인 유저의 「플레이어」는 언어를 따라간다.
  useEffect(() => {
    const name = (l: typeof language) => translateIn(l, 'login.defaultOfflineName');
    authService.followLanguage({ ko: name('ko'), en: name('en'), ja: name('ja') }, language);
  }, [language]);

  // [FIX-AUTH-READY] 인증 구독은 1회만 건다([QUOTA-FIX]) — 콜백이 최신 location(로그인 화면의 state.from)을
  //   읽을 수 있게 ref 에 담아 둔다. deps 를 늘려 재구독하지 않기 위해서다.
  const locationRef = useRef(location);
  locationRef.current = location;

  // [FIX-AUTH-READY] /game 은 이 페이지 세션에서 handlePreloadAndNavigate 를 거쳐 들어온 경우에만 그린다.
  //   예전엔 /game 새로고침이 로그인 오판정 덕에 메뉴로 튕겨 나갔다. 그 오판정을 고치면 /game 에 그대로 남는데,
  //   스토어는 초기값(맵 beginner, 프리로드 안 됨)이고 멀티는 방의 맵과 다른 맵으로 웨이브를 돌린다 → 막는다.
  const gameEnteredRef = useRef(false);
  useEffect(() => {
    // 게임 화면을 벗어나면(게임 쪽이 스스로 /story 로 보내는 경우 포함) 입장 표시를 내린다 —
    // 뒤로 가기로 /game 에 다시 들어와도 새 판 준비 없이 그려지지 않게.
    if (location.pathname !== '/game') gameEnteredRef.current = false;
    window.scrollTo(0, 0); // 아래로 민 메뉴에서 넘어와도 새 화면은 맨 위부터 보인다
  }, [location.pathname]);

  // [FIX-ACCOUNT-SCOPE] 지갑·꾸미기를 로그인한 계정에 묶는다(1회 구독). 아래 인증 구독보다 먼저 걸어
  //   같은 통지에서 화면이 바뀌기 전에 바인딩이 끝나게 한다.
  useEffect(() => startAccountScope(), []);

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
          // [FIX-AUTH-READY] 보호 화면에서 /login 으로 왔다면(ProtectedRoute 가 state.from 을 싣는다) 그리로 돌아간다.
          const from = (locationRef.current.state as { from?: { pathname?: string } } | null)?.from?.pathname;
          navigate(from && LOGIN_RETURN_PATHS.has(from) ? from : '/', { replace: true });
        }
      } else {
        lastSyncedUidRef.current = null;
      }
    });
    return unsubscribe;
  }, [navigate]);

  const handlePreloadAndNavigate = useCallback(
    async (mapId: string, gameMode: 'single' | 'multi', storyData?: object, resume?: SavedRun) => {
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
        if (resume) runSaveService.restore(resume);
        gameEnteredRef.current = true; // [FIX-AUTH-READY] 정상 입장 표시(/game 가드)
        navigate('/game', { state: storyData ? { ...storyData, mode: 'story' } : undefined });
        setIsGamePreloading(false);
      } catch (err) {
        console.error('Failed to preload game data', err);
        setIsGamePreloading(false);
        // 네트워크 일시 장애 대응: 새로고침 없이 즉시 재시도 가능하게
        if (await askConfirm(t('loading.retryConfirm'))) {
          return handlePreloadAndNavigate(mapId, gameMode, storyData, resume);
        }
      }
    },
    [resetGame, navigate, t]
  );

  /** 「이어하기」 — 저장해 둔 싱글·스토리 판으로 들어간다. */
  const handleResume = useCallback((run: SavedRun) => {
    handlePreloadAndNavigate(run.state.currentMap, 'single', run.story ?? undefined, run);
  }, [handlePreloadAndNavigate]);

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
  const handleLeaveGame = useCallback(async (to?: string) => {
    gameEnteredRef.current = false; // [FIX-AUTH-READY] 나가는 판으로 다시 들어오지 않게(/game 가드)
    const multiRoomId = multiplayerService.getCurrentRoomId();
    // AI 대전에서 나가면 유저 대전 로비가 아니라 메인 메뉴로 돌아간다
    // (오프라인 모드에서는 로비에 들어갈 수 없어, 로비로 보내면 튕겨 나온다).
    const wasLocal = multiplayerService.isLocalMatch();
    if (!multiRoomId) {
      resetGame();
      multiplayerService.clearCurrentRoom();
      navigate(to ?? '/map-select');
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
    navigate(wasLocal ? '/' : '/lobby');
  }, [resetGame, navigate]);


  if (isAuthLoading) {
    return (
      <LoadingScreen title={t('loading.checkingUser')} />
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
      <LoadingScreen title={<>{stageText}{almostDone && <> <Emoji glyph="✨" size={18} /></>}</>}>
        <ProgressBarOuter>
          <ProgressBarInner $pct={loadingStage === 'map' ? 100 : pct} />
        </ProgressBarOuter>
        <ProgressText>
          {loadingStage === 'map'
            ? t('loading.mapDetail')
            : `${preloadProgress.loaded} / ${preloadProgress.total} (${pct}%)`}
        </ProgressText>
      </LoadingScreen>
    );
  }

  return (
    <>
    <Suspense fallback={<LoadingScreen title={t('loading.checkingUser')} />}>
    <Routes>
      <Route path="/login" element={<LoginScreen />} />

      <Route path="/" element={
        <ProtectedRoute>
          <MainMenu onResume={handleResume} />
        </ProtectedRoute>
      } />

      {/* 멀티는 두 갈래 — AI 대전(/multi/ai, 이 기기 안에서만 돈다)과 유저 대전(/lobby, 서버).
          메인 메뉴가 둘 다 바로 연다. 둘을 고르던 중간 화면(/multi)은 없앴다 — 옛 주소·방문 기록은 메뉴로. */}
      <Route path="/multi" element={<Navigate replace to="/" />} />

      <Route path="/multi/ai" element={
        <ProtectedRoute>
          <PveSetup
            onBack={() => navigate('/')}
            onStartGame={(_roomId, mapId) => {
              handlePreloadAndNavigate(mapId, 'multi');
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/lobby" element={
        <ProtectedRoute>
          <MultiplayerLobby
            onBack={() => navigate('/')}
            onStartGame={(_roomId, mapId) => {
              handlePreloadAndNavigate(mapId, 'multi');
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/map-select" element={
        <ProtectedRoute>
          <MapSelector
            onResume={handleResume}
            onSelect={(mapId) => {
              handlePreloadAndNavigate(mapId, 'single');
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/story" element={
        <ProtectedRoute>
          <StorySelector
            onResume={handleResume}
            onStart={(data) => {
              handlePreloadAndNavigate(data.mapId, 'single', data);
            }}
          />
        </ProtectedRoute>
      } />

      <Route path="/game" element={
        gameEnteredRef.current ? (
          <ProtectedRoute>
            <GameLayout onLeaveGame={handleLeaveGame} onRetry={(story) => handlePreloadAndNavigate(useGameStore.getState().currentMap, 'single', story)} />
          </ProtectedRoute>
        ) : (
          // [FIX-AUTH-READY] 프리로드를 거치지 않은 진입(새로고침·주소 직접 입력·뒤로 가기) — 판을 고르는 곳으로.
          //   유저 대전 방이 남아 있으면 로비로(로비의 재접속 확인창이 정상 경로로 다시 들여보낸다).
          <Navigate replace to={gameEntryFallbackPath(location.state)} />
        )
      } />

      <Route path="*" element={<Navigate to={user ? "/" : "/login"} replace />} />
    </Routes>
    </Suspense>
    {/* alert() 대체 — 라우트 밖 최상단에 한 번만 둔다(화면 전환에도 살아남아야 함) */}
    <ConfirmHost />
    <ToastHost />
    </>
  );
}

export default App;