// src/services/DatabaseService.ts
// [FREE-TIER] Firestore 쿼터 절감을 위한 데이터 정리 로직 추가
//   - hallOfFame: 맵당 최대 50개 유지, 30일 이상 된 항목 삭제
//   - 정리는 게임 클리어 후 20% 확률로 실행 (쿼터 낭비 방지)
import {
  doc, setDoc, getDoc, collection, query, where, orderBy,
  limit, getDocs, addDoc, updateDoc, deleteDoc, writeBatch,
  getCountFromServer,
} from 'firebase/firestore';
import { db } from '../config/firebase';
import { HallOfFameEntry, LeaderboardEntry } from '../types/multiplayer';
import { Achievement } from '../types/game';
import { authService } from './AuthService';
import { quotaGuard, QuotaBlockedError } from './QuotaGuard';
import { walletService, Wallet } from './WalletService';
import { cosmeticsService } from './CosmeticsService';

// [FREE-TIER] 무료 플랜 데이터 보존 한도
const HALL_OF_FAME_MAX_AGE_DAYS = 60;  // 이 일수보다 오래된 자신의 기록은 삭제 후보

// [FREE-TIER] "내 순위" 집계 스캔 상한. getCountFromServer는 인덱스 항목 1000개당 1 read라
//   500이면 사실상 1 read. 이보다 뒤 순위는 "500+"로 표시된다.
const RANK_SCAN_LIMIT = 500;

// [FREE-TIER] 랭킹 목록 기본 조회 개수. 문서 1개 = 1 read라 곧 쿼터다.
//   예전엔 100을 받아 10개씩 보여줬다(= 캐시 미스 1회당 100 read, 6개 탭이면 600).
//   50이면 5페이지 — 사다리로 충분하면서 읽기를 절반으로 줄인다.
export const RANKING_FETCH_LIMIT = 50;

// ─── AP 랭킹 엔트리 타입 ──────────────────────────────────────────────────────
export interface APRankingEntry {
  userId: string;
  userName: string | null;
  totalAP: number;
  achievementCount: number; // 달성 횟수 합산
  updatedAt: number;
}

class DatabaseService {

  // [FREE-TIER] 전역 랭킹/전당 조회 결과 캐시.
  //   메모리 + localStorage 2계층, TTL 10분 — 새로고침/재방문에도 Firestore read 0.
  //   읽기 전용·표시용 데이터라 10분 stale은 게임 로직/멀티 통신과 무관하며,
  //   내 기록 갱신 시 invalidateCache()로 해당 키를 즉시 무효화해 체감 지연을 줄임.
  //   빈 결과([])는 실패/오프라인일 수 있어 60초만 캐시하고 localStorage엔 남기지 않음.
  private _readCache = new Map<string, { data: unknown; ts: number; ttl: number }>();
  private readonly READ_CACHE_TTL = 10 * 60_000;
  private readonly EMPTY_CACHE_TTL = 60_000;
  private readonly LS_CACHE_PREFIX = 'ptd-fscache:';


  private async cachedRead<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const hit = this._readCache.get(key);
    if (hit && Date.now() - hit.ts < hit.ttl) {
      return hit.data as T;
    }
    // localStorage 계층 (세션/새로고침 간 유지)
    let staleFromLs: { data: T; ts: number } | null = null;
    try {
      const raw = localStorage.getItem(this.LS_CACHE_PREFIX + key);
      if (raw) {
        const entry = JSON.parse(raw) as { data: T; ts: number };
        if (Date.now() - entry.ts < this.READ_CACHE_TTL) {
          this._readCache.set(key, { ...entry, ttl: this.READ_CACHE_TTL });
          return entry.data;
        }
        staleFromLs = entry;             // 만료됐지만 차단 시 폴백용으로 들고 있는다
        localStorage.removeItem(this.LS_CACHE_PREFIX + key);
      }
    } catch { /* ignore */ }

    // [FREE-TIER] 쿼터가 소진된 상태면 요청 자체를 보내지 않는다.
    //   만료된 캐시라도 있으면 그걸 보여주는 편이 빈 화면보다 낫다.
    if (quotaGuard.isTripped()) {
      if (hit) return hit.data as T;
      if (staleFromLs) return staleFromLs.data;
      throw new QuotaBlockedError();
    }

