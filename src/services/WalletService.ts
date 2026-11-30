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
// ─────────────────────────────────────────────────────────────────────────────

/** 지갑 저장 키. 백업/복원(DatabaseService)도 이 값을 참조한다 — 단일 출처. */
export const WALLET_STORAGE_KEY = 'pokemon-td-wallet-v1';
/** 미니 포켓 시절의 저장 키. 이관 원본으로 **읽기만** 한다. */
export const LEGACY_CARD_STORAGE_KEY = 'pokemon-td-cards-v1';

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
  if (!storage) return { coins: 0, starShards: 0 };

  // 1) 새 키가 있으면 그것만 쓴다 — 이관은 이미 끝났다.
  let raw: string | null = null;
  try { raw = storage.getItem(WALLET_STORAGE_KEY); } catch { return { coins: 0, starShards: 0 }; }
  if (raw !== null) {
    try {
      const s = JSON.parse(raw) as Partial<WalletSave>;
      return { coins: sanitize(s.coins), starShards: sanitize(s.starShards) };
    } catch {
      // 새 키가 손상됐다. 옛 키에서 다시 이관하면 그동안 번/쓴 것이 되돌아가 '두 번 세기'가
      // 될 수 있으므로 하지 않는다. 0에서 다시 시작(손상 자체가 극히 드물다).
      console.warn('[WalletService] 지갑 세이브 손상 — 0으로 시작');
      return { coins: 0, starShards: 0 };
    }
  }

  // 2) 새 키가 없다 → 옛 카드 세이브에서 이관.
  let legacyRaw: string | null = null;
  try { legacyRaw = storage.getItem(LEGACY_CARD_STORAGE_KEY); } catch { /* 없음 취급 */ }
  if (legacyRaw === null) return { coins: 0, starShards: 0 };

  let wallet: Wallet;
  try {
    const legacy = JSON.parse(legacyRaw) as { wallet?: Partial<Wallet> };
    wallet = { coins: sanitize(legacy?.wallet?.coins), starShards: sanitize(legacy?.wallet?.starShards) };
  } catch {
    console.warn('[WalletService] 옛 카드 세이브를 읽지 못해 이관하지 않음');
    return { coins: 0, starShards: 0 };
  }

  const save: WalletSave = {
    version: 1, ...wallet,
    migratedFrom: LEGACY_CARD_STORAGE_KEY, migratedAt: Date.now(),
  };
  try { storage.setItem(WALLET_STORAGE_KEY, JSON.stringify(save)); }
  catch (e) { console.warn('[WalletService] 이관 결과 저장 실패(다음 실행에 다시 이관)', e); }
  return wallet;
}

export class WalletService {
  private wallet: Wallet;
  private listeners = new Set<Listener>();

  /** @param storage 테스트가 저장소를 갈아끼울 때만 넘긴다. 기본은 브라우저 localStorage. */
  constructor(private readonly storage: Storage | null = defaultStorage()) {
    this.wallet = Object.freeze(loadWallet(storage)) as Wallet;
  }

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
      try { this.storage.setItem(WALLET_STORAGE_KEY, JSON.stringify(save)); }
      catch (e) { console.warn('[WalletService] 저장 실패', e); }
    }
    this.listeners.forEach(l => l(this.wallet));
  }
}

export const walletService = new WalletService();
