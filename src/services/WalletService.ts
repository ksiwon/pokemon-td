// src/services/WalletService.ts
// ─────────────────────────────────────────────────────────────────────────────
// 지갑 — 코인(coins)과 별조각(starShards). 게임 전체가 공유하는 두 재화의 단일 출처.
//
// 이 두 재화는 원래 미니 포켓(카드 오토배틀, 2026-12 삭제)의 CardService 안에 있었다.
// 모드는 지웠지만 플레이어가 싱글·멀티·업적으로 모아 둔 재화는 그대로 남아야 하고,
// 곧 들어올 꾸미기 상점이 이걸 쓴다. 그래서 지갑만 떼어 독립 서비스로 만들었다.
//
// 저장: localStorage `pokemon-td-wallet-v1` 단독. [FREE-TIER] Firestore 쓰기 없음 —
//   클라우드 백업은 DatabaseService.backupWallet() 이 따로, 명시적으로 한다.
//
// ── 이관(migration) ── 가장 중요한 부분 ─────────────────────────────────────
// 옛 세이브는 `pokemon-td-cards-v1` 에 CardSaveState 통째로 들어 있다
// ({ version, wallet: { coins, starShards }, collection, deck, ... }).
//   · 새 키가 **있으면** 새 키만 믿는다. 옛 키는 보지도 않는다 → 두 번 세지 않는다.
//   · 새 키가 **없으면** 옛 키의 wallet 두 숫자만 읽어 새 키에 쓴다(1회).
//   · 옛 키는 **절대 지우거나 고치지 않는다**(사용자 데이터 — 언젠가 다시 필요할 수 있다).
//   · 둘 다 없으면 0 / 0.
// 이관 판정을 '새 키 존재'로 하므로 몇 번을 다시 불러도 결과가 같다(멱등).
// 검증: sim/app/wallet.sim.ts (npm run sim:wallet).
//
// ── [FIX-ACCOUNT-SCOPE] 계정별 지갑 ─────────────────────────────────────────
// 예전엔 기기 전역 키 하나라, 같은 기기에서 계정을 바꾸면 앞 계정의 재화를 그대로 썼다.
// 이제 로그인 상태가 정해지면 accountScope.ts 가 bindAccount(계정 키)를 부르고, 그 뒤로는
// `pokemon-td-wallet-v1::<계정 키>` 에 읽고 쓴다.
//   · 전역 키(`pokemon-td-wallet-v1`)·옛 카드 키는 **읽기 전용 이관 원본**이 된다 — 바인딩 뒤엔 절대 쓰지 않는다.
//   · 계정별 키가 없으면 1회 이관: 이 기기의 전역 세이브를 아직 아무도 안 가져갔으면
//     (`pokemon-td-wallet-v1::claimed` 없음) 그 값을 복사하고 claimed 에 계정 키를 적는다.
//     이미 다른 계정이 가져갔으면 0 / 0 — 한 기기의 재화가 계정 수만큼 복제되지 않게.
//   · 계정별 세이브가 손상됐으면 0에서 시작(전역에서 다시 가져오지 않는다 — 두 번 세기 방지).
//   · 바인딩 전(시뮬·아주 이른 부팅)은 예전과 똑같이 전역 키를 쓴다.
// 한계: localStorage 는 개발자도구로 고칠 수 있다 — 서버 없이는 잔액을 신뢰 가능하게 만들 수 없다.
// 검증: sim/app/accountScope.sim.ts.
// ─────────────────────────────────────────────────────────────────────────────

/** 지갑 저장 키. 백업/복원(DatabaseService)도 이 값을 참조한다 — 단일 출처. */
export const WALLET_STORAGE_KEY = 'pokemon-td-wallet-v1';
/** 미니 포켓 시절의 저장 키. 이관 원본으로 **읽기만** 한다. */
export const LEGACY_CARD_STORAGE_KEY = 'pokemon-td-cards-v1';