    let data: T;
    try {
      data = await loader();
      quotaGuard.reportSuccess();
    } catch (err) {
      quotaGuard.report(err);
      throw err;                          // 실패는 캐시하지 않는다
    }

    // [FIX] "결과 없음"은 오래 캐시하지 않는다.
    //   getMy*Rank는 내 기록 문서가 없으면 null(=미등록)을 준다. 예전엔 null이 배열이 아니라서
    //   일반 값으로 취급돼 10분 + localStorage에 박혔고, 방금 첫 기록을 세운 유저가 리더보드엔
    //   자기 이름이 보이는데 "내 순위"만 계속 미등록으로 남았다. []와 같은 부류로 묶는다.
    const isEmpty = data == null || (Array.isArray(data) && data.length === 0);
    this._readCache.set(key, {
      data, ts: Date.now(),
      ttl: isEmpty ? this.EMPTY_CACHE_TTL : this.READ_CACHE_TTL,
    });
    if (!isEmpty) {
      try {
        localStorage.setItem(this.LS_CACHE_PREFIX + key, JSON.stringify({ data, ts: Date.now() }));
      } catch { /* quota 초과 등 — 무시 */ }
    }
    return data;
  }

  /**
   * [FREE-TIER] Firestore 쓰기를 시도해도 되는 상태인지.
   * 오프라인 세션이거나 무료 쿼터가 소진된 상태면 요청을 아예 만들지 않는다.
   */
  private canWrite(): boolean {
    return !authService.isOfflineMode() && !quotaGuard.isTripped();
  }

  /**
   * 쓰기 결과를 회로차단기에 보고하는 래퍼.
   * 성공하면 차단을 풀고, resource-exhausted면 차단을 내린다. 에러는 그대로 전파.
   */
  private async runWrite<T>(fn: () => Promise<T>): Promise<T> {
    try {
      const r = await fn();
      quotaGuard.reportSuccess();
      return r;
    } catch (err) {
      quotaGuard.report(err);
      throw err;
    }
  }

  /**
   * [FREE-TIER] "내 순위" 캐시 키. 예전엔 getMy*Rank 6종이 전부 캐시 미대상이라
   * 랭킹 탭을 전환할 때마다 매번 getDoc 1 + 집계 1 = 2 read가
   * 그대로 나갔다. 내 기록을 쓰면 invalidateCache('myRank:')로 즉시 무효화된다.
   * uid를 키에 포함 — 같은 브라우저에서 계정을 바꿔도 남의 순위가 보이지 않도록.
   */
  private myRankKey(board: string): string | null {
    const uid = authService.getCurrentUser()?.uid;
    return uid ? `myRank:${board}:${uid}` : null;
  }

  /** 내 기록 쓰기 직후 관련 랭킹 캐시 무효화 (키 prefix 매칭). */
  private invalidateCache(...prefixes: string[]): void {
    for (const key of Array.from(this._readCache.keys())) {
      if (prefixes.some(p => key.startsWith(p))) this._readCache.delete(key);
    }
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(this.LS_CACHE_PREFIX)) continue;
        const bare = k.slice(this.LS_CACHE_PREFIX.length);
        if (prefixes.some(p => bare.startsWith(p))) localStorage.removeItem(k);
      }
    } catch { /* ignore */ }
  }

  // ─── [FREE-TIER] 중복 쓰기 방지: 마지막으로 서버에 기록한 값 기억 ──────────────
  // 예전엔 이 상태가 인스턴스 필드(메모리)에만 있어 새로고침/새 탭마다 리셋됐고,
  // 값이 그대로여도 같은 문서를 다시 썼다. localStorage로 올려 세션 간에도 유지한다.
  // 키에 uid를 포함해 같은 브라우저에서 계정을 바꿔도 서로 섞이지 않는다.
  private static readonly SYNC_LS_PREFIX = 'ptd-sync:';
  private _syncMem = new Map<string, string>();

  private syncKey(scope: string): string | null {
    const uid = authService.getCurrentUser()?.uid;
    return uid ? `${scope}:${uid}` : null;
  }

  /** 이미 같은 값을 기록했으면 true (쓰기 스킵). */
  private alreadySynced(scope: string, value: string): boolean {
    const key = this.syncKey(scope);
    if (!key) return false;
    const mem = this._syncMem.get(key);
    if (mem !== undefined) return mem === value;
    try {
      const stored = localStorage.getItem(DatabaseService.SYNC_LS_PREFIX + key);
      if (stored !== null) this._syncMem.set(key, stored);
      return stored === value;
    } catch {
      return false;
    }
  }

  /** 쓰기 성공 후 호출. 다음 호출부터 동일 값은 스킵된다. */
  private markSynced(scope: string, value: string): void {
    const key = this.syncKey(scope);
    if (!key) return;
    this._syncMem.set(key, value);
    try { localStorage.setItem(DatabaseService.SYNC_LS_PREFIX + key, value); } catch { /* ignore */ }
  }

  /**
   * [FIX-QUOTA] "내 순위" 계산 공통 헬퍼 — 집계 카운트 쿼리 사용.
   * 기존 getDocs().size는 문서를 최대 500개 실제 다운로드(=최대 500 read)했지만,
   * getCountFromServer는 인덱스 항목 1000개당 1 read로 집계만 받아온다.
   */
  private async countPlusOne(q: ReturnType<typeof query>): Promise<number> {
    const agg = await getCountFromServer(q);
    return agg.data().count + 1;
  }

  async addHallOfFameEntry(
    mapId: string,
    mapName: string,
    wave: number,
    pokemonUsed: string[],
    clearTime: number
  ): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return; // [FREE-TIER] 오프라인/쿼터소진 시 Firestore 쓰기 안 함

    const entry: Omit<HallOfFameEntry, 'id'> = {
      userId: user.uid,
      userName: user.displayName,
      mapId,
      mapName,
      wave,
      pokemonUsed,
      clearTime,
      timestamp: Date.now(),
    };
    await this.runWrite(() => addDoc(collection(db, 'hallOfFame'), entry));
    this.invalidateCache('hof:', 'myHof:');

    // [FREE-TIER] 20% 확률로 오래된 기록 정리 (매번 실행 시 Firestore 쿼터 낭비)
    if (Math.random() < 0.2) {
      this.cleanupOldHallOfFame(mapId).catch(() => {});
    }
  }

  /**
   * [FREE-TIER] 현재 유저의 오래된/초과된 전당 기록을 삭제하여 Firestore 용량/쿼터 절감.
   *
   * ★ Firestore 보안 룰: delete는 resource.data.userId == request.auth.uid 만 허용.
   *   → 반드시 자신의 기록만 쿼리·삭제해야 함. 타 유저 항목 삭제 시도 시 permission-denied.
   *
   * 보존 정책:
   *   - clearTime 기준 상위(빠른) 10개는 날짜에 관계없이 영구 보존
   *   - 11위 이하이면서 60일이 지난 기록만 삭제 대상
   *   - 한 번에 최대 5개만 삭제 (Firestore 쓰기 쿼터 보호)
   *
   * composite index 없이 동작하도록 Firestore에서는 == 필터만 사용,
   * clearTime 정렬은 메모리에서 수행.
   */
  private async cleanupOldHallOfFame(mapId: string): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user) return;

    try {
      const cutoffMs = Date.now() - HALL_OF_FAME_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
      const TOP_K = 10; // 상위 K개는 날짜와 무관하게 영구 보존

      // == 필터만 사용 → composite index 불필요 (orderBy 제거)
      const q = query(
        collection(db, 'hallOfFame'),
        where('userId', '==', user.uid),
        where('mapId', '==', mapId),
        limit(100) // 유저당 맵당 현실적 상한
      );
      const snap = await getDocs(q);

      // clearTime 오름차순 정렬 (빠를수록 상위)
      const sorted = snap.docs
        .slice()
        .sort((a, b) =>
          (a.data() as HallOfFameEntry).clearTime -
          (b.data() as HallOfFameEntry).clearTime
        );

      // 상위 TOP_K 개의 ID를 보호 목록에 등록
      const protectedIds = new Set(sorted.slice(0, TOP_K).map(d => d.id));

      // TOP_K 밖이면서 60일 초과된 기록만 삭제 후보
      const toDelete: string[] = [];
      for (const d of sorted.slice(TOP_K)) {
        const ts = (d.data() as HallOfFameEntry).timestamp;
        if (!protectedIds.has(d.id) && ts < cutoffMs) {
          toDelete.push(d.id);
        }
      }

      // 최대 5개씩만 삭제 (Firestore 쓰기 쿼터 보호)
      const batch = toDelete.slice(0, 5);
      await Promise.all(batch.map(id => deleteDoc(doc(db, 'hallOfFame', id))));

      if (batch.length > 0) {
        console.log(`[DB] cleanupOldHallOfFame: deleted ${batch.length} own entries for map ${mapId}`);
      }
    } catch (err) {
      quotaGuard.report(err);
      // 정리 실패는 무시 (게임 진행에 영향 없음)
      console.warn('[DB] cleanupOldHallOfFame failed:', err);
    }
  }

  /**
   * 내 전당 기록. [FREE-TIER] 예전엔 limit도 캐시도 없어 기록이 쌓인 유저일수록
   * 탭을 열 때마다 그 수만큼 read가 나갔다. 상한 50 + 10분 캐시.
   */
  async getUserHallOfFame(): Promise<HallOfFameEntry[]> {
    const user = authService.getCurrentUser();
    if (!user) return [];

    try {
      return await this.cachedRead(`myHof:${user.uid}`, async () => {
        const q = query(
          collection(db, 'hallOfFame'),
          where('userId', '==', user.uid),
          orderBy('timestamp', 'desc'),
          limit(RANKING_FETCH_LIMIT)
        );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
        } as HallOfFameEntry));
      });
    } catch {
      return [];
    }
  }

  async getGlobalHallOfFame(
    mapId?: string,
    sortBy: 'clearTime' | 'timestamp' = 'clearTime'
  ): Promise<HallOfFameEntry[]> {
    try {
      return await this.cachedRead(`hof:${mapId ?? 'all'}:${sortBy}`, async () => {
        const q = mapId
          ? query(
              collection(db, 'hallOfFame'),
              where('mapId', '==', mapId),
              orderBy(sortBy, 'asc'),
              limit(20)
            )
          : query(
              collection(db, 'hallOfFame'),
              orderBy(sortBy, 'asc'),
              limit(20)
            );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => ({
          id: doc.id,
          ...doc.data(),
        } as HallOfFameEntry));
      });
    } catch {
      return [];
    }
  }

  async getGlobalHighestWave(mapId?: string): Promise<LeaderboardEntry[]> {
    try {
      return await this.cachedRead(`highestWave:${mapId ?? 'all'}`, async () => {
        const q = mapId
          ? query(
              collection(db, 'leaderboards'),
              where('mapId', '==', mapId),
              orderBy('highestWave', 'desc'),
              limit(20)
            )
          : query(
              collection(db, 'leaderboards'),
              orderBy('highestWave', 'desc'),
              limit(20)
            );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => doc.data() as LeaderboardEntry);
      });
    } catch {
      return [];
    }
  }

  async updateLeaderboard(
    mapId: string,
    clearTime: number | undefined,
    highestWave: number
  ): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return; // [FREE-TIER] 오프라인/쿼터소진 시 Firestore 쓰기 안 함

    const docRef = doc(db, 'leaderboards', `${user.uid}_${mapId}`);
    const docSnap = await getDoc(docRef);

    const newEntry: LeaderboardEntry = {
      userId: user.uid,
      userName: user.displayName,
      mapId,
      clearTime,
      highestWave,
      timestamp: Date.now(),
      rating: user.rating,
    };

    if (!docSnap.exists()) {
      await setDoc(docRef, newEntry);
      this.invalidateCache('mapLb:', 'highestWave:', 'myRank:');
      return;
    }

    const existing = docSnap.data() as LeaderboardEntry;

    if (clearTime !== undefined) {
      if (!existing.clearTime || clearTime < existing.clearTime) {
        await setDoc(docRef, newEntry);
        this.invalidateCache('mapLb:', 'highestWave:', 'myRank:');
      }
    } else {
      if (highestWave > (existing.highestWave ?? 0)) {
        await setDoc(docRef, { ...existing, highestWave, timestamp: Date.now() });
        this.invalidateCache('mapLb:', 'highestWave:', 'myRank:');
      }
    }
  }

  async getMapLeaderboard(
    mapId: string,
    sortBy: 'clearTime' | 'highestWave'
  ): Promise<LeaderboardEntry[]> {
    // [FIX] 유일하게 catch가 없어, 인덱스 누락/쿼터 소진 시 예외가 UI까지 튀어 올라갔다.
    try {
      return await this.cachedRead(`mapLb:${mapId}:${sortBy}`, async () => {
        const q = query(
          collection(db, 'leaderboards'),
          where('mapId', '==', mapId),
          orderBy(sortBy, sortBy === 'clearTime' ? 'asc' : 'desc'),
          limit(10)
        );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => doc.data() as LeaderboardEntry);
      });
    } catch {
      return [];
    }
  }

  async getUserRankForMap(
    mapId: string,
    sortBy: 'clearTime' | 'highestWave'
  ): Promise<number | null> {
    const user = authService.getCurrentUser();
    if (!user) return null;
    const cacheKey = this.myRankKey(`map:${mapId}:${sortBy}`);
    if (!cacheKey) return null;

    try {
      return await this.cachedRead(cacheKey, async () => {
        const userDocRef = doc(db, 'leaderboards', `${user.uid}_${mapId}`);
        const userDoc = await getDoc(userDocRef);
        if (!userDoc.exists()) return null;

        const userData = userDoc.data() as LeaderboardEntry;
        const userValue = sortBy === 'clearTime' ? userData.clearTime : userData.highestWave;
        if (!userValue) return null;

        // [FIX-QUOTA] "나보다 나은 기록" 수를 집계 카운트로만 조회 (문서 다운로드 0, 1 read).
        // clearTime: 낮을수록 좋음 → 내 값보다 작은 것이 나보다 앞 순위
        // highestWave: 높을수록 좋음 → 내 값보다 큰 것이 나보다 앞 순위
        const betterOp = sortBy === 'clearTime' ? '<' : '>' as const;
        const q = query(
          collection(db, 'leaderboards'),
          where('mapId', '==', mapId),
          where(sortBy, betterOp as any, userValue),
          limit(RANK_SCAN_LIMIT)
        );
        return this.countPlusOne(q);
      });
    } catch {
      return null;
    }
  }

  async updateUserRating(userId: string, newRating: number): Promise<void> {
    // 쓰지 못하면 **던진다.** 예전엔 조용히 돌아가서(쿼터 차단 등) 호출부가 성공으로 알고
    // 미정산 장부를 지웠다 — 그 판의 레이팅이 영영 반영되지 않았다. 던지면 장부가 남아 다음에 다시 정산한다.
    if (!this.canWrite()) throw new Error('rating write unavailable (offline or quota)');
    const docRef = doc(db, 'users', userId);
    await this.runWrite(() => updateDoc(docRef, { rating: newRating }));
    this.invalidateCache('pvpRanking:', 'myRank:');
  }

  // ─── [리뉴얼] 업적 저장 — AP 포함 (WriteBatch로 원자적 처리) ───────────────
  // [FIX-QUOTA] 업적 쓰기 + AP 랭킹 갱신을 단일 WriteBatch로 묶어 Firestore 쓰기 횟수 절반 절감.
  // 업적은 단조 증가(취소 불가)이므로 AP 랭킹도 항상 최신값으로 덮어써도 안전.
  // updateAPRanking의 불필요한 read(getDoc)도 제거 — AP가 낮아지는 경우는 없기 때문.
  async updateUserAchievement(achievement: Achievement, totalAP?: number, achievementCount?: number): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return; // [FREE-TIER] 오프라인/쿼터소진 시 Firestore 쓰기 안 함

    const batch = writeBatch(db);

    // 1) 업적 문서 병합 쓰기
    const achRef = doc(db, 'achievements', `${user.uid}_${achievement.id}`);
    batch.set(achRef, { userId: user.uid, ...achievement }, { merge: true });

    // 2) AP 랭킹 덮어쓰기 (totalAP가 전달된 경우만)
    //    업적은 단조 증가이므로 기존값 확인 없이 항상 overwrite해도 안전
    if (totalAP !== undefined) {
      const apRef = doc(db, 'apRankings', user.uid);
      const apEntry: APRankingEntry = {
        userId: user.uid,
        userName: user.displayName,
        totalAP,
        achievementCount: achievementCount ?? 1,
        updatedAt: Date.now(),
      };
      batch.set(apRef, apEntry);
    }

    await this.runWrite(() => batch.commit());
    if (totalAP !== undefined) {
      this.markSynced('ap', `${totalAP}:${achievementCount ?? 1}`);
      this.invalidateCache('apRanking:', 'myRank:', 'myAch:');
    }
  }

  /**
   * [FREE-TIER] 변경분만 받아 한 번의 WriteBatch로 반영.
   * @param changed 호출부(SaveService)가 DB 값과 비교해 걸러낸 '실제로 달라진' 업적만.
   *                빈 배열이고 AP도 그대로면 쓰기 0회로 끝난다.
   */
  async updateUserAchievementsBulk(changed: Achievement[], totalAP: number, achievementCount: number): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return;

    const apValue = `${totalAP}:${achievementCount}`;
    const apNeedsWrite = !this.alreadySynced('ap', apValue);
    if (changed.length === 0 && !apNeedsWrite) return; // 완전 no-op

    const batch = writeBatch(db);

    for (const ach of changed) {
      const achRef = doc(db, 'achievements', `${user.uid}_${ach.id}`);
      batch.set(achRef, { userId: user.uid, ...ach }, { merge: true });
    }

    // 업적이 하나라도 바뀌면 AP도 재기록(집계값 정합성). 아니면 AP 변화가 있을 때만.
    if (changed.length > 0 || apNeedsWrite) {
      const apRef = doc(db, 'apRankings', user.uid);
      const apEntry: APRankingEntry = {
        userId: user.uid,
        userName: user.displayName,
        totalAP,
        achievementCount,
        updatedAt: Date.now(),
      };
      batch.set(apRef, apEntry);
    }

    await this.runWrite(() => batch.commit());
    this.markSynced('ap', apValue);
    this.invalidateCache('apRanking:', 'myRank:', 'myAch:');
  }

  /**
   * 내 업적 문서 전체. 문서 수 = read 수라 앱 로드/업적 모달마다 수십 read가 나갔다.
   * [FREE-TIER] 10분 캐시 — 업적을 쓰면 invalidateCache('myAch:')로 즉시 무효화된다.
   * (같은 앱 세션 안에서 앱 시작 동기화 + 업적 모달이 캐시를 공유하게 되는 효과)
   */
  async getUserAchievements(): Promise<Achievement[]> {
    const user = authService.getCurrentUser();
    if (!user) return [];
    try {
      return await this.cachedRead(`myAch:${user.uid}`, async () => {
        // limit은 보안 규칙의 list 상한(500)을 통과하기 위해서도 필요하다.
        // 정의된 업적은 73개라 200이면 충분한 여유.
        const q = query(
          collection(db, 'achievements'),
          where('userId', '==', user.uid),
          limit(200)
        );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => doc.data() as Achievement);
      });
    } catch {
      return [];
    }
  }

  // ─── AP 랭킹 ─────────────────────────────────────────────────────────────

  /**
   * 내 AP 랭킹 문서 갱신.
   * [FIX-QUOTA] updateUserAchievement의 WriteBatch에서 일괄 처리되므로,
   * 이 메서드는 외부(SaveService 등)에서 독립적으로 호출될 때만 사용.
   * 업적은 단조 증가이므로 기존값 read 없이 항상 overwrite.
   */
  async updateAPRanking(totalAP: number, achievementCount: number): Promise<void> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return;

    const apValue = `${totalAP}:${achievementCount}`;
    if (this.alreadySynced('ap', apValue)) return; // 동일 값 재기록 방지

    const entry: APRankingEntry = {
      userId: user.uid,
      userName: user.displayName,
      totalAP,
      achievementCount,
      updatedAt: Date.now(),
    };
    await this.runWrite(() => setDoc(doc(db, 'apRankings', user.uid), entry));
    this.markSynced('ap', apValue);
    this.invalidateCache('apRanking:', 'myRank:', 'myAch:');
  }

  /**
   * 전체 AP 랭킹 Top 100 조회
   */
  async getAPRanking(limitCount = RANKING_FETCH_LIMIT): Promise<APRankingEntry[]> {
    try {
      return await this.cachedRead(`apRanking:${limitCount}`, async () => {
        const q = query(
          collection(db, 'apRankings'),
          orderBy('totalAP', 'desc'),
          limit(limitCount)
        );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => doc.data() as APRankingEntry);
      });
    } catch {
      return [];
    }
  }

  /**
   * 내 AP 랭킹 순위 조회
   */
  async getMyAPRank(): Promise<number | null> {
    const user = authService.getCurrentUser();
    if (!user) return null;
    const cacheKey = this.myRankKey('ap');
    if (!cacheKey) return null;

    // try/catch를 cachedRead '바깥'에 둔다 — loader가 throw하면 아무것도 캐시되지 않아
    // 일시적 네트워크 실패가 10분간 '순위 없음'으로 굳지 않는다.
    try {
      return await this.cachedRead(cacheKey, async () => {
        const myDoc = await getDoc(doc(db, 'apRankings', user.uid));
        if (!myDoc.exists()) return null;

        const myAP = (myDoc.data() as APRankingEntry).totalAP;
        // 나보다 AP 높은 사람 수 + 1 = 내 순위 — [FIX-QUOTA] 집계 카운트(1 read)
        const q = query(
          collection(db, 'apRankings'),
          where('totalAP', '>', myAP),
          limit(RANK_SCAN_LIMIT)
        );
        return this.countPlusOne(q);
      });
    } catch {
      return null;
    }
  }

  // ─── PVP 랭킹 ────────────────────────────────────────────────────────────
  async getPVPRanking(limitCount = RANKING_FETCH_LIMIT): Promise<any[]> {
    try {
      return await this.cachedRead(`pvpRanking:${limitCount}`, async () => {
        const q = query(
          collection(db, 'users'),
          orderBy('rating', 'desc'),
          limit(limitCount)
        );
        const snapshot = await getDocs(q);
        return snapshot.docs.map(doc => ({
          userId: doc.id,
          userName: doc.data().displayName,
          rating: doc.data().rating ?? 1000,
        }));
      });
    } catch (err) {
      console.error('getPVPRanking failed:', err);
      return [];
    }
  }

  async getMyPVPRank(): Promise<number | null> {
    const user = authService.getCurrentUser();
    if (!user) return null;
    const cacheKey = this.myRankKey('pvp');
    if (!cacheKey) return null;

    try {
      return await this.cachedRead(cacheKey, async () => {
        const myDoc = await getDoc(doc(db, 'users', user.uid));
        if (!myDoc.exists()) return null;

        const myRating = myDoc.data().rating ?? 1000;
        const q = query(
          collection(db, 'users'),
          where('rating', '>', myRating),
          limit(RANK_SCAN_LIMIT)
        );
        return this.countPlusOne(q); // [FIX-QUOTA] 집계 카운트(1 read)
      });
    } catch (err) {
      console.error('getMyPVPRank failed:', err);
      return null;
    }
  }

  // ─── 클라우드 지갑 백업 (코인·별조각) ─────────────────────────────────────
  // 지갑이 localStorage 단독이라 브라우저 초기화·기기 변경 시 소실되는 문제의 안전망.
  // 문서 1개(backups/{uid})의 `wallet` 필드에 JSON 문자열로 저장 — 쿼터 영향 미미.
  //
  // ⚠️ 지금은 화면에서 부르는 곳이 없다. 백업/복원 버튼은 미니 포켓 허브에 있었고 허브는
  //    삭제됐다. 꾸미기 상점이 이 함수들을 그대로 쓰면 된다(UI만 새로 달면 된다).
  //
  // 옛 백업 문서에는 `cards`(미니 포켓 세이브 통째)·`quiz` 필드가 남아 있다. 쓰기는
  // merge라 그 필드를 건드리지 않고, 복원은 `wallet`이 없으면 `cards` 안의 wallet으로
  // 폴백한다 — 기기를 바꾼 옛 유저도 재화를 되찾을 수 있게.
  // ⚠️ 규칙(firestore.rules backups)이 `wallet` 필드를 받도록 바뀌었다. 규칙을 배포하기
  //    전에는 새 문서 생성(옛 백업이 없는 유저)이 권한 거부로 실패한다.
  private static readonly LAST_BACKUP_LS_KEY = 'ptd-last-backup-at';
  private static readonly AUTO_BACKUP_MIN_INTERVAL_MS = 30 * 60 * 1000; // 30분

  /** 현재 지갑을 Firestore에 백업. 성공 시 true. 오프라인/비로그인/쿼터 초과면 false. */
  async backupWallet(): Promise<boolean> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return false;

    const { coins, starShards } = walletService.getWallet();
    try {
      await setDoc(doc(db, 'backups', user.uid), {
        userId: user.uid,
        // 꾸미기(산 칭호·테두리)도 같은 문자열에 싣는다 — 재화만 돌아오고 산 것이 사라지면 복원이 아니다.
        // 품목 id 20개 남짓이라 규칙의 2KB 상한 안에 넉넉히 들어간다.
        wallet: JSON.stringify({ coins, starShards, cosmetics: cosmeticsService.get() }),
        // 표시용 메타(복원 확인 다이얼로그에서 로컬과 비교) — 복원은 wallet 문자열만 믿는다
        coins, starShards,
        updatedAt: Date.now(),
      }, { merge: true });
      try { localStorage.setItem(DatabaseService.LAST_BACKUP_LS_KEY, String(Date.now())); } catch { /* ignore */ }
      return true;
    } catch (err) {
      quotaGuard.report(err);
      console.warn('[DB] backupWallet failed:', err);
      return false;
    }
  }

  /** 마일스톤(구매 직후 등)에서 부르는 자동 백업 — 30분 스로틀(쓰기 절감). */
  autoBackupWallet(): void {
    try {
      const last = Number(localStorage.getItem(DatabaseService.LAST_BACKUP_LS_KEY) ?? 0);
      if (Date.now() - last < DatabaseService.AUTO_BACKUP_MIN_INTERVAL_MS) return;
    } catch { /* ignore */ }
    this.backupWallet().catch(() => {});
  }

  /** 마지막 백업 시각(로컬 기록, ms). 없으면 null. */
  getLastBackupAt(): number | null {
    try {
      const v = Number(localStorage.getItem(DatabaseService.LAST_BACKUP_LS_KEY) ?? 0);
      return v > 0 ? v : null;
    } catch { return null; }
  }

  /**
   * 클라우드 백업의 지갑 조회(1 read). 없거나 읽을 수 없으면 null.
   * source: 'wallet' = 새 형식, 'legacyCards' = 미니 포켓 시절 백업의 cards 안 wallet.
   */
  async fetchWalletBackup(): Promise<{ wallet: Wallet; cosmetics: unknown; updatedAt: number; source: 'wallet' | 'legacyCards' } | null> {
    const user = authService.getCurrentUser();
    if (!user || !this.canWrite()) return null;
    try {
      const snap = await getDoc(doc(db, 'backups', user.uid));
      if (!snap.exists()) return null;
      const d = snap.data();
      const pick = (raw: unknown, legacy: boolean): Wallet | null => {
        if (typeof raw !== 'string' || !raw) return null;
        try {
          const o = JSON.parse(raw);
          const w = legacy ? o?.wallet : o;
          if (!w || typeof w !== 'object') return null;
          const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
          return { coins: n(w.coins), starShards: n(w.starShards) };
        } catch { return null; }
      };
      /** 백업에 실린 꾸미기(없으면 undefined — 꾸미기 이전의 백업). 값 검증은 적용할 때 한다. */
      const cosmeticsOf = (raw: unknown): unknown => {
        try { return typeof raw === 'string' ? JSON.parse(raw)?.cosmetics : undefined; } catch { return undefined; }
      };
      const fromWallet = pick(d.wallet, false);
      if (fromWallet) return { wallet: fromWallet, cosmetics: cosmeticsOf(d.wallet), updatedAt: d.updatedAt ?? 0, source: 'wallet' };
      const fromCards = pick(d.cards, true);
      if (fromCards) return { wallet: fromCards, cosmetics: undefined, updatedAt: d.updatedAt ?? 0, source: 'legacyCards' };
      return null;
    } catch (err) {
      quotaGuard.report(err);
      console.warn('[DB] fetchWalletBackup failed:', err);
      return null;
    }
  }

  /** 백업 지갑을 로컬에 적용. 지갑 서비스가 즉시 통지하므로 새로고침이 필요 없다. */
  applyWalletBackup(wallet: Wallet, cosmetics?: unknown): void {
    walletService.replaceWallet(wallet);
    // 꾸미기가 실리지 않은 옛 백업이면 지금 가진 것을 그대로 둔다(지우지 않는다).
    if (cosmetics !== undefined) cosmeticsService.replace(cosmetics);
  }
}




export const databaseService = new DatabaseService();