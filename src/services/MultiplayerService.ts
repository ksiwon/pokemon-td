// src/services/MultiplayerService.ts
// ──────────────────────────────────────────────────────────────────
// V5 대규모 개편 — 멀티플레이 동기화 정확성 확보
//
// [V5-FIX-MS-1] deleteRoom이 모든 관련 경로를 재귀 삭제 (이미 대부분 있었으나 battleResults 누락 가능성 점검)
// [V5-FIX-MS-2] cleanupExpiredRooms 에 고아(orphan) gameStates/towerDetails 정리 추가
// [V5-FIX-MS-3] cleanupGame(roomId): 게임 종료 직후 즉시 정리용 public 메서드
// [V5-FIX-MS-4] leaveRoom: 호스트 이전 시 비AI 플레이어 우선 선택 (AI가 호스트 되는 상황 방지)
// [V5-FIX-MS-5] submitBattleResult 내 _pendingElimination 경로 제거
// [V5-FIX-MS-6] startBattlePhase: lastSkipPlayerId 결정론 전달
// [V5-FIX-MS-7] updatePlayerTowerDetails 에 tftPlacements 보존 (set 대신 항상 update)
// [V5-FIX-MS-8] updatePlayerState의 이중 경로 차단 (V6에서 money/lives 다시 허용됨)
// [V5-FIX-MS-9] 서버 시간 동기는 firebase.ts의 전역 serverNow() 사용
// [V5-FIX-MS-10] onGameStateUpdateWithPhase 구독에서 players의 배열/객체 정규화
// [V5-FIX-MS-11] finalizeGame이 끝나면 1분 유예 후 cleanupGame 호출
// [V5-FIX-MS-12] submitTFTPlacements: 플레이어 UID 검증 추가
// [V5-FIX-MS-13] markWaveCompleted: 이미 완료된 플레이어는 재호출 금지
//
// ── V7: 사람 매치 완주 보장 + Deadlock 방지 ──
// [V7-FIX-MS-14] leaveRoom: 사람 0명 시 방 자동 삭제 (AI-only deadlock 방지)
// [V7-FIX-MS-15] forcePushTowerDetailsFull 공식 API 추가
//
// ── FREE-TIER 최적화 ──
// [FREE-1] constructor에서 startAutoCleanup() 제거 — 모든 유저가 앱 로드 시
//          RTDB를 읽던 문제 해결. 멀티플레이어 진입 시에만 호출.
// [FREE-2] MAX_ACTIVE_ROOMS 제한 — 동시 연결 한도 보호. 값은 config/rtdbBudget.ts가 단독 관리
// [FREE-3] initRtdbListeners() 지연 초기화 — 싱글플레이어는 RTDB 연결 0개
// [BUG-C3] finalizeGame: 마지막 생존자(우승자)에게 placement:1 설정 — ELO 계산 오류 수정
//   - AIPlayer가 fbSet을 직접 호출하던 것을 일원화
//   - throttle 무시 즉시 업로드 + tftPlacements 보존

// [PVE-LOCAL] firebase/database 를 직접 쓰지 않는다 — AI 대전은 같은 함수가 브라우저 안
//   인메모리 RTDB 로 간다(rtdb/rtdbDriver.ts). 여기서 직접 import 하면 AI 대전이 진짜 서버로 나간다.
import {
  ref, set, onValue, push, update, remove, get,
  runTransaction, query, orderByChild, equalTo, endAt, startAt,
  isLocalRtdb, enterLocalRtdb, exitLocalRtdb,
} from './rtdb/rtdbDriver';
import {
  rtdb, serverNow, getServerTimeOffset, registerPresence,
  initRtdbListeners, releaseRtdbConnection, awaitRtdbConnected,
} from '../config/firebase';
import { TD_MAX_ACTIVE_ROOMS } from '../config/rtdbBudget';
import {
  Room, RoomPlayer, PlayerGameState, AIDifficulty, TowerDetail,
  GamePhase, MultiplayerGameState, RoundMatchup, PvPBattleResult,
} from '../types/multiplayer';
import { pvpBattleService } from './PvPBattleService';
import { BASE_CRIT_CHANCE, toWireAbility } from '../utils/abilities';
import { calcBattleRewards } from './battleRewards';
import { authService } from './AuthService';
import { databaseService } from './DatabaseService';
import { achievementService } from './AchievementService';
import { isAIPlayerId, makeAIPlayerId, makeSubstituteId, FORFEIT_MS } from '../utils/aiSeat';
import { cosmeticsService } from './CosmeticsService';
import { DEFAULT_FRAME } from '../data/cosmetics';

/**
 * 방에 들어갈 때 같이 싣는 내 꾸미기. 기본 상태면 빈 객체 — RTDB는 undefined 를 거절하므로
 * 키를 아예 만들지 않는다(그래서 꾸미지 않은 사람은 쓰기 크기가 예전과 같다).
 */
function lookFields(): { title?: string; frame?: string } {
  const look = cosmeticsService.getLook();
  return {
    ...(look.title ? { title: look.title } : {}),
    ...(look.frame !== DEFAULT_FRAME ? { frame: look.frame } : {}),
  };
}
import { readRatedLedger, writeRatedLedger, clearRatedLedger, RatedLedger } from './ratedLedger';

const PHASE_COUNTDOWN_SECONDS = 10;
const FIRST_WAVE_PREP_SECONDS = 60;
const BATTLE_WAVE_INTERVAL = 3;

const ROOM_EXPIRY_TIME = 3 * 60 * 60 * 1000;       // 3시간
const FINISHED_GAME_TTL = 5 * 60 * 1000;           // [V5] 종료된 게임 정리까지 5분 대기
const CLEANUP_INTERVAL = 10 * 60 * 1000;           // 10분 간격

// [FREE-2] 무료 플랜 동시 연결 100개 보호. 예산은 rtdbBudget에서 단독 관리한다 —
//   RTDB를 쓰는 기능이 늘면 같은 100개를 나눠 써야 하므로 여기서 독자적으로 정하지 않는다.
//   (현재 12방 × 8명 = 96연결 — 퀴즈 속도전이 Pokuiz로 이사하며 4방에서 되돌림)
const MAX_ACTIVE_ROOMS = TD_MAX_ACTIVE_ROOMS;

/**
 * 사용자에게 보여줄 오류의 코드. 서비스 계층은 언어를 모르므로 문장 대신 이 코드를 던지고,
 * UI에서 `lobby.err*` 키로 번역한다. 코드에 대응하는 키가 없으면 err.message가 그대로 노출된다.
 */
export const MP_ERROR = {
  ROOM_LIMIT: 'MP_ROOM_LIMIT',
  /** 유저 대전은 사람 2명 이상이어야 시작한다(AI로 채울 수 없다). */
  NEED_HUMANS: 'MP_NEED_HUMANS',
  /** 유저 대전 방에는 AI를 넣을 수 없다. AI와 하려면 AI 대전으로. */
  AI_NOT_ALLOWED: 'MP_AI_NOT_ALLOWED',
} as const;

/** AI 대전에서 고를 수 있는 AI 수(방 정원 8 − 나 1). */
export const PVE_MAX_AI = 7;

// [V6-FIX] 클라이언트가 업로드 가능한 필드 — money/lives 복원
//   배틀 보상 및 탈락 처리는 여전히 서버 트랜잭션이 수행하지만,
//   일반 구매/판매는 클라이언트가 로컬에서 즉시 반영하고 Firebase에 푸시.
//   레이스 컨디션 방지는 GameLayout의 "로컬 낙관적 갱신 플래그"가 담당.
// [C2-FIX] isAlive 제거 — 생존 여부는 playerDefeated/leaveRoom 단일 경로만 변경.
//   클라이언트 동기화가 isAlive:false를 먼저 써서 탈락 순위·레이팅이 누락되던 버그 방지.
// [REWARD-LEDGER] appliedReward 는 "내가 여기까지 반영했다"는 클라 마커라 클라가 쓴다.
//   서버 원장(rewardLedger)은 여기 없다 — submitBattleResult 트랜잭션 전용.
const CLIENT_WRITABLE_PLAYER_FIELDS: Array<keyof PlayerGameState> = [
  'wave', 'towers', 'waveCompleted',
  'money', 'lives', 'appliedReward',
];

class MultiplayerService {
  private currentRoomId: string | null = null;
  private cleanupIntervalId: ReturnType<typeof setInterval> | null = null;
  private presenceCleanup: (() => void) | null = null;
  /** 멀티플레이어 화면 참조 수 — 0이 되면 RTDB 연결 슬롯을 반납한다. */
  private _multiplayerRefs = 0;

  constructor() {
    // [FREE-1] constructor에서 startAutoCleanup() 제거.
    // 앱 로드 시 모든 유저가 RTDB에 연결하던 문제 해결.
    // 멀티플레이어 진입 시 initForMultiplayer()를 호출해야 한다.
  }

  /**
   * [FREE-1] 멀티플레이어 화면(로비/게임) 진입 시 호출.
   *   - RTDB 실시간 리스너를 lazy 초기화 (첫 연결 발생)
   *   - 만료 방 자동 정리 시작
   * teardownMultiplayer()와 짝을 이룬다(참조 카운트).
   *
   * 게임 화면도 호출해야 한다 — 게임 중 새로고침하면 로비를 거치지 않고 바로
   * 게임 라우트로 복귀하는데, 그때 초기화가 없으면 serverTimeOffset이 0으로 남아
   * 페이즈 타이머가 클라이언트 시계 오차만큼 어긋난다.
   */
  initForMultiplayer(): void {
    this._multiplayerRefs++;
    // [PVE-LOCAL] AI 대전은 연결도, 만료 방 정리도 필요 없다(서버에 아무것도 없다).
    if (isLocalRtdb()) return;
    this.realConnTouched = true;
    initRtdbListeners();                         // [FREE-3] RTDB 연결 시작(내부 refcount)
    if (!this.cleanupIntervalId) this.startAutoCleanup();
  }

  /**
   * [FREE-TIER] 멀티플레이어 화면에서 빠져나올 때 호출.
   * 마지막 참조가 사라지고 방에 속해 있지도 않으면 정리 타이머를 끄고
   * RTDB 동시 연결 슬롯을 반납한다.
   */
  teardownMultiplayer(): void {
    if (this._multiplayerRefs > 0) this._multiplayerRefs--;
    this.maybeReleaseConnection();
  }

  /**
   * [FREE-TIER] 방에 들어가지 않는 짧은 작업(withRtdb)이 RTDB 연결 슬롯을 빌릴 때.
   * firebase.ts 주석대로 "언제 반납할지"는 이 서비스가 단독으로 판단해야 하므로,
   * 다른 서비스가 releaseRtdbConnection()을 직접 부르지 않고 이 참조 카운트에 합류한다.
   * (두 곳에서 각자 세면 한쪽이 살아 있는데 소켓을 끊어 버린다.)
   * TD 전용 정리 타이머(startAutoCleanup)는 켜지 않는다 — 잠깐 빌리는 쪽이 방 목록 정리까지 떠안을 이유가 없다.
   */
  acquireRtdb(): void {
    this._multiplayerRefs++;
    if (isLocalRtdb()) return;
    this.realConnTouched = true;
    initRtdbListeners();
  }

  /**
   * 이 서비스가 진짜 RTDB 연결을 한 번이라도 잡았는가.
   * AI 대전(로컬)만 한 사람은 잡은 적이 없다 — 그런데 참조 카운트는 로컬에서도 오르내리므로,
   * 로컬을 벗어난 뒤에 화면이 내려가면 '반납'이 진짜 SDK(goOffline)까지 갔다. 잡은 적이 없으면 반납도 없다.
   */
  private realConnTouched = false;

  /** acquireRtdb()와 짝. 마지막 참조가 빠지고 방에도 없으면 슬롯을 반납한다. */
  releaseRtdb(): void {
    if (this._multiplayerRefs > 0) this._multiplayerRefs--;
    this.maybeReleaseConnection();
  }

  /**
   * RTDB가 필요한 **한 번의 작업**만 연결을 잡고 끝나면 반납한다.
   * 로비(방 목록 조회·방 만들기·입장)처럼 "화면에 머무는 내내"가 아니라 "그 순간만" 필요한
   * 경우에 쓴다 — 무료 플랜의 동시 연결 100개는 **실제로 게임 중인 사람**에게 남겨야 한다.
   *
   * 방에 들어가는 작업(createRoom/joinRoom)에 써도 안전하다: 그 함수들이 반환 전에
   * currentRoomId를 세팅하므로 아래 busy 검사가 반납을 막는다. 만약 여기서 끊겨 버리면
   * onDisconnect 훅이 서버에서 발동해 **방금 들어간 자기 자리가 즉시 삭제된다.**
   */
  async withRtdb<T>(fn: () => Promise<T>): Promise<T> {
    this.acquireRtdb();
    try {
      // 연결을 **기다린 뒤에** 작업을 던진다. acquireRtdb()의 goOnline()은 요청일 뿐이라,
      // 곧바로 실행하면 아직 오프라인이다. set/update는 큐에 쌓여 나중에 반영되니 티가 안 나지만
      // runTransaction은 빈 로컬 캐시를 보고 null로 즉시 중단한다 —
      // 방 입장이 항상 "Room not found"로 실패하던 원인이 이것이었다.
      await awaitRtdbConnected();
      return await fn();
    } finally {
      this.releaseRtdb();
    }
  }

  /**
   * "지금 연결을 끊으면 안 된다"고 말할 수 있는 외부 판정자.
   * TD 방 여부는 이 서비스가 알지만 RTDB를 쓰는 다른 기능의 상태는 모른다. 반납 판단은
   * 한 곳에서만 해야 하므로(firebase.ts 주석) 다른 서비스가 자기 상태를 여기에 등록한다.
   * (지금은 등록하는 곳이 없다 — 예전 사용처였던 퀴즈 속도전은 Pokuiz로 이사했다.)
   */
  private rtdbBusyProbes: Array<() => boolean> = [];
  registerRtdbBusyProbe(probe: () => boolean): void {
    this.rtdbBusyProbes.push(probe);
  }

  /**
   * 참조가 0이고 방에도 속해 있지 않을 때만 실제로 연결을 반납한다.
   * 방에 남아 있는데 끊으면 presence/게임 상태 동기화가 죽으므로, 방을 나가는
   * 시점(clearCurrentRoom)에 한 번 더 시도한다. releaseRtdbConnection은 멱등.
   */
  private maybeReleaseConnection(): void {
    if (isLocalRtdb()) return; // [PVE-LOCAL] 반납할 연결이 없다
    if (this._multiplayerRefs > 0) return;
    if (this.getCurrentRoomId()) return;
    // RTDB를 쓰는 다른 기능이 방에 들어가 있으면 끊지 않는다.
    if (this.rtdbBusyProbes.some(p => { try { return p(); } catch { return false; } })) return;
    this.stopAutoCleanup();
    if (!this.realConnTouched) return; // 잡은 적 없는 연결은 반납하지 않는다(AI 대전만 한 세션)
    this.realConnTouched = false;
    releaseRtdbConnection();
  }

  // [V5-FIX-MS-9] 서버 시간은 firebase.ts 전역 값을 사용
  private now(): number { return isLocalRtdb() ? Date.now() : serverNow(); }
  getServerTimeOffset(): number { return isLocalRtdb() ? 0 : getServerTimeOffset(); }

  /** 지금 판이 AI 대전(이 기기 안에서만 도는 판)인가. 보상·레이팅·업적 규칙이 여기서 갈린다. */
  isLocalMatch(): boolean { return isLocalRtdb(); }

  /**
   * 돌고 있는 AI 를 전부 세우는 함수. AIPlayer 모듈이 로드될 때 자신을 등록한다
   * (이 서비스가 AIPlayer 를 import 하면 순환 참조가 된다).
   */
  private aiStopper: (() => void) | null = null;
  registerAIStopper(fn: () => void): void { this.aiStopper = fn; }