/** [FIX-ACCOUNT-SCOPE] 계정별 저장 키 — `${기존키}::${계정 키}`. 꾸미기도 같은 규칙을 쓴다. */
export const accountScopedKey = (baseKey: string, accountKey: string): string => `${baseKey}::${accountKey}`;
/** [FIX-ACCOUNT-SCOPE] 이 기기의 전역 세이브를 이미 가져간 계정 키를 적어 두는 곳. */
export const claimedMarkerKey = (baseKey: string): string => `${baseKey}::claimed`;
/**
 * 실계정 기록이 없는 기기의 오프라인 세션이 쓰는 계정 키(accountScope.ts 가 정한다).
 * [FIX-DEVICE-HANDOVER] device 는 사람이 아니라 "아직 로그인한 적 없는 이 기기"다. device 가 전역 세이브를 가져간
 *   뒤 처음으로 실계정이 로그인하면 그 계정이 device 세이브를 **물려받는다**(옮김 — device 쪽은 지운다).
 *   이게 없으면 오프라인으로 먼저 놀던 유저(Firebase 장애·한도 초과 때 들어온 사람, 업데이트 시점에 오프라인
 *   세션이던 사람)가 로그인하는 순간 0 / 0 이 된다 — 전역 지갑이던 예전에는 그대로 보이던 재화다.
 */
export const DEVICE_ACCOUNT_KEY = 'device';
/** [FIX-DEVICE-HANDOVER] 이 바인딩이 device 세이브를 물려받을 차례인가 — 가져간 쪽이 device 이고, 지금은 실계정이다. */
export const inheritsDeviceSave = (claimedBy: string | null, accountKey: string): boolean =>
  claimedBy === DEVICE_ACCOUNT_KEY && accountKey !== DEVICE_ACCOUNT_KEY;

export interface Wallet {
  /** 소프트 재화 — 웨이브·클리어·멀티 결과로 번다. */
  coins: number;
  /** 하드 재화 — 클리어 보너스·멀티 상위권·업적으로 번다. */
  starShards: number;
}
export type Currency = keyof Wallet;
/** 지급·차감 단위. 빠진 재화는 0으로 본다. */
export type WalletDelta = Partial<Wallet>;

/** localStorage에 실제로 쓰는 모양. */
interface WalletSave extends Wallet {
  version: 1;
  /** 옛 카드 세이브에서 이관해 만든 지갑이면 그 키 이름(감사용 표식 — 로직은 보지 않는다). */
  migratedFrom?: string;
  migratedAt?: number;
}

type Listener = (wallet: Wallet) => void;

/** 음수·NaN·소수·문자열을 걸러 0 이상의 정수로. 세이브가 손상돼도 지갑이 깨지지 않게. */
const sanitize = (v: unknown): number =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;

/** 시크릿 모드 등에서 localStorage 접근 자체가 던질 수 있다 — 그럴 땐 메모리에서만 돈다. */
function defaultStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/**
 * 저장소에서 지갑을 읽는다(필요하면 1회 이관). 순수 함수에 가깝게 둔 이유: 테스트가
 * 저장소만 갈아끼워 이관 규칙을 그대로 검증할 수 있게.
 */
export function loadWallet(storage: Storage | null): Wallet {
  const { wallet, source } = readDeviceWallet(storage);
  // 새 키가 없어 옛 카드 세이브에서 읽었다 → 새 키에 1회 써 둔다(옛 키는 그대로).
  if (storage && source === LEGACY_CARD_STORAGE_KEY) {
    const save: WalletSave = {
      version: 1, ...wallet,
      migratedFrom: LEGACY_CARD_STORAGE_KEY, migratedAt: Date.now(),
    };
    try { storage.setItem(WALLET_STORAGE_KEY, JSON.stringify(save)); }
    catch (e) { console.warn('[WalletService] 이관 결과 저장 실패(다음 실행에 다시 이관)', e); }
  }
  return wallet;
}

/**
 * 이 기기의 전역 지갑을 **읽기만** 한다(전역 키 → 없으면 옛 카드 키). loadWallet 과 같은 규칙이되 아무것도 쓰지 않는다
 * — 계정별 이관(bindAccount)은 이걸로 원본을 읽어, 전역·옛 키를 한 바이트도 바꾸지 않는다.
 * source: 값을 실제로 읽어 온 키(없거나 손상이면 null).
 */
function readDeviceWallet(storage: Storage | null): { wallet: Wallet; source: string | null } {
  const zero = { wallet: { coins: 0, starShards: 0 }, source: null };
  if (!storage) return zero;

  // 1) 새 키가 있으면 그것만 쓴다 — 이관은 이미 끝났다.
  let raw: string | null = null;
  try { raw = storage.getItem(WALLET_STORAGE_KEY); } catch { return zero; }
  if (raw !== null) {
    try {
      const s = JSON.parse(raw) as Partial<WalletSave>;
      return { wallet: { coins: sanitize(s.coins), starShards: sanitize(s.starShards) }, source: WALLET_STORAGE_KEY };
    } catch {
      // 새 키가 손상됐다. 옛 키에서 다시 이관하면 그동안 번/쓴 것이 되돌아가 '두 번 세기'가
      // 될 수 있으므로 하지 않는다. 0에서 다시 시작(손상 자체가 극히 드물다).
      console.warn('[WalletService] 지갑 세이브 손상 — 0으로 시작');
      return zero;
    }
  }

  // 2) 새 키가 없다 → 옛 카드 세이브에서 이관.
  let legacyRaw: string | null = null;
  try { legacyRaw = storage.getItem(LEGACY_CARD_STORAGE_KEY); } catch { /* 없음 취급 */ }
  if (legacyRaw === null) return zero;

  try {
    const legacy = JSON.parse(legacyRaw) as { wallet?: Partial<Wallet> };
    return {
      wallet: { coins: sanitize(legacy?.wallet?.coins), starShards: sanitize(legacy?.wallet?.starShards) },
      source: LEGACY_CARD_STORAGE_KEY,
    };
  } catch {
    console.warn('[WalletService] 옛 카드 세이브를 읽지 못해 이관하지 않음');
    return zero;
  }
}

/**
 * [FIX-ACCOUNT-SCOPE] 계정별 지갑을 읽는다(없으면 1회 이관). 머리말의 규칙 그대로 — 멱등이고, 전역·옛 키는 읽기만 한다.
 */
export function loadAccountWallet(storage: Storage, accountKey: string): Wallet {
  const key = accountScopedKey(WALLET_STORAGE_KEY, accountKey);
  let raw: string | null;
  try { raw = storage.getItem(key); } catch { return { coins: 0, starShards: 0 }; }
  if (raw !== null) {
    try {
      const s = JSON.parse(raw) as Partial<WalletSave>;
      return { coins: sanitize(s.coins), starShards: sanitize(s.starShards) };
    } catch {
      // 전역에서 다시 가져오지 않는다 — 그동안 번/쓴 것과 겹쳐 두 번 세게 된다.
      console.warn('[WalletService] 계정 지갑 세이브 손상 — 0으로 시작');
      return { coins: 0, starShards: 0 };
    }
  }

  const marker = claimedMarkerKey(WALLET_STORAGE_KEY);
  let claimedBy: string | null = null;
  try { claimedBy = storage.getItem(marker); } catch { return { coins: 0, starShards: 0 }; }
  // [FIX-DEVICE-HANDOVER] device 가 가져가 있던 기기에 처음 온 실계정 → device 세이브를 옮겨 받는다.
  if (inheritsDeviceSave(claimedBy, accountKey)) {
    const deviceKey = accountScopedKey(WALLET_STORAGE_KEY, DEVICE_ACCOUNT_KEY);
    let inherited: Wallet = { coins: 0, starShards: 0 };
    try {
      const deviceRaw = storage.getItem(deviceKey);
      if (deviceRaw !== null) {
        const s = JSON.parse(deviceRaw) as Partial<WalletSave>;
        inherited = { coins: sanitize(s.coins), starShards: sanitize(s.starShards) };
      }
    } catch {
      console.warn('[WalletService] device 지갑 세이브를 읽지 못해 0으로 물려받음');
    }
    const handover: WalletSave = { version: 1, ...inherited, migratedFrom: deviceKey, migratedAt: Date.now() };
    try {
      // 계정 세이브 → '가져감' 표시 → device 삭제 순. 중간에 실패해도 계정 세이브가 이미 있어 다음 바인딩은 그것을 읽는다.
      storage.setItem(key, JSON.stringify(handover));
      storage.setItem(marker, accountKey);
      storage.removeItem(deviceKey);
    } catch (e) {
      console.warn('[WalletService] device 지갑 물려받기 저장 실패(다음 실행에 다시 시도)', e);
    }
    return inherited;
  }
  // 다른 계정이 이미 가져갔다 → 이 계정은 0에서. (같은 계정이 표시만 남기고 세이브를 잃은 경우는 다시 복사 — 같은 원본이라 멱등.)
  if (claimedBy !== null && claimedBy !== accountKey) return { coins: 0, starShards: 0 };

  const { wallet, source } = readDeviceWallet(storage);
  const save: WalletSave = {
    version: 1, ...wallet,
    ...(source ? { migratedFrom: source, migratedAt: Date.now() } : {}),
  };
  try {
    // 계정 세이브를 먼저 쓰고, 성공했을 때만 '가져감' 표시 — 중간에 실패하면 다음 바인딩에 다시 이관한다.
    storage.setItem(key, JSON.stringify(save));
    storage.setItem(marker, accountKey);
  } catch (e) {
    console.warn('[WalletService] 계정 지갑 이관 저장 실패(다음 실행에 다시 이관)', e);
  }
  return wallet;
}