  // ─── 자동 정리 ─────────────────────────────────────────────────
  private startAutoCleanup(): void {
    if (this.cleanupIntervalId) clearInterval(this.cleanupIntervalId);
    this.cleanupExpiredRooms().catch(e => console.warn('[MS] initial cleanup failed:', e));
    this.cleanupIntervalId = setInterval(() => {
      // [PVE-LOCAL] AI 대전 중에는 돌지 않는다. 유저 대전의 재접속 기록이 남아 있으면 이 타이머가
      //   살아 있는 채로 AI 대전에 들어올 수 있는데, 그때 돌면 '이 기기 안의 빈 저장소'를 보고
      //   "방이 없다 → 고아 정리 끝"으로 판단해 **진짜 서버의 회수 큐를 비워 버린다**.
      if (isLocalRtdb()) return;
      this.cleanupExpiredRooms().catch(e => console.warn('[MS] periodic cleanup failed:', e));
    }, CLEANUP_INTERVAL);
  }

  // ─── [FREE-TIER] 고아 노드 회수 큐 ─────────────────────────────
  // 예전 구현은 gameStates/towerDetails/battleResults/presence의 '루트'를 shallow REST로
  // 훑어 rooms에 없는 키를 지웠다. 그런데 database.rules.json은 이 네 경로의 .read를
  // $roomId 하위에만 두고 루트에는 두지 않는다(RTDB 규칙은 상위로 캐스케이드되지 않음).
  // → 루트 조회는 항상 403 → 스캔이 한 번도 동작한 적이 없었고, deleteRoom이 중간에
  //   실패해 생긴 고아 서브트리가 영구 잔존해 RTDB 1GB 저장 한도를 잠식했다.
  // 루트 .read를 여는 것은 "로그인만 하면 전체 게임 데이터를 통째로 내려받을 수 있다"는
  // 뜻이라 10GB 다운로드 한도상 더 위험하다. 그래서 방향을 뒤집는다:
  //   삭제를 '시도한 방'을 로컬 큐에 적어 두고, 하위 경로가 전부 지워질 때까지 재시도한다.
  // 큐는 localStorage에 있어 탭이 죽어도 다음 로비 진입 때 이어서 회수한다.
  private static readonly ORPHAN_QUEUE_LS_KEY = 'ptd-orphan-cleanup-queue';
  private static readonly ORPHAN_CHILD_PATHS = ['gameStates', 'towerDetails', 'battleResults', 'presence'] as const;
  /** 큐 항목 최대 보관 기간 — 이보다 오래 실패하면 회수 불가로 보고 버린다(무한 재시도 방지). */
  private static readonly ORPHAN_QUEUE_TTL = 24 * 60 * 60 * 1000;

  private readOrphanQueue(): Record<string, number> {
    try {
      const raw = localStorage.getItem(MultiplayerService.ORPHAN_QUEUE_LS_KEY);
      const parsed = raw ? JSON.parse(raw) : null;
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  private writeOrphanQueue(q: Record<string, number>): void {
    try {
      localStorage.setItem(MultiplayerService.ORPHAN_QUEUE_LS_KEY, JSON.stringify(q));
    } catch { /* ignore */ }
  }

  private enqueueOrphanCleanup(roomId: string): void {
    // [PVE-LOCAL] 로컬 방을 큐에 적으면, 나중에 진짜 서버에 "그 방 지워 달라"는 요청이 나간다.
    if (isLocalRtdb()) return;
    const q = this.readOrphanQueue();
    if (q[roomId] === undefined) {
      q[roomId] = Date.now();
      this.writeOrphanQueue(q);
    }
  }

  private dequeueOrphanCleanup(roomId: string): void {
    const q = this.readOrphanQueue();
    if (q[roomId] !== undefined) {
      delete q[roomId];
      this.writeOrphanQueue(q);
    }
  }

  /**
   * 큐에 남은 방들의 하위 경로를 재삭제 시도. 전부 성공하면 큐에서 제거.
   * 하위 경로 삭제는 "방이 이미 없을 때"만 규칙이 허용하므로, rooms가 지워진 뒤에만 통한다.
   */
  private async drainOrphanQueue(): Promise<void> {
    const q = this.readOrphanQueue();
    const roomIds = Object.keys(q);
    if (roomIds.length === 0) return;

    const now = Date.now();
    for (const roomId of roomIds) {
      if (now - (q[roomId] ?? 0) > MultiplayerService.ORPHAN_QUEUE_TTL) {
        this.dequeueOrphanCleanup(roomId);
        continue;
      }

      // [SAFETY] 방이 아직 살아 있으면 절대 하위 경로를 지우지 않는다.
      //   보안 룰은 "그 방의 멤버"에게도 gameStates/{room} 쓰기를 허용하므로,
      //   rooms 삭제가 실패한 상태에서 그대로 밀어붙이면 진행 중인 게임의 상태를
      //   날려버릴 수 있다. createdAt 스칼라 하나만 읽어 존재 여부를 확인(수 바이트).
      let roomStillAlive = true;
      try {
        const probe = await get(ref(rtdb, `rooms/${roomId}/createdAt`));
        roomStillAlive = probe.exists();
      } catch {
        continue; // 확인 자체가 실패하면 이번 회차는 건너뛴다(안전 우선)
      }
      if (roomStillAlive) continue; // 다음 회차에 재확인

      const ok = await this.removeRoomChildren(roomId);
      if (ok) {
        this.dequeueOrphanCleanup(roomId);
        console.log(`[MS] Orphan cleanup completed for ${roomId}`);
      }
    }
  }

  /** 방 하위 4개 경로를 삭제. 전부 성공했으면 true. */
  private async removeRoomChildren(roomId: string): Promise<boolean> {
    const results = await Promise.allSettled(
      MultiplayerService.ORPHAN_CHILD_PATHS.map(p => remove(ref(rtdb, `${p}/${roomId}`)))
    );
    return results.every(r => r.status === 'fulfilled');
  }

  /**
   * [V5-FIX-MS-2] 만료 방 + 종료된 방 정리 + 고아 회수 큐 배수
   * [FREE-TIER] 전체 트리 다운로드 제거:
   *   - 만료/종료 방은 서버측 쿼리(orderByChild)로 해당 방만 수신 (평상시 0건 = 몇 바이트).
   *     database.rules.json의 rooms .indexOn(["status","createdAt"])이 전제 —
   *     인덱스가 없으면 SDK가 전체를 받아 클라이언트에서 거르므로 절감 효과가 사라진다.
   */
  private async cleanupExpiredRooms(): Promise<void> {
    try {
      // 실패해서 남아 있던 하위 경로부터 회수(가장 싸고 확실한 절감).
      await this.drainOrphanQueue();

      const now = Date.now();
      const roomsToDelete = new Set<string>();

      // 3시간 만료 방 — createdAt이 컷오프 이전인 방만 다운로드
      const expiredSnap = await get(query(
        ref(rtdb, 'rooms'),
        orderByChild('createdAt'),
        endAt(now - ROOM_EXPIRY_TIME)
      ));
      if (expiredSnap.exists()) {
        expiredSnap.forEach((child) => { roomsToDelete.add(child.key!); });
      }

      // 종료 후 TTL 지난 방 — status==='finished'인 방만 다운로드
      const finishedSnap = await get(query(
        ref(rtdb, 'rooms'),
        orderByChild('status'),
        equalTo('finished')
      ));
      if (finishedSnap.exists()) {
        finishedSnap.forEach((child) => {
          const room = child.val() as Room & { finishedAt?: number };
          if (room.finishedAt && now - room.finishedAt > FINISHED_GAME_TTL) {
            roomsToDelete.add(child.key!);
          }
        });
      }

      for (const roomId of roomsToDelete) await this.deleteRoom(roomId);
    } catch (error: any) {
      if (error?.message?.includes('Permission denied')) return;
      console.error('Failed to cleanup expired rooms:', error);
    }
  }

  /**
   * [V5-FIX-MS-1] 방과 모든 관련 데이터 완전 삭제
   * [FREE-TIER] 하위 경로 삭제가 하나라도 실패하면 회수 큐에 남겨 다음 회차에 재시도한다.
   * @returns 방(rooms)을 지웠는가. 규칙은 살아 있는 사람이 남은 방의 삭제를 거절한다(docs/MULTIPLAYER_RULES.md).
   */
  private async deleteRoom(roomId: string): Promise<boolean> {
    // rooms 삭제 '전에' 큐에 적는다 — rooms를 지운 직후 탭이 죽어도 흔적이 남도록.
    this.enqueueOrphanCleanup(roomId);
    try {
      // [SEC] rooms를 먼저 삭제해야 함 — 새 보안 룰에서 하위 경로(towerDetails 등)의
      // 전체 삭제는 "방이 없거나 만료/종료됨"일 때만 허용되므로 순서가 중요.
      await remove(ref(rtdb, `rooms/${roomId}`));
      const ok = await this.removeRoomChildren(roomId);
      if (ok) {
        this.dequeueOrphanCleanup(roomId);
        console.log(`[MS] Deleted room and all related data: ${roomId}`);
      } else {
        console.warn(`[MS] Room ${roomId} deleted but some child paths remain — queued for retry`);
      }
      return true;
    } catch (error) {
      // rooms 삭제 자체가 실패했으면 하위 경로는 아직 지울 수 없다(규칙상). 큐에 남겨 둔다.
      console.warn(`[MS] Failed to delete room ${roomId}:`, error);
      return false;
    }
  }

  /**
   * [V5-FIX-MS-3] 게임 종료 직후 호출. 랭킹 확정 후 수 분 뒤 실제 삭제.
   */
  async cleanupGame(roomId: string, immediate = false): Promise<void> {
    if (immediate) {
      await this.deleteRoom(roomId);
      return;
    }
    // 방 상태만 finished로 표기 → cleanupExpiredRooms가 5분 후 실삭제
    try {
      await update(ref(rtdb, `rooms/${roomId}`), {
        status: 'finished',
        finishedAt: Date.now(),
      });
    } catch (err) {
      console.warn('[MS] cleanupGame mark finished failed:', err);
    }
  }

  public stopAutoCleanup(): void {
    if (this.cleanupIntervalId) {
      clearInterval(this.cleanupIntervalId);
      this.cleanupIntervalId = null;
    }
  }

  // ─── 방 CRUD ────────────────────────────────────────────────────
  /**
   * 방 생성. 실패 시 `MP_ERROR`의 코드를 담아 던진다 — UI가 그 코드로 번역 문구를 고른다.
   * (예전엔 한국어 문장을 그대로 던져 showToast에 노출됐다.)
   */
  async createRoom(mapId: string, mapName: string): Promise<string> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');

    // [FREE-2] 활성 방 수가 MAX_ACTIVE_ROOMS 이상이면 생성 거부
    // 동시 연결 100개 한도 보호: 12방 * 8명 = 96연결
    // [FREE-TIER] 전체 트리 대신 만료 전(3시간 이내) 방만 서버측 쿼리로 수신
    // [PVE-LOCAL] 방 수 상한은 동시 연결 한도 때문에 있는 것 — 연결을 안 쓰는 AI 대전과 무관하다.
    const existingRoomsSnap = isLocalRtdb() ? null : await get(query(
      ref(rtdb, 'rooms'),
      orderByChild('createdAt'),
      startAt(Date.now() - ROOM_EXPIRY_TIME)
    ));
    if (existingRoomsSnap?.exists()) {
      const activeRooms = Object.values(existingRoomsSnap.val() as Record<string, any>)
        .filter((r: any) => r.status === 'waiting' || r.status === 'playing' || r.status === 'starting');
      if (activeRooms.length >= MAX_ACTIVE_ROOMS) {
        // 서비스 계층은 언어를 모른다 → 코드만 던지고 문구는 UI에서 t()로 만든다.
        throw new Error(MP_ERROR.ROOM_LIMIT);
      }
    }
    const newRoomRef = push(ref(rtdb, 'rooms'));
    const roomId = newRoomRef.key!;
    const room: Room = {
      id: roomId,
      name: `${user.displayName}의 방`,
      mapId, mapName,
      hostId: user.uid,
      hostName: user.displayName,
      players: [{
        userId: user.uid,
        userName: user.displayName,
        isReady: true, isAI: false,
        rating: user.rating,
        ...lookFields(),
      }],
      maxPlayers: 8,
      status: 'waiting',
      createdAt: Date.now(),
      // [SEC] 보안 룰 멤버십 맵 — 방 관련 쓰기는 이 맵에 있는 uid만 허용
      memberIds: { [user.uid]: true },
      mode: isLocalRtdb() ? 'pve' : 'pvp',
    };
    await set(newRoomRef, room);
    this.setCurrentRoom(roomId);
    return roomId;
  }

  /**
   * [PVE-LOCAL] AI 대전 시작 — 나 1명 + AI `difficulties.length`명.
   *
   * 서버를 쓰지 않는다: 저장소를 인메모리로 바꾼 뒤(enterLocalRtdb) **유저 대전과 같은 코드**로
   * 방을 만들고 AI를 넣고 시작한다. 그래서 웨이브·배틀·보상 규칙이 유저 대전과 한 글자도 다르지 않다.
   * 오프라인 모드(로그인 없이 만든 로컬 유저)에서도 된다.
   * 대기실이 없다 — 기다릴 사람이 없으므로 준비 화면에서 바로 게임으로 들어간다.
   */
  async startLocalMatch(mapId: string, mapName: string, difficulties: AIDifficulty[]): Promise<string> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');
    const ais = difficulties.slice(0, PVE_MAX_AI);
    if (ais.length < 1) throw new Error('Need at least 1 AI');

    // 앞선 AI 대전이 접히지 않은 채 남아 있으면(게임 화면에서 브라우저 '뒤로') 여기서 접는다 —
    // AI 를 세우고, 예약된 쓰기를 버리고, 저장소를 되돌린 뒤 새 세계를 연다.
    if (isLocalRtdb()) this.clearCurrentRoom();

    // 유저 대전 방에 들어가 있는 채로 넘어오지 않게 메모리의 방 표시만 비운다.
    // (localStorage 의 재접속용 기록은 건드리지 않는다 — 그건 진짜 방 것이다)
    this.releasePresence();
    this.currentRoomId = null;
    // 모드가 바뀐다 — 앞 판에서 예약해 둔 3초 묶음 업로드가 새 판에 끼어들지 않게 전부 버린다.
    this.dropAllPending();

    await enterLocalRtdb();
    try {
      const roomId = await this.createRoom(mapId, mapName);
      for (const d of ais) await this.addAI(roomId, d);
      await this.startGame(roomId);
      return roomId;
    } catch (err) {
      this.currentRoomId = null;
      exitLocalRtdb();
      throw err;
    }
  }

  async joinRoom(roomId: string): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');
    const roomRef = ref(rtdb, `rooms/${roomId}`);