export class WalletService {
  private wallet: Wallet;
  private listeners = new Set<Listener>();
  /** [FIX-ACCOUNT-SCOPE] 바인딩된 계정 키. null 이면 바인딩 전 — 예전처럼 전역 키를 쓴다. */
  private accountKey: string | null = null;
  /** [FIX-ACCOUNT-SCOPE] 저장소가 없을 때(시크릿 모드 등) 계정별 값을 이 탭 메모리에만 나눠 둔다. */
  private memoryByAccount = new Map<string, Wallet>();

  /** @param storage 테스트가 저장소를 갈아끼울 때만 넘긴다. 기본은 브라우저 localStorage. */
  constructor(private readonly storage: Storage | null = defaultStorage()) {
    this.wallet = Object.freeze(loadWallet(storage)) as Wallet;
    // [FIX-MULTI-TAB] 다른 탭이 같은 지갑 키에 쓰면 이 탭의 메모리 값을 따라간다(표시·다음 지급의 기준).
    //   storage 이벤트는 "다른" 탭의 쓰기에만 온다 — 내 쓰기로 되돌아 도는 일은 없다.
    if (storage && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', (e) => {
        if (e.key !== null && e.key !== this.storageKey()) return; // null = 다른 탭이 clear()
        this.syncFromStorage();
      });
    }
  }

  /** 지금 읽고 쓰는 키 — 바인딩 전엔 전역 키, 바인딩 뒤엔 계정 키. */
  private storageKey(): string {
    return this.accountKey === null ? WALLET_STORAGE_KEY : accountScopedKey(WALLET_STORAGE_KEY, this.accountKey);
  }

  /**
   * [FIX-MULTI-TAB] 저장소의 현재 값을 메모리로 가져온다. 바뀌었으면 구독자에게 알린다.
   * 예전엔 탭마다 처음 읽은 값을 메모리에 들고 있다가 commit 때 통째로 setItem 했다 —
   * 두 탭을 열어 두면 한쪽에서 번 재화를 다른 쪽의 다음 지급·차감이 낡은 값으로 덮어 지웠다.
   * 그래서 지급·차감은 언제나 이걸 먼저 불러 **저장소의 최신 값 위에** 더하고 뺀다.
   * 키가 없거나 깨졌으면 메모리 값을 그대로 둔다(0으로 덮지 않는다 — 다음 commit 이 메모리 값으로 다시 쓴다).
   */
  private syncFromStorage(): void {
    if (!this.storage) return;
    let raw: string | null;
    try { raw = this.storage.getItem(this.storageKey()); } catch { return; }
    if (raw === null) return;
    let s: Partial<WalletSave> | null;
    try { s = JSON.parse(raw) as Partial<WalletSave> | null; } catch { return; }
    if (!s || typeof s !== 'object') return;
    const coins = sanitize(s.coins);
    const starShards = sanitize(s.starShards);
    if (coins === this.wallet.coins && starShards === this.wallet.starShards) return;
    this.wallet = Object.freeze({ coins, starShards }) as Wallet;
    this.listeners.forEach(l => l(this.wallet));
  }

  // ─── 계정 바인딩 ──────────────────────────────────────────────────────────
  /**
   * [FIX-ACCOUNT-SCOPE] 이 계정의 지갑으로 갈아 끼운다(accountScope.ts 가 로그인 상태가 정해질 때마다 부른다).
   *   null → 아무것도 안 한다(마지막 바인딩 유지 — 로그아웃 상태에선 게임이 돌지 않는다).
   *   같은 키 → no-op. 새 키 → 그 계정 세이브(없으면 1회 이관)를 읽어 교체하고 구독자에게 알린다.
   */
  bindAccount(accountKey: string | null): void {
    if (accountKey === null || accountKey === this.accountKey) return;
    if (this.accountKey !== null && !this.storage) this.memoryByAccount.set(this.accountKey, this.wallet);
    const next = this.storage
      ? loadAccountWallet(this.storage, accountKey)
      : (this.memoryByAccount.get(accountKey) ?? { coins: 0, starShards: 0 });
    this.accountKey = accountKey;
    // 새 객체 — getWallet() 참조가 바뀌어야 useSyncExternalStore 가 다시 그린다.
    this.wallet = Object.freeze({ ...next }) as Wallet;
    this.listeners.forEach(l => l(this.wallet));
  }

  /** 지금 바인딩된 계정 키(바인딩 전이면 null). */
  getBoundAccount(): string | null { return this.accountKey; }

  // ─── 조회 / 구독 (useSyncExternalStore 계약) ──────────────────────────────
  /** 변경될 때만 참조가 바뀌는 불변 스냅샷 — 그대로 렌더해도 된다. */
  getWallet(): Wallet { return this.wallet; }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  }

  // ─── 변경 ─────────────────────────────────────────────────────────────────
  /** 보상 지급. 0 이하·NaN은 무시한다. 바뀐 게 있을 때만 1회 저장·통지. */
  grantRewards(reward: WalletDelta): void {
    const coins = sanitize(reward.coins);
    const starShards = sanitize(reward.starShards);
    if (coins === 0 && starShards === 0) return;
    this.syncFromStorage(); // [FIX-MULTI-TAB] 다른 탭이 쓴 값 위에 더한다
    this.commit({ coins: this.wallet.coins + coins, starShards: this.wallet.starShards + starShards });
  }

  /** 그만큼 가지고 있는가(빠진 재화는 0으로 본다). */
  canAfford(cost: WalletDelta): boolean {
    return this.wallet.coins >= sanitize(cost.coins) && this.wallet.starShards >= sanitize(cost.starShards);
  }

  /**
   * 차감. **전부 낼 수 있을 때만** 깎고 true, 하나라도 모자라면 아무것도 안 깎고 false.
   * 동기 함수라 같은 탭에서 연타해도 이중 차감되지 않는다(호출 사이에 await가 없다).
   */
  spend(cost: WalletDelta): boolean {
    this.syncFromStorage(); // [FIX-MULTI-TAB] 다른 탭이 이미 쓴 재화로 또 사지 않게 — 최신 잔액으로 판정
    if (!this.canAfford(cost)) return false;
    const coins = sanitize(cost.coins);
    const starShards = sanitize(cost.starShards);
    if (coins === 0 && starShards === 0) return true;
    this.commit({ coins: this.wallet.coins - coins, starShards: this.wallet.starShards - starShards });
    return true;
  }

  /** 클라우드 백업 복원용 — 지갑을 통째로 덮어쓴다. (DatabaseService.fetchWalletBackup 참고) */
  replaceWallet(next: Wallet): void {
    this.commit({ coins: sanitize(next.coins), starShards: sanitize(next.starShards) });
  }

  private commit(next: Wallet): void {
    this.wallet = Object.freeze({ ...next }) as Wallet;
    if (this.storage) {
      const save: WalletSave = { version: 1, ...this.wallet };
      // [FIX-ACCOUNT-SCOPE] 바인딩됐으면 그 계정 키에만 쓴다(전역 키는 읽기 전용 원본). 바인딩 전엔 예전 그대로 전역 키.
      const key = this.storageKey();
      try { this.storage.setItem(key, JSON.stringify(save)); }
      catch (e) { console.warn('[WalletService] 저장 실패', e); }
    }
    this.listeners.forEach(l => l(this.wallet));
  }
}

export const walletService = new WalletService();