    // 트랜잭션 콜백은 **로컬 캐시 값으로 먼저** 실행된다. 그리고 아래 null 분기처럼
    // `return undefined`로 중단하면 서버에 물어보는 단계까지 가지 못한다.
    // 로비가 방을 구독하지 않게 된 뒤로는 이 경로의 캐시가 늘 비어 있어서, 입장이 항상
    // room=null → "Room not found"로 끝났다(연결은 멀쩡한데도).
    // 그래서 트랜잭션 동안만 구독을 걸어 서버 값이 캐시에 들어오도록 보장한다.
    // get()만으로는 부족하다 — 리스너 없이 받은 값은 SDK가 보관하지 않는다.
    const stopSync = onValue(roomRef, () => {});
    try {
      await get(roomRef);   // 서버 값이 도착할 때까지 기다린다
      await this.runJoinTransaction(roomId, roomRef, user);
    } finally {
      stopSync();
    }
  }

  /**
   * 실제 참가 트랜잭션. 동시 참가 레이스를 막는다.
   * [SEC] 실패/멱등 경로는 `return undefined`로 '중단'한다(기존엔 room을 그대로 반환 → 무의미한 쓰기).
   *   보안 룰이 비멤버의 대기방 쓰기를 "가입(=결과 데이터에 본인 memberIds 포함)"으로만 제한하므로,
   *   변경 없는 되쓰기는 permission_denied가 되어 joinError 메시지를 덮어써 버린다.
   *   중단하면 쓰기 자체가 발생하지 않아 원래 에러 메시지가 그대로 전달되고 RTDB 쓰기 쿼터도 아낀다.
   */
  private async runJoinTransaction(
    roomId: string,
    roomRef: ReturnType<typeof ref>,
    user: NonNullable<ReturnType<typeof authService.getCurrentUser>>,
  ): Promise<void> {
    let joinError: Error | null = null;
    await runTransaction(roomRef, (room: Room | null) => {
      if (!room) { joinError = new Error('Room not found'); return; }
      if (Date.now() - room.createdAt > ROOM_EXPIRY_TIME) {
        joinError = new Error('Room has expired'); return;
      }
      const isAlreadyPlayer = room.players.some(p => p.userId === user.uid);
      if (isAlreadyPlayer) return; // 멱등 — 이미 참가자면 쓰기 없이 중단
      // [SEC] 강퇴당한 유저는 즉시 재입장 불가.
      if ((room.kickedUserIds ?? []).includes(user.uid)) {
        joinError = new Error('You were removed from this room'); return;
      }
      if (room.players.length >= room.maxPlayers) {
        joinError = new Error('Room is full'); return;
      }
      if (room.status !== 'waiting') {
        joinError = new Error('Game already started'); return;
      }
      const newPlayer: RoomPlayer = {
        userId: user.uid, userName: user.displayName,
        isReady: false, isAI: false, rating: user.rating,
        ...lookFields(),
      };
      return {
        ...room,
        players: [...room.players, newPlayer],
        // [SEC] 멤버십 맵 갱신 — 이후 게임 중 쓰기 권한의 근거
        memberIds: { ...(room.memberIds ?? {}), [user.uid]: true },
      };
    });
    if (joinError) throw joinError;
    this.setCurrentRoom(roomId);
  }

  async rejoinRoom(roomId: string): Promise<{ room: Room; canRejoin: boolean }> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');
    const snapshot = await get(ref(rtdb, `rooms/${roomId}`));
    if (!snapshot.exists()) {
      this.clearCurrentRoom();
      return { room: null as any, canRejoin: false };
    }
    const room = snapshot.val() as Room;
    if (Date.now() - room.createdAt > ROOM_EXPIRY_TIME) {
      await this.deleteRoom(roomId);
      this.clearCurrentRoom();
      return { room: null as any, canRejoin: false };
    }
    const isPlayerInRoom = room.players.some(p => p.userId === user.uid);
    if (!isPlayerInRoom) {
      this.clearCurrentRoom();
      return { room: null as any, canRejoin: false };
    }

    // [V8-FIX-11-4] 게임 진행 중인 방에 재접속 시 gameState 데이터가 실제로 존재하는지 검증
    // Firebase 함수 에러나 네트워크 문제로 방은 playing인데 gameState가 없는 유령 방(Ghost Room) 상태 방지
    if (room.status === 'playing' || room.status === 'starting') {
      const gsSnap = await get(ref(rtdb, `gameStates/${roomId}`));
      if (!gsSnap.exists()) {
        console.warn(`[MultiplayerService] Rejoin failed: Room ${roomId} is playing but gameStates missing. Cleaning up.`);
        await this.deleteRoom(roomId);
        this.clearCurrentRoom();
        return { room: null as any, canRejoin: false };
      }
    }

    this.setCurrentRoom(roomId);
    return { room, canRejoin: true };
  }

  /**
   * [V5-FIX-MS-4] leaveRoom — 호스트 이전 시 비AI 플레이어 우선 선택
   * [V7-FIX-MS-14] 사람이 한 명도 안 남으면 방 자동 삭제 (AI-only deadlock 방지)
   *
   * [PVP-SUB] 게임 중에 나가면 **그 자리를 AI가 이어받는다**(handOverToAI).
   *   예전엔 나간 사람을 그냥 탈락시켜서, 3인 판에서 한 명이 나가면 판이 바로 싱거워졌다.
   *   나간 사람 본인은 그 시점에 패배로 정산된다(레이팅 포함 — settleExitRating).
   */
  async leaveRoom(roomId: string): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user) return;
    // [연결 유지] 나가는 절차가 끝날 때까지 RTDB 연결을 붙잡는다.
    //   화면(App.handleLeaveGame)은 2초만 기다리고 넘어간다 — 그때 게임 화면이 내려가며 참조가 0이 되고,
    //   방 기록까지 비워지면 연결이 반납(goOffline)됐다. 느린 망(편도 150ms 이상)에서는 인계·레이팅 정산이
    //   그 뒤에 남아 있어 **중간에서 멈췄다**(자리는 90초 몰수에 맡겨지고, 레이팅은 다음 로비 진입까지 밀렸다).
    //   AI 대전은 붙잡을 연결이 없다.
    const holdConn = !isLocalRtdb();
    if (holdConn) this.acquireRtdb();
    try {
      await this.leaveRoomInner(roomId, user);
    } finally {
      if (holdConn) this.releaseRtdb();
    }
  }

  private async leaveRoomInner(roomId: string, user: { uid: string }): Promise<void> {
    // [LEAVE-LATCH] '나가는 중' 걸쇠 — **첫 await 전에** 건다. 이 줄 뒤로 들어오는 내 상태·보드
    //   업로드는 버린다(updatePlayerState 등이 걸쇠를 본다).
    //   왜: 화면(App.handleLeaveGame)은 나가면서 스토어를 초기화하고(resetGame), 게임 화면의
    //   '스토어 → 서버' 구독은 그때까지 살아 있다. 걸쇠가 없으면 초기값(웨이브 0 · 500골드 · 라이프 50)이
    //   올라가 **자리를 이어받는 AI가 새 게임 상태를 물려받았다.** 호출부는 leaveRoom 을 먼저 부르고
    //   그 다음에 스토어를 비워야 한다 — 그 순서면 여기서 올리는 값이 내 마지막 실제 상태다.
    this.leftRooms.add(roomId);

    // [FREE-TIER] 퇴장하는 유저의 스로틀 pending 을 **먼저 올린다** — AI가 물려받을 돈·라이프가
    //   3초 전 값이면 안 된다. 그 뒤 타이머를 정리해 퇴장 후 지연 쓰기를 막는다.
    await this.flushPlayerState(roomId, user.uid).catch(err => console.warn('[MS] flushPlayerState on leave failed:', err));
    const pendingKey = `${roomId}:${user.uid}`;
    const pendingTimer = this.playerStateTimers.get(pendingKey);
    if (pendingTimer) { clearTimeout(pendingTimer); this.playerStateTimers.delete(pendingKey); }
    this.pendingPlayerState.delete(pendingKey);
    this.lastPlayerStateWrite.delete(pendingKey); // [FREE-TIER] 스로틀 타임스탬프도 정리(누수 방지)
    // 보드도 **버리지 않고 올린다.** 예전엔 예약된 업로드를 취소만 해서, 나가기 직전 3초 안에 산
    // 포켓몬은 돈만 빠지고 보드에는 없는 채로 AI에게 넘어갔다.
    await this.flushPendingTowerUpdate(roomId, user.uid).catch(err => console.warn('[MS] flushPendingTowerUpdate on leave failed:', err));
    this.lastTowerUpdate.delete(pendingKey);

    // 오래 끊긴 사람부터 정리하고 나간다(아래 forfeitLongGone 머리말).
    await this.forfeitLongGone(roomId, user.uid)
      .catch(err => console.warn('[MS] forfeitLongGone failed:', err));

    const roomRef = ref(rtdb, `rooms/${roomId}`);

    let shouldDelete = false;
    let inGame = false;
    let started = false;
    let myRoomEntry: RoomPlayer | null = null;
    await runTransaction(roomRef, (room: Room | null) => {
      if (!room) return room;
      // 트랜잭션은 재시도될 수 있다 — 바깥 변수는 시도마다 다시 정한다.
      shouldDelete = false; inGame = false;
      started = room.status === 'playing' || room.status === 'starting';
      // [SEC] 이미 나갔거나 강퇴된 유저의 no-op 쓰기 방지 — 트랜잭션 중단(권한 오류 회피)
      const me = room.players.find(p => p.userId === user.uid);
      if (!me) return undefined;
      myRoomEntry = me;
      const updatedPlayers = room.players.filter(p => p.userId !== user.uid);
      if (updatedPlayers.length === 0) {
        shouldDelete = true;
        return room;
      }

      // [V7-FIX-MS-14] 사람 0명이면 방 삭제
      const humanRemaining = updatedPlayers.filter(p => !p.isAI);
      if (humanRemaining.length === 0) {
        console.log('[MS] No humans left in room; marking for deletion');
        shouldDelete = true;
        return room;
      }

      inGame = started;

      // [RULES] hostId 는 방이 생긴 뒤로 바꿀 수 없다 — database.rules.json 의 rooms .validate 가
      //   막는다(대기방 탈취 방지). 예전엔 방장이 나가면 여기서 hostId 를 다음 사람으로 넘겼는데,
      //   실서버에서는 그 쓰기가 permission_denied 로 통째로 거절돼 방장이 **나가지지 않았다**
      //   (명단에 유령으로 남고, 마지막 사람이 나가도 "사람이 남았다"로 보여 방이 지워지지 않았다).
      //   규칙을 검사하지 않는 시뮬에서는 통과하던 문제라 memoryRtdb 에 같은 규칙을 심어 두었다.
      //   · 대기방: 시작·강퇴는 방장만 한다 → 방장 없는 방은 아무도 못 연다 → **방을 닫는다**.
      //   · 게임 중·종료 후: hostId 를 읽는 곳이 없다(AI 담당은 aiHost.ts 가 uid 로 정한다) → 그대로 둔다.
      if (room.status === 'waiting' && room.hostId === user.uid) {
        shouldDelete = true;
        return room;
      }

      // [SEC] memberIds에서 제거하지 않음(톰스톤 유지) — 직후의 gameStates 인수 쓰기와
      // 이후 정리 작업이 보안 룰을 통과해야 하기 때문.
      // 게임 중 참가자였던 uid의 쓰기 권한이 방 만료까지 유지되는 것은 의도된 동작.
      return { ...room, players: updatedPlayers };
    });

    if (shouldDelete) {
      // [FIX] 프레즌스 해제를 방 삭제보다 **먼저** 한다.
      //   presenceCleanup은 `presence/{roomId}/{uid}`에 offline 페이로드를 쓴다. 예전엔
      //   deleteRoom() → clearCurrentRoom() 순서라, 방과 하위 경로를 다 지운 **뒤에** 그 쓰기가
      //   나가 presence 노드가 되살아났다. deleteRoom은 이미 성공으로 보고 회수 큐에서 항목을
      //   빼버린 뒤라 다시 훑지도 않는다 → 영구 고아. (RTDB 저장 한도를 갉는 그 경로)
      //   sim/multi2/lobby.sim.ts "마지막 사람이 나가면 …" 이 이 순서를 못 박는다.
      this.releasePresence();
      // 방을 지우기 전에 내 레이팅부터 — 지우고 나면 계산할 근거(gameStates)가 없다.
      await this.settleExitRating(roomId, user.uid).catch(err => console.warn('[MS] settleExitRating failed:', err));
      const deleted = await this.deleteRoom(roomId);
      // 명단에는 나뿐인데 규칙이 삭제를 막았다 = 게임 상태에는 살아 있는 사람이 남아 있다. 두 사람이 거의 동시에
      //   나가면 앞사람은 명단에서 먼저 빠지고 자리 인계는 아직 끝나지 않은 때가 있다. 나도 평범하게 나간다.
      if (!deleted && started) {
        await this.dropFromRoom(roomId, user.uid);
        inGame = true;
      }
    }
    if (inGame) {
      // [PVP-SUB] 내 자리를 AI에게 넘긴다(이미 탈락한 상태면 아무 일도 안 일어난다).
      const subId = makeSubstituteId();
      const outcome = await this.handOverToAI(roomId, user.uid, subId)
        .catch(err => { console.warn('[MS] handOverToAI failed:', err); return 'none' as const; });
      if (outcome === 'handed') {
        await this.addSubstituteToRoom(roomId, subId, myRoomEntry, user.uid)
          .catch(err => console.warn('[MS] addSubstituteToRoom failed:', err));
      }
      await this.settleExitRating(roomId, user.uid).catch(err => console.warn('[MS] settleExitRating failed:', err));
      await this.deleteIfEmpty(roomId).catch(err => console.warn('[MS] deleteIfEmpty failed:', err));
    }

    this.clearCurrentRoom();
  }

  /** 방 명단에서 나를 뺀다. 멤버십은 남긴다(뒤이은 인계 쓰기에 필요하다). */
  private async dropFromRoom(roomId: string, uid: string): Promise<void> {
    await runTransaction(ref(rtdb, `rooms/${roomId}`), (room: Room | null) => {
      if (!room) return room;
      if (!room.players?.some(p => p.userId === uid)) return undefined;
      return { ...room, players: room.players.filter(p => p.userId !== uid) };
    }).catch(err => console.warn('[MS] dropFromRoom failed:', err));
  }

  /**
   * 나가고 보니 명단에 사람이 없으면 방을 지운다. 동시에 나간 두 사람 가운데 **나중에 끝난 쪽**이 지우게 된다
   * — 남겨 두면 3시간 동안 방 수 한도(12)를 차지한다.
   */
  private async deleteIfEmpty(roomId: string): Promise<void> {
    if (isLocalRtdb()) return;
    const snap = await get(ref(rtdb, `rooms/${roomId}`));
    if (!snap.exists()) return;
    const players = Object.values((snap.val() as Room).players ?? {});
    if (players.some(p => p && !p.isAI)) return;
    this.releasePresence();
    await this.deleteRoom(roomId);
  }

  // ─── [PVP-SUB] 이탈 자리 AI 인수 ───────────────────────────────
  /**
   * 사람 자리를 AI에게 넘긴다. 스스로 나갈 때(leaveRoom)와, 끊긴 채 돌아오지 않는 사람을
   * 남은 사람(심판)이 정리할 때(forfeitToAI) 둘 다 여기로 온다.
   *
   * 하는 일(전부 gameStates 트랜잭션 한 번):
   *   · 나가는 사람: isAlive=false, 그 시점 순위 기록, rankings 에 추가, leftGame 표시
   *     → **그 판을 진 것**으로 정산된다(남아 있는 사람 전원보다 아래).
   *   · 새 AI 자리(`subId`, `ai_` 접두): 돈·라이프·웨이브·전적을 그대로 물려받아 살아 있는 채로 들어온다.
   *     아직 반영 못 한 배틀 보상(원장 − 반영분)까지 더해서 넘긴다.
   *   · 보드(타워)는 트랜잭션 직전에 `towerDetails/{room}/{subId}` 로 복사해 둔다.
   *
   * 사람의 uid 를 AI가 그대로 쓰지 않는 이유: 코드 전체와 보안 규칙이 "`ai_` 로 시작하면 AI"로
   * 판정한다. uid 를 재사용하면 호스트가 남의 uid 경로에 써야 해서 규칙을 풀어야 하고,
   * ELO 제외·AI 보상 처리 같은 분기도 전부 다시 손봐야 한다. 새 id 를 주면 기존 경로가 그대로 통한다.
   *
   * 이미 진행 중인 배틀(이번 라운드 매치)은 바꾸지 않는다 — 상대 화면이 그 매치를 끝까지 치르고,
   * AI는 다음 라운드부터 매칭에 들어간다.
   *
   * @returns 'handed' 넘겼다 / 'defeated' 라이프가 0 이하라 넘길 자리가 없어 탈락만 처리 / 'none' 이미 빠진 사람
   */
  async handOverToAI(
    roomId: string, userId: string, subId: string = makeSubstituteId(),
  ): Promise<'handed' | 'defeated' | 'none'> {
    // 0) 넘길 자리가 있는가. 이미 탈락한 사람이 나가는 경우가 흔한데(결과를 기다리지 않고 나감),
    //    그때 보드 사본을 읽고 쓰는 건 낭비다. 게임 화면이 이 경로를 구독 중이라 캐시에서 온다.
    try {
      const pre = await get(ref(rtdb, `gameStates/${roomId}/players`));
      const target = this.normalizePlayers(pre.val()).find(p => p.userId === userId);
      if (!target || !target.isAlive) return 'none';
    } catch { /* 못 읽었으면 아래 트랜잭션이 판정한다 */ }

    // 1) 보드 복사. 실패해도 진행한다 — 보드 없는 AI는 다음 준비 시간에 새로 사서 채운다.
    try {
      const tdSnap = await get(ref(rtdb, `towerDetails/${roomId}/${userId}`));
      const towers: TowerDetail[] = tdSnap.exists() ? (tdSnap.val().towers || []) : [];
      if (towers.length > 0) {
        await update(ref(rtdb, `towerDetails/${roomId}/${subId}`), { towers, updatedAt: this.now() });
      }
    } catch (err) {
      console.warn('[MS] substitute board copy failed:', err);
    }

    // 2) 자리 넘기기
    let outcome: 'handed' | 'defeated' | 'none' = 'none';
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      outcome = 'none';
      const players = this.normalizePlayers(gs.players);
      const target = players.find(p => p.userId === userId);
      // [SEC] 참가자가 아니거나 이미 빠진 사람이면 no-op 쓰기 대신 트랜잭션 중단
      if (!target || !target.isAlive) return undefined;

      const aliveCount = players.filter(p => p.isAlive).length;
      const rankings = [...this.normalizeRankings(gs.rankings), userId];
      const ledger = target.rewardLedger ?? { gold: 0, lives: 0, round: 0 };
      const applied = target.appliedReward ?? { gold: 0, lives: 0 };
      const lives = (target.lives ?? 0) + (ledger.lives - applied.lives);
      const money = Math.max(0, (target.money ?? 0) + (ledger.gold - applied.gold));

      const updatedPlayers: PlayerGameState[] = players.map(p =>
        p.userId === userId ? { ...p, isAlive: false, placement: aliveCount, leftGame: true } : p
      );
      const next: MultiplayerGameState = { ...gs, players: updatedPlayers, rankings };

      if (lives > 0) {
        outcome = 'handed';
        updatedPlayers.push({
          userId: subId,
          userName: target.userName,
          wave: target.wave ?? 0,
          lives: Math.min(50, lives),
          money,
          towers: target.towers ?? 0,
          isAlive: true,
          rating: target.rating,
          waveCompleted: !!target.waveCompleted,
          battleRecord: target.battleRecord ?? { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 },
          subOf: userId,
        });
        // 로딩 중에 나간 자리 — AI는 로딩할 것이 없다.
        next.loadingReady = { ...(gs.loadingReady ?? {}), [subId]: true };
        return next;
      }

      // 넘길 라이프가 없다 = 사실상 탈락. playerDefeated 와 같은 규칙으로 웨이브 교착을 푼다.
      outcome = 'defeated';
      if (gs.currentPhase === 'wave') {
        const aliveAfter = updatedPlayers.filter(p => p.isAlive);
        if (aliveAfter.length > 0 && aliveAfter.every(p => p.waveCompleted)) {
          next.currentPhase =
            gs.currentRound > 0 && gs.currentRound % BATTLE_WAVE_INTERVAL === 0
              ? ('waiting_battle' as GamePhase)
              : ('waiting_wave' as GamePhase);
          next.phaseEndTime = this.now() + PHASE_COUNTDOWN_SECONDS * 1000;
        }
      }
      return next;
    });
    if (outcome !== 'none') console.log(`[MS] Seat of ${userId}: ${outcome}${outcome === 'handed' ? ` → ${subId}` : ''}`);
    return outcome;
  }

  /** 방 명단에 대체 AI를 올린다(관전 화면·로비 표시용. 게임 진행의 근거는 gameStates 다). */
  private async addSubstituteToRoom(
    roomId: string, subId: string, left: RoomPlayer | null, leftUid: string,
  ): Promise<void> {
    await runTransaction(ref(rtdb, `rooms/${roomId}`), (room: Room | null) => {
      if (!room) return room;
      if (room.players.some(p => p.userId === subId)) return undefined;
      const sub: RoomPlayer = {
        userId: subId,
        userName: left?.userName ?? 'AI',
        isReady: true, isAI: true, aiDifficulty: 'medium',
        rating: left?.rating ?? 1000,
        subOf: leftUid,
      };
      return { ...room, players: [...room.players, sub] };
    });
  }

  /**
   * [PVP-SUB] 끊긴 채 유예 시간 안에 돌아오지 않은 사람의 자리를 **남은 사람(심판)**이 AI에게 넘긴다.
   * 방 명단에서도 그 사람을 AI로 바꾸므로, 뒤늦게 돌아와도 자리를 되찾을 수 없다
   * (rejoinRoom 이 "명단에 없음"으로 거절한다). 유예(90초) 안에 돌아오면 이 함수가 불리기 전이라
   * 아무 일도 없었던 것처럼 이어서 한다.
   */
  /**
   * 내가 나가기 **전에**, 유예(FORFEIT_MS)를 넘겨 끊겨 있는 사람의 자리를 먼저 AI에게 넘긴다.
   *
   * 왜: 몰수는 화면을 보고 있는 심판(GameLayout 의 15초 점검)이 한다. 그런데 그 심판이 나가 버리면
   * 끊긴 사람은 게임 상태에 '살아 있는 사람'으로 남는다. 그러면
   *   · 나간 쪽은 "살아 있는 상대를 두고 나갔다"로 **패배** 정산되고,
   *   · 끊긴 쪽은 나중에 돌아와 "마지막까지 남았다"로 **승리** 정산됐다.
   *   → 질 것 같으면 탭을 닫고 상대가 포기하길 기다리는 쪽이 이득이었다.
   *   · 방도 '사람이 남아 있다'로 보여 지워지지 않고 만료(3시간)까지 저장 공간을 차지했다.
   * 유예 안에 있는 사람(잠깐 끊긴 사람)은 건드리지 않는다 — 그 사람을 두고 나가면 지금까지처럼 내가 진다.
   *
   * 끊긴 시각은 presence 의 lastSeen(서버가 끊김을 감지한 시각)으로 본다. 보통은 읽기 1번(presence)으로 끝나고,
   * 넘길 사람이 있을 때만 게임 상태를 한 번 더 읽는다.
   */
  private async forfeitLongGone(roomId: string, myUid: string): Promise<void> {
    if (isLocalRtdb()) return;
    const presSnap = await get(ref(rtdb, `presence/${roomId}`));
    if (!presSnap.exists()) return;
    const pres = presSnap.val() as Record<string, { online?: boolean; lastSeen?: number } | undefined>;
    const now = this.now();
    const longGone = Object.keys(pres).filter(uid => {
      const e = pres[uid];
      return uid !== myUid && !!e && e.online === false
        && typeof e.lastSeen === 'number' && now - e.lastSeen >= FORFEIT_MS;
    });
    if (longGone.length === 0) return;

    const gsSnap = await get(ref(rtdb, `gameStates/${roomId}`));
    if (!gsSnap.exists()) return;
    const players = this.normalizePlayers((gsSnap.val() as MultiplayerGameState).players);
    for (const uid of longGone) {
      const p = players.find(x => x.userId === uid);
      if (!p || !p.isAlive || isAIPlayerId(uid)) continue;
      console.log(`[MS] Leaving — handing over long-disconnected player ${uid} first`);
      await this.forfeitToAI(roomId, uid).catch(err => console.warn('[MS] forfeitToAI (on leave) failed:', err));
    }
  }

  async forfeitToAI(roomId: string, userId: string): Promise<void> {
    const subId = makeSubstituteId();
    const outcome = await this.handOverToAI(roomId, userId, subId);
    if (outcome !== 'handed') return;
    await runTransaction(ref(rtdb, `rooms/${roomId}`), (room: Room | null) => {
      if (!room) return room;
      const gone = room.players.find(p => p.userId === userId);
      if (!gone) return undefined;
      const players: RoomPlayer[] = room.players.map(p => p.userId === userId
        ? { userId: subId, userName: gone.userName, isReady: true, isAI: true, aiDifficulty: 'medium' as AIDifficulty, rating: gone.rating, subOf: userId }
        : p);
      // 끊긴 사람이 방장이었어도 hostId 는 건드리지 않는다 — 규칙이 막고(leaveRoom 주석 참고),
      // 게임 중에는 hostId 를 읽는 곳도 없다.
      return { ...room, players };
    }).catch(err => console.warn('[MS] forfeitToAI room update failed:', err));
  }

  /**
   * 호스트가 특정 플레이어를 방에서 강퇴.
   * - 호스트만 호출 가능, 게임 시작 전(waiting) 상태에서만 동작
   * - AI 강퇴도 동일하게 처리 (클라이언트 알림 불필요)
   * - 강퇴된 플레이어는 onRoomUpdate에서 자신이 players에 없음을 감지해 퇴장 처리
   */
  async kickPlayer(roomId: string, targetUserId: string): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');

    const roomRef = ref(rtdb, `rooms/${roomId}`);
    let kickError: Error | null = null;

    await runTransaction(roomRef, (room: Room | null) => {
      kickError = null;   // 빈 캐시로 먼저 한 번 돌 수 있다 — 앞 시도의 오류를 남기지 않는다
      if (!room) { kickError = new Error('Room not found'); return room; }
      if (room.hostId !== user.uid) { kickError = new Error('Only host can kick players'); return room; }
      if (room.status !== 'waiting') { kickError = new Error('Cannot kick after game started'); return room; }
      if (targetUserId === user.uid) { kickError = new Error('Cannot kick yourself'); return room; }

      const updatedPlayers = room.players.filter(p => p.userId !== targetUserId);
      // kickedUserIds에 기록 → 강퇴된 클라이언트가 자발적 퇴장과 구분 가능
      const kickedUserIds: string[] = [...(room.kickedUserIds ?? []), targetUserId];
      // [SEC] 강퇴된 유저는 멤버십 맵에서도 제거 — 게임 시작 후 쓰기 권한 차단
      const memberIds = { ...(room.memberIds ?? {}) };
      delete memberIds[targetUserId];
      return { ...room, players: updatedPlayers, kickedUserIds, memberIds };
    });

    if (kickError) throw kickError;
  }

  async addAI(roomId: string, difficulty: AIDifficulty): Promise<void> {
    // 유저 대전은 사람끼리만. AI가 들어오는 길은 '중도 이탈 자리 인수'(handOverToAI) 하나뿐이다.
    if (!isLocalRtdb()) throw new Error(MP_ERROR.AI_NOT_ALLOWED);
    const roomRef = ref(rtdb, `rooms/${roomId}`);
    let err: Error | null = null;
    await runTransaction(roomRef, (room: Room | null) => {
      if (!room) { err = new Error('Room not found'); return room; }
      if (room.players.length >= room.maxPlayers) {
        err = new Error('Room is full'); return room;
      }
      const aiId = makeAIPlayerId(difficulty);
      // 같은 난이도가 여럿이면 이름이 겹쳐 누가 누군지 알 수 없다 → 순번을 붙인다.
      const aiNo = room.players.filter(p => p.isAI).length + 1;
      const aiPlayer: RoomPlayer = {
        userId: aiId,
        userName: `AI ${aiNo} (${difficulty})`,
        isReady: true, isAI: true,
        aiDifficulty: difficulty,
        rating: difficulty === 'easy' ? 800 : difficulty === 'medium' ? 1000 : 1200,
      };
      return { ...room, players: [...room.players, aiPlayer] };
    });
    if (err) throw err;
  }

  async toggleReady(roomId: string): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');
    const roomRef = ref(rtdb, `rooms/${roomId}`);
    await runTransaction(roomRef, (room: Room | null) => {
      if (!room) return room;
      const updatedPlayers = room.players.map(p =>
        p.userId === user.uid ? { ...p, isReady: !p.isReady } : p
      );
      return { ...room, players: updatedPlayers };
    });
  }

  async startGame(roomId: string): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user) throw new Error('Not authenticated');
    const roomRef = ref(rtdb, `rooms/${roomId}`);
    const snapshot = await get(roomRef);
    if (!snapshot.exists()) throw new Error('Room not found');
    const room = snapshot.val() as Room;
    if (room.hostId !== user.uid) throw new Error('Only host can start game');
    if (room.players.length < 2) throw new Error('Need at least 2 players');
    // 유저 대전은 사람 2명부터. (AI 대전은 사람 1 + AI 로 위 조건만 본다)
    if (!isLocalRtdb() && room.players.filter(p => !p.isAI).length < 2) {
      throw new Error(MP_ERROR.NEED_HUMANS);
    }
    // [M5-FIX] 이미 시작된 방에서 재호출(더블클릭 등) 시 진행 중 gameStates가 초기화되는 것 방지.
    if (room.status !== 'waiting') throw new Error('Game already started');
    await this.initializePvPGameState(roomId, room.players);
    await update(roomRef, { status: 'starting' });
    setTimeout(async () => {
      await update(roomRef, { status: 'playing' }).catch(err => console.warn('[MS] status→playing failed:', err));
    }, 3000);
  }

  private async initializePvPGameState(roomId: string, players: RoomPlayer[]): Promise<void> {
    const loadingReady: Record<string, boolean> = {};
    for (const p of players) loadingReady[p.userId] = p.isAI; // AI는 즉시 loaded
    const initialState: MultiplayerGameState = {
      roomId,
      players: players.map(p => ({
        userId: p.userId, userName: p.userName,
        wave: 0, lives: 50, money: 500, towers: 0,
        isAlive: true, rating: p.rating,
        ...(p.title ? { title: p.title } : {}),
        ...(p.frame ? { frame: p.frame } : {}),
        waveCompleted: false,
        battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 },
      })),
      startTime: this.now(),
      rankings: [],
      currentRound: 0,
      currentPhase: 'loading',
      encounterRecord: {},
      battleResults: [],
      phaseEndTime: null,
      loadingReady,
    };
    await set(ref(rtdb, `gameStates/${roomId}`), initialState);
  }

  async markPlayerLoaded(roomId: string, userId: string): Promise<boolean> {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    let updated = false;
    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      const loadingReady = { ...((gs as any).loadingReady || {}) };
      if (loadingReady[userId]) { updated = true; return gs; }
      loadingReady[userId] = true;
      updated = true;
      // [C1-FIX] 살아있는(=이탈하지 않은) 플레이어만 로딩 완료 대상으로 요구.
      //   예전엔 gs.players 전원을 요구 → 로딩 중 이탈/크래시한 사람이 있으면
      //   나머지가 로딩 화면에 영영 갇혔음. leaveRoom은 isAlive=false로 표시하므로 제외됨.
      const allLoaded = gs.players.filter(p => p.isAlive).every(p => loadingReady[p.userId] === true);
      if (allLoaded) {
        return {
          ...gs,
          loadingReady,
          currentPhase: 'waiting_wave' as GamePhase,
          phaseEndTime: this.now() + FIRST_WAVE_PREP_SECONDS * 1000,
        };
      }
      return { ...gs, loadingReady };
    });
    return updated;
  }

  /**
   * [C1-FIX] 로딩 워치독 — 크래시(leaveRoom 미호출)한 플레이어가 loadingReady를 채우지 않아
   *   전원이 로딩에 갇히는 경우를 대비한 강제 시작. 아직 loading 페이즈일 때만 waiting_wave로 전환.
   *   어떤 클라이언트가 호출해도 안전(트랜잭션 멱등).
   */
  async forceStartFromLoading(roomId: string): Promise<void> {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      if (gs.currentPhase !== 'loading') return gs;
      return {
        ...gs,
        currentPhase: 'waiting_wave' as GamePhase,
        phaseEndTime: this.now() + FIRST_WAVE_PREP_SECONDS * 1000,
      };
    });
  }

  async startSynchronizedWave(roomId: string): Promise<void> {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      if (gs.currentPhase === 'wave') return gs;
      if (gs.currentPhase !== 'waiting_wave') return gs;
      const newRound = gs.currentRound + 1;
      const updatedPlayers = gs.players.map(p => ({
        ...p,
        wave: p.isAlive ? newRound : p.wave,
        waveCompleted: false,
      }));
      return {
        ...gs,
        currentRound: newRound,
        currentPhase: 'wave' as GamePhase,
        players: updatedPlayers,
        phaseEndTime: null,
      };
    });
  }

  /**
   * 게임 상태 트랜잭션 — 규칙이 거절하면 지금 값으로 다시 계산해 두 번 더 해 본다.
   *
   * 왜: 규칙은 다음 페이즈의 시작 시각이 '지금부터 7초 뒤'보다 이르면 거절한다. 끊긴 동안 쌓였다가
   * 재연결 때 나가는 쓰기는 옛 시각을 들고 있어 거절되고, SDK 는 거절된 트랜잭션을 다시 돌리지 않는다.
   * 다시 하지 않으면 내 완료·탈락이 사라져 모두가 2분(WAVE_STUCK_TIMEOUT_MS)을 기다린다.
   */
  private async gameTransaction(
    roomId: string, fn: (gs: MultiplayerGameState | null) => MultiplayerGameState | null | undefined,
  ): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        await runTransaction(ref(rtdb, `gameStates/${roomId}`), fn);
        return;
      } catch (err) {
        const denied = /permission.denied/i.test(`${(err as any)?.code ?? ''} ${(err as Error)?.message ?? err}`);
        if (!denied || attempt >= 2) throw err;
        await new Promise(res => setTimeout(res, 300));
      }
    }
  }

  /**
   * [V5-FIX-MS-13] 멱등성 보장: 이미 완료된 플레이어는 재호출해도 변경 없음
   */
  async markWaveCompleted(roomId: string, userId: string): Promise<void> {
    // [LEAVE-LATCH] 나가는 중에는 내 웨이브를 '끝냈다'고 올리지 않는다. 화면이 나가면서 스토어를 비우면
    //   isWaveActive 가 내려가 '웨이브 완료' 구독이 돈다 — 걸쇠가 없으면 치르지도 않은 웨이브가 완료로 찍혀
    //   자리를 이어받는 AI가 그 웨이브의 남은 부분(라이프 손실)을 건너뛰었다.
    if (this.hasLeft(roomId, userId)) return;
    // [FREE-TIER] 스로틀에 묶인 wave/money/lives를 페이즈 전환 판정 전에 반영
    await this.flushPlayerState(roomId, userId).catch(err => console.warn('[MS] flushPlayerState before wave-complete failed:', err));

    let shouldTransition = false;
    let transitionPhase: GamePhase = 'waiting_wave';
    let currentRound = 0;

    await this.gameTransaction(roomId, (gs) => {
      if (!gs) return gs;
      if (gs.currentPhase !== 'wave') return gs;
      const target = gs.players.find(p => p.userId === userId);
      if (!target) return gs;
      // [V5-FIX-MS-13] 이미 완료 → no-op
      if (target.waveCompleted) return gs;

      const updatedPlayers = gs.players.map(p =>
        p.userId === userId ? { ...p, waveCompleted: true } : p
      );
      const alivePlayers = updatedPlayers.filter(p => p.isAlive);
      const allCompleted = alivePlayers.length > 0 && alivePlayers.every(p => p.waveCompleted);
      currentRound = gs.currentRound;
      if (allCompleted) {
        shouldTransition = true;
        transitionPhase =
          gs.currentRound > 0 && gs.currentRound % BATTLE_WAVE_INTERVAL === 0
            ? 'waiting_battle'
            : 'waiting_wave';
        return {
          ...gs,
          players: updatedPlayers,
          currentPhase: transitionPhase,
          phaseEndTime: this.now() + PHASE_COUNTDOWN_SECONDS * 1000,
        };
      }
      return { ...gs, players: updatedPlayers };
    });

    if (shouldTransition) {
      console.log(`[MS] All completed wave ${currentRound} → ${transitionPhase}`);
    }
  }

  // ─── [FREE-TIER] 플레이어 상태 업로드 스로틀 ─────────────────────
  // money는 적 처치마다 바뀌므로(GameLayout store 구독 → 매 킬 호출) 즉시 쓰기 시
  // 게임당 수천 번의 전체 gameStates 트랜잭션이 발생했음.
  // 3초 윈도우로 병합 업로드하고, 정합성이 필요한 시점
  // (markWaveCompleted / playerDefeated = 페이즈 전환·탈락 판정 직전)에는 flush로 즉시 반영.
  private readonly PLAYER_STATE_THROTTLE_MS = 3000;
  private pendingPlayerState = new Map<string, Partial<PlayerGameState>>();
  private playerStateTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastPlayerStateWrite = new Map<string, number>();

  /** [LEAVE-LATCH] 내가 나간(나가는 중인) 방. leaveRoom 주석 참고. */
  private leftRooms = new Set<string>();
  private hasLeft(roomId: string, userId: string): boolean {
    return this.leftRooms.has(roomId) && userId === authService.getCurrentUser()?.uid;
  }

  /** 예약만 돼 있고 아직 나가지 않은 상태·보드 업로드를 전부 버린다(모드 전환·AI 대전 종료). */
  private dropAllPending(): void {
    this.playerStateTimers.forEach(t => clearTimeout(t));
    this.playerStateTimers.clear();
    this.pendingPlayerState.clear();
    this.lastPlayerStateWrite.clear();
    this.towerUpdateTimeouts.forEach(t => clearTimeout(t));
    this.towerUpdateTimeouts.clear();
    this.pendingTowerPayload.clear();
    this.lastTowerUpdate.clear();
  }

  /**
   * 한 자리의 예약된 업로드를 버린다 — AI 담당을 내려놓을 때(AIPlayer.stop).
   * 안 버리면 3초 뒤에 깨어난 옛 담당의 값이, 그 사이 새 담당이 올린 값을 덮는다.
   */
  dropPendingFor(roomId: string, userId: string): void {
    const key = `${roomId}:${userId}`;
    const t = this.playerStateTimers.get(key);
    if (t) { clearTimeout(t); this.playerStateTimers.delete(key); }
    this.pendingPlayerState.delete(key);
    this.cancelPendingTowerUpdate(key);
  }

  /**
   * [V5-FIX-MS-8] 클라이언트가 업로드 가능한 필드만 허용.
   * isAlive 는 서버 트랜잭션(playerDefeated/leaveRoom)만 수정할 수 있음.
   */
  async updatePlayerState(
    roomId: string,
    userId: string,
    state: Partial<PlayerGameState>
  ): Promise<void> {
    // 화이트리스트 필터링
    const filtered: Partial<PlayerGameState> = {};
    for (const key of CLIENT_WRITABLE_PLAYER_FIELDS) {
      if (state[key] !== undefined) (filtered as any)[key] = state[key];
    }
    if (Object.keys(filtered).length === 0) return;
    if (this.hasLeft(roomId, userId)) return; // [LEAVE-LATCH] 나간 방에는 내 상태를 다시 올리지 않는다

    const key = `${roomId}:${userId}`;
    this.pendingPlayerState.set(key, {
      ...(this.pendingPlayerState.get(key) ?? {}),
      ...filtered,
    });

    const elapsed = Date.now() - (this.lastPlayerStateWrite.get(key) ?? 0);
    if (elapsed >= this.PLAYER_STATE_THROTTLE_MS) {
      await this.flushPlayerState(roomId, userId);
    } else if (!this.playerStateTimers.has(key)) {
      const timer = setTimeout(() => {
        this.playerStateTimers.delete(key);
        this.flushPlayerState(roomId, userId).catch(err => console.warn('[MS] throttled flushPlayerState failed:', err));
      }, this.PLAYER_STATE_THROTTLE_MS - elapsed);
      this.playerStateTimers.set(key, timer);
    }
  }

  /** 대기 중인 플레이어 상태를 즉시 업로드. 페이즈 전환 전 반드시 호출. */
  async flushPlayerState(roomId: string, userId: string): Promise<void> {
    const key = `${roomId}:${userId}`;
    const timer = this.playerStateTimers.get(key);
    if (timer) { clearTimeout(timer); this.playerStateTimers.delete(key); }

    const pending = this.pendingPlayerState.get(key);
    if (!pending || Object.keys(pending).length === 0) return;
    this.pendingPlayerState.delete(key);
    this.lastPlayerStateWrite.set(key, Date.now());

    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      const updatedPlayers = (gs.players || []).map(p =>
        p.userId === userId ? { ...p, ...pending } : p
      );
      return { ...gs, players: updatedPlayers };
    });
  }

  // ─── 타워 상세 업로드 ──────────────────────────────────────────
  // [FREE-TIER] 스로틀 500ms → 3000ms. 웨이브 중 타워 HP가 갱신될 때마다
  // 전체 보드(기술 포함 수십 KB)가 업로드·전파되던 것을 완화.
  // 정확한 상태가 필요한 시점(웨이브 종료/재접속/배틀 배치)은 flushTowerUpdate/
  // forcePushTowerDetailsFull/submitTFTPlacements가 즉시 쓰므로 게임 로직 영향 없음.
  // [FIX] 스로틀 맵 키를 `roomId:userId`로 — 예전엔 userId만이라 같은 uid가
  //   방을 옮기면 이전 방의 예약 업로드가 살아 남거나 서로의 타이머를 취소했다.
  private lastTowerUpdate: Map<string, number> = new Map();
  private towerUpdateThrottle = 3000;
  private towerUpdateTimeouts: Map<string, ReturnType<typeof setTimeout>> = new Map();
  /** 예약된 업로드가 들고 있는 보드. 나갈 때 취소하지 않고 올리려면 내용이 남아 있어야 한다. */
  private pendingTowerPayload: Map<string, TowerDetail[]> = new Map();

  private towerKey(roomId: string, userId: string): string {
    return `${roomId}:${userId}`;
  }

  /** 예약된 타워 업로드 취소(즉시 쓰기 직전에 호출). */
  private cancelPendingTowerUpdate(key: string): void {
    const t = this.towerUpdateTimeouts.get(key);
    if (t) { clearTimeout(t); this.towerUpdateTimeouts.delete(key); }
    this.pendingTowerPayload.delete(key);
  }

  /** 예약만 돼 있고 아직 안 올라간 보드를 **지금** 올린다(나가기 직전 — 인수하는 AI가 최신 보드를 받게). */
  private async flushPendingTowerUpdate(roomId: string, userId: string): Promise<void> {
    const key = this.towerKey(roomId, userId);
    const payload = this.pendingTowerPayload.get(key);
    this.cancelPendingTowerUpdate(key);
    if (!payload) return;
    await update(ref(rtdb, `towerDetails/${roomId}/${userId}`), {
      towers: this.normalizeTowerDetails(payload),
      updatedAt: this.now(),
    });
    this.lastTowerUpdate.set(key, Date.now());
  }

  /**
   * [V5-FIX-MS-7] update() 를 써서 tftPlacements 같은 sibling 필드 보존
   */
  async updatePlayerTowerDetails(
    roomId: string,
    userId: string,
    towerDetails: TowerDetail[]
  ): Promise<void> {
    if (this.hasLeft(roomId, userId)) return; // [LEAVE-LATCH]
    const now = Date.now();
    const key = this.towerKey(roomId, userId);
    const lastUpdate = this.lastTowerUpdate.get(key) || 0;
    this.cancelPendingTowerUpdate(key);

    const doUpdate = async () => {
      const tRef = ref(rtdb, `towerDetails/${roomId}/${userId}`);
      await update(tRef, {
        towers: this.normalizeTowerDetails(towerDetails),
        updatedAt: this.now(),
      });
      this.lastTowerUpdate.set(key, Date.now());
    };
    if (now - lastUpdate >= this.towerUpdateThrottle) {
      await doUpdate();
    } else {
      const timeout = setTimeout(() => {
        this.towerUpdateTimeouts.delete(key);
        this.pendingTowerPayload.delete(key);
        doUpdate().catch(err => console.warn('[MS] throttled tower update failed:', err));
      }, this.towerUpdateThrottle - (now - lastUpdate));
      this.towerUpdateTimeouts.set(key, timeout);
      this.pendingTowerPayload.set(key, towerDetails);
    }
  }

  /**
   * [V5] 배틀 결정론을 위한 타워 데이터 정규화
   *   - currentCooldown 등 런타임 필드 제거
   *   - equippedMoves를 name 기준 사전순 정렬 (Firebase key 순서 의존 제거)
   *   - undefined 제거
   *
   * ⚠ 이 화이트리스트는 **멀티 전투의 실제 입력**이다. BattlePhaseUI 는 자기 팀조차
   *   towerDetailsRef(= 여기를 통과해 RTDB 를 한 바퀴 돈 값)에서 꺼내므로,
   *   여기서 빠진 필드는 그 순간 멀티에서 존재하지 않는 것이 된다.
   *   [FIX] critChance 가 빠져 있어 크리 특성(blaze/torrent/overgrow/guts/swarm/
   *   huge-power/pure-power/hustle → ×2)이 멀티에서 통째로 죽어 있었다. lifesteal/aoeBonus 는
   *   살아 있었으므로 "특성은 되는데 크리만 안 되는" 조용한 비대칭이었다.
   *   sim/multi2/wireFidelity.sim.ts 가 이 목록의 소실 필드를 매번 전수 대조한다.
   */
  private normalizeTowerDetails(towerDetails: TowerDetail[]): TowerDetail[] {
    return (towerDetails || []).map(td => {
      const moves = Array.isArray(td.equippedMoves) ? td.equippedMoves : [];
      const sortedMoves = moves.slice().sort((a, b) =>
        (a.name || '').localeCompare(b.name || '')
      ).map((m: any) => {
        // currentCooldown 등 런타임 상태 제거
        const { currentCooldown, ...rest } = m;
        return rest;
      });
      return {
        pokemonId: td.pokemonId,
        name: td.name,
        level: td.level,
        sprite: td.sprite,
        position: td.position,
        currentHp: td.currentHp,
        maxHp: td.maxHp,
        isFainted: !!td.isFainted,
        attack: td.attack ?? 0,
        defense: td.defense ?? 0,
        specialAttack: td.specialAttack ?? 0,
        specialDefense: td.specialDefense ?? 0,
        speed: td.speed ?? 0,
        types: Array.isArray(td.types) ? td.types.slice() : [],
        equippedMoves: sortedMoves,
        lifesteal: td.lifesteal ?? 0,
        aoeBonus: td.aoeBonus ?? 0,
        critChance: td.critChance ?? BASE_CRIT_CHANCE,
        // [REJOIN-FIX] 전투에는 안 쓰이지만 재접속 복원이 특성을 되살리려면 필요하다.
        ability: td.ability ? toWireAbility(td.ability) : null,
      };
    });
  }

  async flushTowerUpdate(
    roomId: string,
    userId: string,
    towerDetails: TowerDetail[]
  ): Promise<void> {
    if (this.hasLeft(roomId, userId)) return; // [LEAVE-LATCH]
    const key = this.towerKey(roomId, userId);
    this.cancelPendingTowerUpdate(key);
    const tRef = ref(rtdb, `towerDetails/${roomId}/${userId}`);
    await update(tRef, {
      towers: this.normalizeTowerDetails(towerDetails),
      updatedAt: this.now(),
    });
    this.lastTowerUpdate.set(key, Date.now());
    console.log(`[MS] flushTowerUpdate: ${towerDetails.length} towers for ${userId}`);
  }

  /**
   * [V7-FIX-MS-15] throttle 무시 즉시 업로드 (AIPlayer.forcePushTowerDetails 대체)
   *   AIPlayer가 fbSet을 직접 호출하던 것을 공식 API로 일원화.
   *   - set이 아닌 update 사용 → tftPlacements 등 sibling 필드 보존
   *   - normalizeTowerDetails() 경유 → 결정론 정렬 + 런타임 필드 제거
   *   - 향후 Firebase Security Rules가 강화돼도 이 경로 하나만 점검하면 됨.
   */
  async forcePushTowerDetailsFull(
    roomId: string,
    userId: string,
    towerDetails: TowerDetail[]
  ): Promise<void> {
    if (this.hasLeft(roomId, userId)) return; // [LEAVE-LATCH]
    const key = this.towerKey(roomId, userId);
    this.cancelPendingTowerUpdate(key);
    const tRef = ref(rtdb, `towerDetails/${roomId}/${userId}`);
    await update(tRef, {
      towers: this.normalizeTowerDetails(towerDetails),
      updatedAt: this.now(),
    });
    this.lastTowerUpdate.set(key, Date.now());
  }

  /**
   * [V5-FIX-MS-12] 본인 UID 만 배치 업로드 가능
   */
  async submitTFTPlacements(
    roomId: string,
    userId: string,
    placements: { id: string; x: number; y: number }[]
  ): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user || user.uid !== userId) {
      // AI의 경우 userId가 ai_로 시작 — 호스트 권한으로 허용
      if (!userId.startsWith('ai_')) {
        throw new Error('Cannot submit placements for another player');
      }
    }
    const tRef = ref(rtdb, `towerDetails/${roomId}/${userId}`);
    await update(tRef, { tftPlacements: placements });
  }

  onAllTFTPlacementsUpdate(
    roomId: string,
    callback: (placements: Map<string, { id: string; x: number; y: number }[]>) => void
  ): () => void {
    const tRef = ref(rtdb, `towerDetails/${roomId}`);
    // [LEAK-FIX] onValue의 반환값(Unsubscribe)을 그대로 돌려준다. off(ref,'value',unsub)은
    //   SDK가 '원본 콜백 동일성'으로 매칭하므로 절대 해제되지 않는다(아래 모든 구독 동일).
    return onValue(tRef, (snapshot) => {
      const combined = new Map<string, { id: string; x: number; y: number }[]>();
      if (!snapshot.exists()) { callback(combined); return; }
      const data = snapshot.val();
      Object.keys(data).forEach((userId) => {
        if (data[userId] && Array.isArray(data[userId].tftPlacements)) {
          combined.set(userId, data[userId].tftPlacements);
        } else {
          combined.set(userId, []);
        }
      });
      callback(combined);
    });
  }

  async playerDefeated(roomId: string, userId: string): Promise<void> {
    // [FREE-TIER] 스로틀에 묶인 최종 lives/money를 탈락 확정 전에 반영
    await this.flushPlayerState(roomId, userId).catch(err => console.warn('[MS] flushPlayerState before defeat failed:', err));

    let placementRank = 0;
    await this.gameTransaction(roomId, (gs) => {
      if (!gs) return gs;
      const target = gs.players.find(p => p.userId === userId);
      if (!target || !target.isAlive) return gs;
      const aliveCount = gs.players.filter(p => p.isAlive).length;
      placementRank = aliveCount;
      const rankings = [...(gs.rankings || []), userId];
      const updatedPlayers = gs.players.map(p =>
        p.userId === userId
          ? { ...p, isAlive: false, placement: placementRank }
          : p
      );
      const next: MultiplayerGameState = { ...gs, players: updatedPlayers, rankings };

      // [C3-FIX] 웨이브 진행 중 어떤 플레이어가 죽으면 '살아있는 미완료자'가 사라져
      //   웨이브가 영영 안 끝나던 데드락 방지 — 사망 반영 후 남은 생존자 전원이 이미
      //   웨이브를 끝냈다면 여기서 다음 페이즈로 전환한다(markWaveCompleted와 동일 규칙).
      if (gs.currentPhase === 'wave') {
        const aliveAfter = updatedPlayers.filter(p => p.isAlive);
        if (aliveAfter.length > 0 && aliveAfter.every(p => p.waveCompleted)) {
          next.currentPhase =
            gs.currentRound > 0 && gs.currentRound % BATTLE_WAVE_INTERVAL === 0
              ? ('waiting_battle' as GamePhase)
              : ('waiting_wave' as GamePhase);
          next.phaseEndTime = this.now() + PHASE_COUNTDOWN_SECONDS * 1000;
        }
      }
      return next;
    });
    console.log(`[MS] Player ${userId} defeated at rank ${placementRank}`);
  }

  /**
   * [V5-FIX-MS-6] startBattlePhase — lastSkipPlayerId 결정론 전달
   * [V8-FIX-3-1] battleStartTime 서버 시각 기록 → 양측 tick 동기화
   */
  async startBattlePhase(roomId: string): Promise<RoundMatchup | null> {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    let resultMatchup: RoundMatchup | null = null;

    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      if (gs.currentPhase === 'battle') return gs;
      if (gs.currentPhase !== 'waiting_battle') return gs;

      const alivePlayers = gs.players.filter(p => p.isAlive);
      if (alivePlayers.length <= 1) return gs;

      const lastSkipPlayerId = gs.roundMatchups?.skipPlayerId ?? null;
      const matchups = pvpBattleService.generateMatchups(
        alivePlayers,
        gs.encounterRecord || {},
        gs.currentRound,
        lastSkipPlayerId,
      );
      resultMatchup = matchups;

      // [V6-FIX] Bye 보너스는 클라이언트가 자체 반영 (skipPlayerId 필드로 감지)
      // [V8-FIX-1-5] AI 플레이어는 클라이언트가 없으므로 서버 트랜잭션에서 부전승 보상 직접 적용
      const updatedPlayers = gs.players.map(p => {
        if (p.userId === matchups.skipPlayerId && p.userId.startsWith('ai_')) {
          return { ...p, money: (p.money ?? 0) + 50 };
        }
        return p;
      });

      // [V8-FIX-3-1] battleStartTime: 서버 시각 기록 (this.now() = Firebase 서버 시각 오프셋 적용)
      return {
        ...gs,
        players: updatedPlayers,
        currentPhase: 'battle' as GamePhase,
        roundMatchups: matchups,
        phaseEndTime: null,
        battleStartTime: this.now(),
      };
    });

    return resultMatchup;
  }

  // [SIM-EXTRACT] 보상 공식은 src/services/battleRewards.ts로 이동(동작 동일) —
  //   밸런스 시뮬 하네스와 단일 출처 공유. 이 메서드는 위임만 한다.
  private calcBattleRewards(
    player: PlayerGameState,
    isWinner: boolean,
    myRemaining: number,
    oppRemaining: number
  ): { goldDelta: number; livesDelta: number } {
    return calcBattleRewards(player, isWinner, myRemaining, oppRemaining);
  }

  /**
   * [V6-FIX] submitBattleResult — 서버 트랜잭션은 보상(rewardP1/P2)과
   * battleRecord, 중복 제출 방지만 담당. money/lives 실제 적용은 클라이언트가
   * 자체 Firebase 구독을 보고 수행 (로컬 권위).
   *
   * 탈락 처리: 클라이언트가 보상 적용 후 lives <= 0 이면 playerDefeated() 호출.
   * 여기서는 트랜잭션으로 중복만 차단.
   *
   * [REWARD-LEDGER FIX] 예전엔 여기서 끝이라 **배틀 페이즈에 접속이 끊겨 있으면 패배
   *   페널티가 통째로 증발**했다. 클라의 적용 조건이 `r.roundNumber === currentRound`
   *   라서 그 창을 놓치면 끝이고, 재접속 경로는 lastAppliedRound 를 현재 라운드로
   *   올려 한 번 더 막았다("질 것 같으면 끊어라"가 성립). sim/multi2 S11 이 실측했다.
   *   → 여기서 플레이어별 **누적 보상 원장(rewardLedger)** 을 함께 적는다. 클라는
   *   자기가 반영한 누적합(appliedReward)과의 차이만 적용하므로, 며칠을 끊겼다 와도
   *   battleResults 가 잘려 나갔어도 정확히 한 번 정산된다.
   */
  async submitBattleResult(roomId: string, result: PvPBattleResult): Promise<void> {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);

    const { committed } = await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      const existing = (gs.battleResults || []).find(
        r => r.roundNumber === result.roundNumber
          && ((r.player1Id === result.player1Id && r.player2Id === result.player2Id)
            || (r.player1Id === result.player2Id && r.player2Id === result.player1Id))
      );
      if (existing) return gs; // 중복 제출 무시
      // 배틀이 이미 끝났으면 늦은 결과다(90초 교착 처리가 먼저 넘긴 경우). 규칙도 배틀 중의 결과만 받는다.
      if (gs.currentPhase !== 'battle' || gs.currentRound !== result.roundNumber) return gs;

      const loserId = result.winnerId === result.player1Id ? result.player2Id : result.player1Id;

      // [PVP-SUB] 배틀 도중에 나간 사람의 결과는 **그 자리를 이어받은 AI**에게 붙는다.
      //   매치 기록(battleResults·roundMatchups)은 원래 id 그대로 둔다 — "이 매치가 끝났는가"를
      //   id 쌍으로 찾기 때문이다. 바꾸는 것은 보상·전적이 적용되는 자리뿐이다.
      //   (예전: 나간 사람의 죽은 자리에 붙어 사라졌다 → 대체 AI 는 그 판의 패배 라이프를 피했다.)
      const seatOf = (id: string): string => {
        const p = gs.players.find(x => x.userId === id);
        if (p && !p.isAlive && p.leftGame) {
          const sub = gs.players.find(x => x.subOf === id && x.isAlive);
          if (sub) return sub.userId;
        }
        return id;
      };
      const winnerSeat = seatOf(result.winnerId);
      const loserSeat = seatOf(loserId);
      const p1Seat = seatOf(result.player1Id);
      const p2Seat = seatOf(result.player2Id);

      const encounterRecord = pvpBattleService.updateEncounterRecord(
        gs.encounterRecord || {},
        result.player1Id, result.player2Id,
      );
      const winnerRemaining = result.winnerId === result.player1Id
        ? result.player1RemainingPokemon : result.player2RemainingPokemon;
      const loserRemaining = result.winnerId === result.player1Id
        ? result.player2RemainingPokemon : result.player1RemainingPokemon;

      let rewardP1: { gold: number; lives: number } | undefined;
      let rewardP2: { gold: number; lives: number } | undefined;

      // [V6-FIX] money/lives 는 변경하지 않고 battleRecord 만 갱신
      const updatedPlayers = gs.players.map(p => {
        const isWinner = p.userId === winnerSeat;
        const isLoser = p.userId === loserSeat;
        if (!isWinner && !isLoser) return p;
        const { goldDelta, livesDelta } = this.calcBattleRewards(
          p, isWinner,
          isWinner ? winnerRemaining : loserRemaining,
          isWinner ? loserRemaining : winnerRemaining,
        );
        if (p.userId === p1Seat) rewardP1 = { gold: goldDelta, lives: livesDelta };
        if (p.userId === p2Seat) rewardP2 = { gold: goldDelta, lives: livesDelta };
        
        // [V8-FIX-1-5] AI 플레이어 생명력/골드 직접 갱신 (클라이언트가 없으므로 서버 트랜잭션에서 처리)
        let newLives = p.lives;
        let newMoney = p.money;
        if (p.userId.startsWith('ai_')) {
          newLives = Math.max(0, (p.lives ?? 0) + livesDelta);
          newMoney = (p.money ?? 0) + goldDelta;
        }

        // [REWARD-LEDGER] 누적 원장. AI 는 위에서 이미 즉시 반영했으므로 원장을 읽는 주체가
        //   없지만(AI 클라는 재접속하지 않는다), 경로를 하나로 유지하려고 똑같이 적는다.
        const prev = p.rewardLedger ?? { gold: 0, lives: 0, round: 0 };
        const rewardLedger = {
          gold: prev.gold + goldDelta,
          lives: prev.lives + livesDelta,
          round: result.roundNumber,
        };

        return {
          ...p,
          lives: newLives,
          money: newMoney,
          rewardLedger,
          battleRecord: {
            wins: isWinner ? (p.battleRecord?.wins ?? 0) + 1 : (p.battleRecord?.wins ?? 0),
            losses: isLoser ? (p.battleRecord?.losses ?? 0) + 1 : (p.battleRecord?.losses ?? 0),
            // [NEW-3 FIX] 연속 streak: 승리 시 winStreak++/loseStreak 리셋, 패배 시 반대
            currentWinStreak: isWinner ? (p.battleRecord?.currentWinStreak ?? 0) + 1 : 0,
            currentLoseStreak: isLoser ? (p.battleRecord?.currentLoseStreak ?? 0) + 1 : 0,
          },
        };
      });

      const battleResults = [...(gs.battleResults || []), { ...result, rewardP1, rewardP2 }];
      return {
        ...gs,
        players: updatedPlayers,
        encounterRecord,
        battleResults,
      };
    });

    // [PVE-LOCAL] '멀티플레이 N승'·레이팅 업적은 사람과 겨뤄서 얻는 것 — AI 대전에서는 세지 않는다
    //   (쉬움 AI 7명을 세워 놓고 승수를 쌓을 수 있게 된다).
    if (committed && !isLocalRtdb()) {
      const currentUser = authService.getCurrentUser();
      if (currentUser && result.winnerId === currentUser.uid) {
        achievementService.onMultiWin(currentUser.rating ?? 1000);
      }
    }
  }

  async checkAllBattlesComplete(roomId: string): Promise<boolean> {
    const snap = await get(ref(rtdb, `gameStates/${roomId}`));
    if (!snap.exists()) return false;
    const gs = snap.val() as MultiplayerGameState;
    if (!gs.roundMatchups) return true;
    const current = (gs.battleResults || []).filter(r => r.roundNumber === gs.currentRound);
    return current.length >= gs.roundMatchups.matches.length;
  }

  async startWaitingWavePhase(roomId: string): Promise<void> {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    await runTransaction(gsRef, (gs: MultiplayerGameState | null) => {
      if (!gs) return gs;
      if (gs.currentPhase === 'waiting_wave') return gs;
      if (gs.currentPhase !== 'battle') return gs;
      const currentRound = gs.currentRound;
      const recentResults = (gs.battleResults || []).filter(
        r => r.roundNumber >= currentRound - 2
      );

      // [V8-FIX-1-5] AI 플레이어 탈락 판정
      // 라운드 종료 시 생명력이 0 이하인 AI가 있다면 호스트 권한(트랜잭션)으로 탈락 처리
      let rankings = [...(gs.rankings || [])];
      const alivePlayersCount = gs.players.filter(p => p.isAlive).length;
      let eliminatedThisRound = 0;

      const updatedPlayers = gs.players.map(p => {
        if (p.isAlive && p.userId.startsWith('ai_') && p.lives <= 0) {
          eliminatedThisRound++;
          rankings.push(p.userId);
          return { ...p, isAlive: false, placement: alivePlayersCount - eliminatedThisRound + 1 };
        }
        return p;
      });

      return {
        ...gs,
        players: updatedPlayers,
        rankings,
        currentPhase: 'waiting_wave' as GamePhase,
        phaseEndTime: this.now() + PHASE_COUNTDOWN_SECONDS * 1000,
        battleResults: recentResults,
      };
    });

    // [V5] 배틀 종료 → tftPlacements 정리 (다음 라운드 혼동 방지)
    // [SEC] 보안 룰상 타 유저 경로에는 쓸 수 없으므로 본인 + AI 경로만 정리.
    //   모든 클라이언트가 이 함수를 호출하므로 인간 플레이어는 각자 자신의 것을,
    //   AI 것은 먼저 도달한 클라이언트가 정리하게 됨(멱등).
    try {
      const me = authService.getCurrentUser();
      const tdRef = ref(rtdb, `towerDetails/${roomId}`);
      const snap = await get(tdRef);
      if (snap.exists()) {
        const updates: Record<string, any> = {};
        snap.forEach((child) => {
          const userId = child.key!;
          if (userId.startsWith('ai_') || userId === me?.uid) {
            updates[`${userId}/tftPlacements`] = null;
          }
        });
        if (Object.keys(updates).length > 0) {
          await update(tdRef, updates);
        }
      }
    } catch (err) {
      console.warn('[MS] tftPlacements cleanup failed:', err);
    }
  }

  async finalizeGame(roomId: string): Promise<void> {
    const snap = await get(ref(rtdb, `gameStates/${roomId}`));
    if (!snap.exists()) return;
    const gs = snap.val() as MultiplayerGameState;

    // [BUG-C3] 마지막 생존자(우승자)에게 placement:1 설정.
    // playerDefeated()로 탈락한 플레이어는 placement가 설정되지만
    // 우승자는 placement가 undefined → ELO 계산에서 틀리게 처리되던 버그 수정.
    const winner = gs.players.find(p => p.isAlive && !p.userId.startsWith('ai_'));
    if (winner && !winner.placement) {
      const gsRef = ref(rtdb, `gameStates/${roomId}`);
      await runTransaction(gsRef, (state: MultiplayerGameState | null) => {
        if (!state) return state;
        return {
          ...state,
          players: state.players.map(p =>
            p.userId === winner.userId ? { ...p, placement: 1 } : p
          ),
        };
      }).catch(err => console.warn('[MS] winner placement set failed:', err));
      // 업데이트된 상태로 재조회
      const updatedSnap = await get(ref(rtdb, `gameStates/${roomId}`));
      if (updatedSnap.exists()) {
        await this.updateRatings(updatedSnap.val() as MultiplayerGameState);
      }
    } else {
      await this.updateRatings(gs);
    }

    // [V5-FIX-MS-11] 랭킹 업데이트 후 방 상태를 finished로 표기
    await this.cleanupGame(roomId, false).catch(err => console.warn('[MS] cleanupGame failed:', err));
  }

  /**
   * [A1] updateRatings 전면 교체
   *   - AI 플레이어를 ELO 계산에서 제외 (AI 대전 승리로 레이팅 팽창 방지)
   *   - 각 플레이어의 ratingChange를 Firebase gameState.players에 기록 (모달 UI 표시용)
   *
   * [SEC-ELO] 중복 적용 방지 재설계:
   *   - finalizeGame은 각 클라이언트가 게임오버 모달을 닫을 때마다 호출됨.
   *   - 계산은 "게임 시작 시점 rating + placement"만 사용하는 순수 함수로,
   *     누가 몇 번 실행해도 동일한 결과 → gameState의 rating 필드는 절대 변경하지 않음
   *     (기존에는 rating을 덮어써서 두 번째 실행 시 변화량이 이중 적용됐음).
   *   - Firestore 보안 룰상 본인 users 문서만 쓸 수 있으므로 본인 rating만 갱신
   *     (타인 문서 쓰기는 어차피 permission-denied — 불필요한 실패 요청 제거).
   *   - ratingChange 기록은 이미 기록돼 있으면 트랜잭션 중단(1회만 기록).
   */
  private async updateRatings(gs: MultiplayerGameState): Promise<void> {
    // [PVE-LOCAL] AI 대전은 레이팅과 무관하다. Firestore 쓰기도, 변화량 기록도 하지 않는다.
    if (isLocalRtdb()) return;

    const changes = this.computeRatingChanges(gs);
    const currentUser = authService.getCurrentUser();

    // 본인 rating만 Firestore에 반영 (같은 값 재기록은 무해 — 멱등)
    const mine = currentUser ? changes.get(currentUser.uid) : undefined;
    const me = currentUser ? this.normalizePlayers(gs.players).find(p => p.userId === currentUser.uid) : undefined;
    if (mine !== undefined && me) {
      const newRating = Math.max(0, me.rating + mine);
      try {
        await this.writeMyRating(me.userId, newRating);
        this.markRatedSettled(gs.roomId, me.userId);
      } catch (err) {
        // 장부(ratedLedger)를 남겨 둔다 — 다음에 로비에 들어올 때 다시 정산한다.
        console.warn('[MS] rating update failed:', err);
      }
    } else if (currentUser) {
      // 레이팅이 걸리지 않은 판(사람이 나 하나)이었다 — 남길 장부가 없다.
      this.markRatedSettled(gs.roomId, currentUser.uid);
    }

    await this.recordRatingChanges(gs.roomId, changes);
  }

  /**
   * 내 레이팅을 서버에 쓰고, **이 세션이 들고 있는 값도 같이 고친다.**
   *
   * 레이팅은 "판을 시작할 때의 값 + 변화량"을 절대값으로 쓴다(같은 판을 몇 번 정산해도 결과가 같게).
   * 그 '시작할 때의 값'은 방에 들어갈 때 authService 의 내 레이팅에서 온다. 예전엔 그 값이 로그인 때
   * 한 번 채워진 뒤 갱신되지 않아서, 한 세션에서 두 판을 하면 둘째 판이 첫 판의 결과를 지웠다
   * (1000 → +16 → 1016, 다음 판 패배가 1000−16=984 로 기록).
   * 쓰지 못했으면 던진다 — 호출부가 장부를 남겨 다음에 다시 정산한다.
   */
  private async writeMyRating(userId: string, newRating: number): Promise<void> {
    await databaseService.updateUserRating(userId, newRating);
    if (authService.getCurrentUser()?.uid === userId) authService.noteRating(newRating);
    achievementService.onRatingUpdate(newRating);
  }

  // ─── [RATED-LEDGER] 미정산 장부 ────────────────────────────────
  // 왜·무엇을 적는지는 ratedLedger.ts 머리말 참고.

  /** 이 세션에서 이미 정산을 끝낸 판 — 장부를 다시 만들지 않는다(게임 상태 구독은 그 뒤로도 온다). */
  private settledRooms = new Set<string>();
  private ledgerSig = '';

  private markRatedSettled(roomId: string, uid: string): void {
    this.settledRooms.add(roomId);
    clearRatedLedger(uid, roomId);
  }

  /** 게임 상태가 올 때마다 — 사람 명단이나 탈락 순서가 바뀐 때만 localStorage 에 적는다. */
  private trackRatedMatch(roomId: string, gs: MultiplayerGameState): void {
    if (isLocalRtdb() || this.settledRooms.has(roomId)) return;
    const me = authService.getCurrentUser();
    if (!me) return;
    const humans = this.normalizePlayers(gs.players).filter(p => !isAIPlayerId(p.userId));
    if (humans.length < 2 || !humans.some(p => p.userId === me.uid)) return;
    const rankings = this.normalizeRankings(gs.rankings);
    const sig = `${roomId}|${me.uid}|${humans.map(h => `${h.userId}:${h.rating}`).join(',')}|${rankings.join(',')}`;
    if (sig === this.ledgerSig) return;
    this.ledgerSig = sig;
    writeRatedLedger({
      roomId, uid: me.uid,
      humans: humans.map(h => ({ userId: h.userId, rating: h.rating })),
      rankings, updatedAt: Date.now(),
    });
  }

  /** 서버에 판이 남아 있지 않을 때 — 장부만으로 내 변화량을 낸다("마지막으로 본 순서 뒤에 내가 빠졌다"). */
  private ratingFromLedger(l: RatedLedger): number | undefined {
    const rankings = l.rankings.includes(l.uid) ? l.rankings : [...l.rankings, l.uid];
    const players = l.humans.map(h => ({
      userId: h.userId, userName: '', wave: 0, lives: 0, money: 0, towers: 0,
      rating: h.rating, isAlive: !rankings.includes(h.userId),
    })) as PlayerGameState[];
    return this.computeRatingChanges({ players, rankings } as unknown as MultiplayerGameState).get(l.uid);
  }

  /** 정산하지 못한 레이팅 판이 이 기기에 남아 있는가(연결을 잡기 전에 싸게 확인). */
  hasUnsettledRatedMatch(): boolean {
    const user = authService.getCurrentUser();
    return !!user && !isLocalRtdb() && readRatedLedger(user.uid) !== null;
  }

  /**
   * 끝맺지 못한 레이팅 판을 정산한다 — 유저 대전 로비에 들어올 때 부른다.
   *
   * 대상: 탭을 닫거나 끊긴 채 돌아오지 않아 자리가 AI에게 넘어간 판, 결과 화면을 닫지 않고 나간 판.
   * 서버에 판이 남아 있으면 서버 값으로, 지워졌으면 장부로 계산한다.
   * 내 자리가 아직 살아 있고 판이 진행 중이면(= 재접속 대상) 아무것도 하지 않는다.
   *
   * @returns 반영한 변화량. 정산할 것이 없거나 지금은 못 하면 null.
   */
  async settleAbandonedMatch(): Promise<number | null> {
    if (isLocalRtdb()) return null;
    const user = authService.getCurrentUser();
    if (!user) return null;
    const led = readRatedLedger(user.uid);
    if (!led) return null;

    let change: number | undefined;
    let onServer = false;
    try {
      const snap = await get(ref(rtdb, `gameStates/${led.roomId}`));
      if (snap.exists()) {
        const gs = snap.val() as MultiplayerGameState;
        const players = this.normalizePlayers(gs.players);
        const me = players.find(p => p.userId === user.uid);
        if (me) {
          const otherAliveHumans = players.some(p => p.userId !== user.uid && p.isAlive && !isAIPlayerId(p.userId));
          if (me.isAlive && otherAliveHumans) return null;
          change = this.computeRatingChanges(gs).get(user.uid);
          onServer = true;
        }
      }
    } catch (err) {
      console.warn('[MS] settleAbandonedMatch: read failed — 다음에 다시 시도', err);
      return null;
    }
    if (!onServer) change = this.ratingFromLedger(led);
    if (change === undefined) {
      this.markRatedSettled(led.roomId, user.uid);
      return null;
    }
    // 그 사이 다른 경로(나가기 정산이 뒤늦게 끝난 경우 등)가 이 판을 이미 정산했으면 장부가 지워져 있다.
    if (readRatedLedger(user.uid)?.roomId !== led.roomId) return null;

    // 기준은 **지금의 내 레이팅**이다(그 판을 시작할 때의 값이 아니다).
    //   밀린 판은 며칠 전 것일 수 있고, 그 사이 다른 판으로 점수가 달라졌을 수 있다. 옛 시작값에 더하면
    //   그 사이의 변화가 통째로 지워진다(지금 1100 인데 장부 시작값 1000 −16 → 984). 변화량만 지금 값에 얹는다.
    //   방금 끝난 판이면 지금 값 = 시작값이라 결과가 같다.
    const current = authService.getCurrentUser();
    if (!current || current.uid !== user.uid) return null;
    const newRating = Math.max(0, current.rating + change);
    try {
      await this.writeMyRating(user.uid, newRating);
    } catch (err) {
      console.warn('[MS] settleAbandonedMatch: rating write failed — 장부를 남겨 둔다', err);
      return null;
    }
    this.markRatedSettled(led.roomId, user.uid);
    if (onServer) await this.recordRatingChanges(led.roomId, new Map([[user.uid, change]]), user.uid);
    console.log(`[MS] Settled abandoned rated match ${led.roomId}: ${change >= 0 ? '+' : ''}${change} (${onServer ? 'server' : 'ledger'})`);
    return change;
  }

  /**
   * 치르던 판이 서버에서 사라졌을 때(화면이 게임 상태 null 을 받았을 때) 부른다.
   *
   * 예전엔 아무 일도 하지 않았다. 화면은 멈췄고, 장부만 남아 다음 로비 진입 때 "내가 마지막에 빠졌다"로
   * 계산돼 **남아 있던 사람들이 패배로 정산됐다.** 장부의 그 계산은 '내가 사라졌을 때'를 위한 것이다 —
   * 내가 보고 있는 동안 판이 사라졌다면 진 것이 아니다.
   *
   * @returns
   *   'alive'   다시 읽어 보니 판이 있다(또는 내가 나가는 중이다) — 할 일 없음
   *   'decided' 내 순위가 이미 정해져 있었다(내가 탈락했거나, 다른 사람이 모두 탈락했다) — 장부대로 정산했다
   *   'void'    승부가 나기 전이다 — 정산하지 않는다(장부를 지운다)
   */
  async settleVanishedMatch(roomId: string): Promise<'alive' | 'decided' | 'void'> {
    const user = authService.getCurrentUser();
    if (!user || isLocalRtdb() || this.hasLeft(roomId, user.uid)) return 'alive';
    const snap = await get(ref(rtdb, `gameStates/${roomId}`));
    if (snap.exists() || this.hasLeft(roomId, user.uid)) return 'alive';
    const led = readRatedLedger(user.uid);
    if (!led || led.roomId !== roomId) return this.settledRooms.has(roomId) ? 'decided' : 'void';
    const decided = led.rankings.includes(user.uid)
      || led.humans.every(h => h.userId === user.uid || led.rankings.includes(h.userId));
    if (decided) {
      await this.settleAbandonedMatch();
      return 'decided';
    }
    console.warn(`[MS] Match ${roomId} vanished before it was decided — not rated`);
    this.markRatedSettled(roomId, user.uid);
    return 'void';
  }

  private normalizeRankings(raw: unknown): string[] {
    if (!raw) return [];
    return (Array.isArray(raw) ? raw : Object.values(raw as Record<string, string>)).filter(Boolean) as string[];
  }

  /**
   * 사람끼리의 ELO 변화량. **게임 시작 시점 rating + 탈락 순서**만 쓰는 순수 함수라
   * 누가 몇 번을 계산해도 같은 값이 나온다(= 이중 적용이 구조적으로 불가능하다).
   *
   * 순위는 placement 숫자가 아니라 **탈락 순서(rankings)** 로 본다.
   *   [PVP-SUB] 누가 나가면 그 자리를 AI가 이어받아 "살아 있는 인원"이 줄지 않는다.
   *   그래서 나간 사람과 그 뒤에 탈락한 사람의 placement 숫자가 같아질 수 있고(둘 다 3위),
   *   숫자로 비교하면 서로에게 진 것으로 계산돼 양쪽 다 깎인다. 탈락 순서는 겹치지 않는다.
   *
   * 이미 빠진 사람(탈락·이탈)의 값은 게임이 끝나기 전에도 확정이다 — 그 뒤에 누가 떨어지든
   * "나보다 먼저 나간 사람에겐 이기고, 그때 살아 있던 사람에겐 진다"는 관계가 바뀌지 않는다.
   * 그래서 나가는 순간 본인 것을 바로 정산할 수 있다(settleExitRating).
   *
   * AI(대체 AI 포함)는 계산에서 빠진다.
   */
  computeRatingChanges(gs: MultiplayerGameState): Map<string, number> {
    const players = this.normalizePlayers(gs.players);
    const humans = players.filter(p => !isAIPlayerId(p.userId));
    const order = new Map<string, number>();
    this.normalizeRankings(gs.rankings).forEach((id, i) => { if (!order.has(id)) order.set(id, i); });
    // 늦게 떨어질수록 큰 값, 끝까지 살아남으면 가장 큰 값.
    const rank = (p: PlayerGameState): number =>
      order.has(p.userId) ? order.get(p.userId)! : p.isAlive ? Number.POSITIVE_INFINITY : -1;

    const out = new Map<string, number>();
    if (humans.length < 2) return out;
    for (const player of humans) {
      let change = 0;
      for (const opp of humans) {
        if (opp === player) continue;
        const expected = 1 / (1 + Math.pow(10, (opp.rating - player.rating) / 400));
        const a = rank(player);
        const b = rank(opp);
        // 순서가 같으면(둘 다 생존 등) 예전 규칙대로 placement 숫자로 가른다.
        const won = a !== b
          ? a > b
          : (player.placement ?? humans.length) < (opp.placement ?? humans.length);
        change += Math.round(32 * ((won ? 1 : 0) - expected));
      }
      out.set(player.userId, change);
    }
    return out;
  }

  /**
   * 결과 화면에 보여 줄 변화량 — **끝난 판에서만** 부른다.
   *
   * 서버에 적힌 값(ratingChange)이 있으면 그것을, 없으면 같은 순수 함수로 지금 계산한 값을 준다.
   * 변화량은 각자가 결과 창을 닫을 때(finalizeGame) 비로소 적히기 때문에, 창이 떠 있는 동안에는
   * 아직 닫지 않은 사람의 칸이 비어 있었다 — 특히 상대가 먼저 나가 혼자 남은 사람은 자기 칸이
   * 끝까지 "—"였다(값은 닫을 때 맞게 정산됐다). 판이 끝났으면 계산값이 곧 기록될 값이다.
   */
  ratingChangesForDisplay(players: PlayerGameState[], rankings: string[]): Map<string, number> {
    const out = new Map<string, number>();
    if (isLocalRtdb()) return out; // AI 대전은 레이팅이 없다
    const computed = this.computeRatingChanges({ players, rankings } as MultiplayerGameState);
    for (const p of this.normalizePlayers(players)) {
      if (isAIPlayerId(p.userId)) continue;
      const v = p.ratingChange ?? computed.get(p.userId);
      if (v !== undefined && v !== null) out.set(p.userId, v);
    }
    return out;
  }

  /** 변화량을 gameStates 에 적는다(결과 화면 표시용). 이미 적힌 사람은 건드리지 않는다. rating 필드는 절대 안 바꾼다. */
  private async recordRatingChanges(roomId: string, changes: Map<string, number>, only?: string): Promise<void> {
    if (changes.size === 0) return;
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    await runTransaction(gsRef, (state: MultiplayerGameState | null) => {
      if (!state) return state;
      let touched = false;
      const updatedPlayers = this.normalizePlayers(state.players).map(p => {
        if (only && p.userId !== only) return p;
        const c = changes.get(p.userId);
        if (c === undefined || (p.ratingChange !== undefined && p.ratingChange !== null)) return p;
        touched = true;
        return { ...p, ratingChange: c };
      });
      if (!touched) return undefined; // 트랜잭션 중단(no-op)
      return { ...state, players: updatedPlayers };
    }).catch(err => console.warn('[MS] gameState ratingChange write failed:', err));
  }

  /**
   * [PVP-SUB] 게임이 끝나기 전에 빠지는 사람의 레이팅 정산.
   * 레이팅은 본인만 쓸 수 있고(Firestore 규칙), 예전엔 결과 화면을 닫을 때만 썼다 —
   * 그래서 **중간에 나가면 레이팅이 안 깎였다.** 나가는 순간 본인이 직접 쓴다.
   * 아직 살아 있는 사람은 값이 확정되지 않았으므로 건드리지 않는다.
   */
  private async settleExitRating(roomId: string, userId: string): Promise<void> {
    if (isLocalRtdb()) return;
    const snap = await get(ref(rtdb, `gameStates/${roomId}`));
    if (!snap.exists()) return;
    const gs = snap.val() as MultiplayerGameState;
    const players = this.normalizePlayers(gs.players);
    const me = players.find(p => p.userId === userId);
    if (!me) return;
    // 살아 있으면 보통은 값이 확정되지 않았다. 단 **살아 있는 사람이 나뿐**이면(남은 건 AI뿐) 확정이다 —
    // 다른 사람은 전부 나보다 먼저 빠졌고, 그 뒤로 AI가 어떻게 되든 사람끼리의 순서는 바뀌지 않는다.
    // (예전: 마지막 사람이 AI만 남기고 나가면 방 삭제 경로를 타면서 받아야 할 상승분을 못 받았다.)
    const otherAliveHumans = players.some(p => p.userId !== userId && p.isAlive && !isAIPlayerId(p.userId));
    if (me.isAlive && otherAliveHumans) return;
    const changes = this.computeRatingChanges(gs);
    const mine = changes.get(userId);
    if (mine === undefined) { this.markRatedSettled(roomId, userId); return; }
    try {
      const newRating = Math.max(0, me.rating + mine);
      await this.writeMyRating(userId, newRating);
      this.markRatedSettled(roomId, userId);
    } catch (err) {
      console.warn('[MS] exit rating update failed:', err);
    }
    await this.recordRatingChanges(roomId, changes, userId);
  }

  // ─── 재접속 상태 복원 ───────────────────────────────────────────
  async getPlayerStateForRejoin(roomId: string, userId: string): Promise<{
    lives: number;
    money: number;
    wave: number;
    towerDetails: TowerDetail[];
    isAlive: boolean;
    /** 이번 라운드 웨이브를 이미 끝냈는가(자리를 이어받는 AI가 같은 웨이브를 두 번 치르지 않게). */
    waveCompleted: boolean;
    currentRound: number;
    currentPhase: GamePhase;
    /** [REWARD-LEDGER] 서버가 확정한 누적 보상 / 이 클라가 이미 반영한 누적 보상. */
    rewardLedger: { gold: number; lives: number; round: number };
    appliedReward: { gold: number; lives: number };
  } | null> {
    try {
      const [gsSnap, tdSnap] = await Promise.all([
        get(ref(rtdb, `gameStates/${roomId}`)),
        get(ref(rtdb, `towerDetails/${roomId}/${userId}`)),
      ]);
      if (!gsSnap.exists()) return null;

      const gs = gsSnap.val() as MultiplayerGameState;
      const playerState = gs.players.find(p => p.userId === userId);
      if (!playerState) return null;

      const towerDetails: TowerDetail[] = tdSnap.exists()
        ? (tdSnap.val().towers || [])
        : [];

      return {
        lives: playerState.lives,
        money: playerState.money,
        wave: playerState.wave,
        towerDetails,
        isAlive: playerState.isAlive,
        waveCompleted: !!playerState.waveCompleted,
        currentRound: gs.currentRound,
        currentPhase: gs.currentPhase,
        rewardLedger: playerState.rewardLedger ?? { gold: 0, lives: 0, round: 0 },
        appliedReward: playerState.appliedReward ?? { gold: 0, lives: 0 },
      };
    } catch (err) {
      console.error('[MS] getPlayerStateForRejoin error:', err);
      return null;
    }
  }

  // ─── 구독 메서드들 ─────────────────────────────────────────────
  /**
   * 대기 중인 방 목록 **1회 조회**. status==='waiting' 방만 서버측 쿼리로 가져온다
   * (playing/finished 방의 변경이 로비로 흘러오던 다운로드 낭비 제거. `rooms .indexOn` 전제)
   *
   * [FREE-TIER] 예전엔 `onValue` 실시간 구독이었다. 그러면 **방 목록만 구경하는 사람도**
   * 화면에 머무는 내내 동시 연결 슬롯을 하나씩 물고 있어서, 무료 100개가 정작 게임 중인
   * 사람에게 안 돌아갔다. 목록은 갱신이 몇 초 늦어도 무해하므로 단발 조회 + 수동 새로고침으로 바꿨다.
   */
  async fetchWaitingRooms(): Promise<Room[]> {
    const waitingQuery = query(ref(rtdb, 'rooms'), orderByChild('status'), equalTo('waiting'));
    const snapshot = await get(waitingQuery);
    if (!snapshot.exists()) return [];
    const rooms: Room[] = [];
    const now = Date.now();
    snapshot.forEach((child) => {
      const room = child.val() as Room;
      if (now - room.createdAt <= ROOM_EXPIRY_TIME) rooms.push(room);
    });
    return rooms;
  }

  /**
   * 대기 방 목록 실시간 구독.
   * **앱 로비는 더 이상 쓰지 않는다**(fetchWaitingRooms 단발 조회로 대체 — 위 주석 참고).
   * 2인 프로토콜 하네스(`sim/multi2/`)가 "로비에 앉아 있는 클라이언트"를 재현하는 데 쓰므로 남겨 둔다.
   */
  onRoomsUpdate(callback: (rooms: Room[]) => void): () => void {
    const waitingQuery = query(ref(rtdb, 'rooms'), orderByChild('status'), equalTo('waiting'));
    return onValue(waitingQuery, (snapshot) => {
      if (!snapshot.exists()) { callback([]); return; }
      const rooms: Room[] = [];
      const now = Date.now();
      snapshot.forEach((child) => {
        const room = child.val() as Room;
        if (now - room.createdAt <= ROOM_EXPIRY_TIME) rooms.push(room);
      });
      callback(rooms);
    });
  }

  onRoomUpdate(roomId: string, callback: (room: Room | null) => void): () => void {
    const roomRef = ref(rtdb, `rooms/${roomId}`);
    return onValue(roomRef, (snapshot) => {
      if (!snapshot.exists()) { callback(null); return; }
      const room = snapshot.val() as Room;
      if (Date.now() - room.createdAt > ROOM_EXPIRY_TIME) {
        this.deleteRoom(roomId).catch(() => {});
        callback(null);
        return;
      }
      callback(room);
    });
  }

  // [V5-FIX-MS-10] players 정규화
  private normalizePlayers(raw: any): PlayerGameState[] {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter(Boolean);
    return Object.values(raw).filter(Boolean) as PlayerGameState[];
  }

  onGameStateUpdate(roomId: string, callback: (players: PlayerGameState[], rankings: string[]) => void): () => void {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    return onValue(gsRef, (snapshot) => {
      if (!snapshot.exists()) { callback([], []); return; }
      const gs = snapshot.val();
      // rankings(탈락 순서)도 같이 준다 — 결과 화면이 변화량을 미리 계산하는 데 쓴다(ratingChangesForDisplay).
      callback(this.normalizePlayers(gs.players), this.normalizeRankings(gs.rankings));
    });
  }

  onGameStateUpdateWithPhase(
    roomId: string,
    callback: (state: MultiplayerGameState | null) => void
  ): () => void {
    const gsRef = ref(rtdb, `gameStates/${roomId}`);
    return onValue(gsRef, (snapshot) => {
      if (!snapshot.exists()) { callback(null); return; }
      const gs = snapshot.val() as MultiplayerGameState;
      // [V5-FIX-MS-10] players / battleResults / rankings 정규화
      const normalized: MultiplayerGameState = {
        ...gs,
        players: this.normalizePlayers(gs.players),
        battleResults: Array.isArray(gs.battleResults)
          ? gs.battleResults
          : gs.battleResults ? Object.values(gs.battleResults) as PvPBattleResult[] : [],
        rankings: Array.isArray(gs.rankings) ? gs.rankings : (gs.rankings ? Object.values(gs.rankings) as string[] : []),
      };
      this.trackRatedMatch(roomId, normalized); // [RATED-LEDGER]
      callback(normalized);
    });
  }

  onMatchupUpdate(
    roomId: string,
    callback: (matchups: RoundMatchup | null) => void
  ): () => void {
    const matchupRef = ref(rtdb, `gameStates/${roomId}/roundMatchups`);
    return onValue(matchupRef, (snapshot) => {
      callback(snapshot.exists() ? snapshot.val() : null);
    });
  }

  onTowerDetailsUpdate(
    roomId: string,
    userId: string,
    callback: (towers: TowerDetail[]) => void
  ): () => void {
    const tRef = ref(rtdb, `towerDetails/${roomId}/${userId}`);
    return onValue(tRef, (snapshot) => {
      if (!snapshot.exists()) { callback([]); return; }
      const data = snapshot.val();
      callback(Array.isArray(data.towers) ? data.towers : []);
    });
  }

  onAllTowerDetailsUpdate(
    roomId: string,
    callback: (allTowers: Map<string, TowerDetail[]>) => void
  ): () => void {
    const tRef = ref(rtdb, `towerDetails/${roomId}`);
    return onValue(tRef, (snapshot) => {
      const combined = new Map<string, TowerDetail[]>();
      if (snapshot.exists()) {
        snapshot.forEach((child) => {
          const userId = child.key!;
          const data = child.val();
          if (data && Array.isArray(data.towers)) combined.set(userId, data.towers);
        });
      }
      callback(combined);
    });
  }

  async getAllTowerDetailsOnce(roomId: string): Promise<Map<string, TowerDetail[]>> {
    const snap = await get(ref(rtdb, `towerDetails/${roomId}`));
    const combined = new Map<string, TowerDetail[]>();
    if (snap.exists()) {
      snap.forEach((child) => {
        const userId = child.key!;
        const data = child.val();
        if (data && Array.isArray(data.towers) && data.towers.length > 0) {
          combined.set(userId, data.towers);
        }
      });
    }
    return combined;
  }

  async getRoom(roomId: string): Promise<Room | null> {
    const snap = await get(ref(rtdb, `rooms/${roomId}`));
    return snap.exists() ? (snap.val() as Room) : null;
  }

  /**
   * [C4-FIX] 프레즌스(접속) 상태 구독. 생존 클라이언트가 장기 연결끊김 플레이어를 몰수(forfeit)해
   *   게임이 3h TTL까지 멈추지 않게 하는 워치독의 입력. { [userId]: {online, ...} } 형태.
   */
  onPresenceUpdate(
    roomId: string,
    callback: (presence: Record<string, { online: boolean; joinedAt?: number; lastSeen?: number }>) => void
  ): () => void {
    const pRef = ref(rtdb, `presence/${roomId}`);
    return onValue(pRef, (snap) => {
      callback(snap.exists() ? snap.val() : {});
    });
  }

  getCurrentRoomId(): string | null {
    // [PVE-LOCAL] 로컬 모드에서는 localStorage 를 보지 않는다 — 거기 있는 건 유저 대전 방이다.
    if (isLocalRtdb()) return this.currentRoomId;
    // 매 프레임 불린다(GameManager) — 저장소가 막힌 브라우저에서 throw 하면 게임 루프가 통째로 선다.
    if (!this.currentRoomId) {
      try { this.currentRoomId = localStorage.getItem('currentRoomId'); } catch { /* 저장소 차단 — 메모리 값만 */ }
    }
    return this.currentRoomId;
  }

  private setCurrentRoom(roomId: string): void {
    this.currentRoomId = roomId;
    // [LEAVE-LATCH] 방에 (다시) 들어왔으면 '나가는 중' 걸쇠를 푼다. 풀지 않으면 대기방에서 나갔다가
    //   같은 방에 재입장한 사람의 상태·보드 업로드가 그 판 내내 전부 버려졌다(빈 보드로 매 배틀 패배).
    this.leftRooms.delete(roomId);
    // [PVE-LOCAL] AI 대전 방은 메모리에만 적는다. 새로고침하면 인메모리 세계가 사라지는데
    //   localStorage 에 방 id 가 남아 있으면 "진행 중인 멀티 게임"으로 오인해 진짜 서버에 재접속을 시도한다.
    //   프레즌스도 걸지 않는다(지켜볼 상대가 없다).
    if (isLocalRtdb()) return;
    try { localStorage.setItem('currentRoomId', roomId); } catch { /* 저장소 차단 — 새로고침 재접속만 못 한다 */ }
    // [V5] presence 등록 — 브라우저 종료 시 자동으로 isAlive=false 가 아니라
    // presence 노드에만 기록. 실제 isAlive는 leaveRoom/탈락 로직이 담당.
    const user = authService.getCurrentUser();
    if (user && this.presenceCleanup) { this.presenceCleanup(); this.presenceCleanup = null; }
    if (user) {
      // [FIX] offline 페이로드를 넘기지 않는다 — registerPresence의 기본값이
      //   `{ online: false, lastSeen: serverTimestamp() }`라 서버가 '끊긴 시각'을 채운다.
      //   예전엔 여기서 Date.now()를 넣어, 등록(=입장) 시각이 lastSeen으로 박혀 있었다.
      this.presenceCleanup = registerPresence(
        `presence/${roomId}/${user.uid}`,
        { online: true, joinedAt: Date.now() },
      );
    }
  }

  /** presence 훅 해제(멱등). 방 삭제 전에 먼저 불러야 고아 노드가 되살아나지 않는다. */
  private releasePresence(): void {
    if (this.presenceCleanup) { this.presenceCleanup(); this.presenceCleanup = null; }
  }

  clearCurrentRoom(): void {
    if (isLocalRtdb()) {
      // [PVE-LOCAL] AI 대전을 벗어난다 — 세계를 비우고 진짜 저장소로 되돌린다.
      //   localStorage 의 currentRoomId 는 건드리지 않는다(있다면 유저 대전 재접속용이다).
      //   남아 있는 스로틀 타이머(나와 AI들의 3초 묶음 업로드)는 여기서 끈다 — 살아 있으면
      //   저장소가 바뀐 뒤에 깨어나 진짜 서버로 쓰려고 한다(rtdbDriver 의 가드가 마지막 방어선).
      //   순서: **AI 를 먼저 세우고** 저장소를 되돌린다. 반대로 하면 아직 돌고 있는 AI 가
      //   되돌아간 저장소에 로컬 방 경로로 쓰려다 가드에 걸려 unhandled rejection 을 낸다.
      try { this.aiStopper?.(); } catch { /* ignore */ }
      this.dropAllPending();
      this.currentRoomId = null;
      exitLocalRtdb();
      return;
    }
    this.currentRoomId = null;
    try { localStorage.removeItem('currentRoomId'); } catch { /* 저장소 차단 */ }
    this.releasePresence();
    // 화면은 이미 내려갔는데 방에 묶여 있어 보류됐던 연결 반납을 여기서 마무리.
    this.maybeReleaseConnection();
  }

  getRoomRemainingTime(room: Room): number {
    return Math.max(0, ROOM_EXPIRY_TIME - (Date.now() - room.createdAt));
  }

  isRoomExpired(room: Room): boolean {
    return Date.now() - room.createdAt > ROOM_EXPIRY_TIME;
  }
}

export const multiplayerService = new MultiplayerService();