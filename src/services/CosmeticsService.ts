// src/services/CosmeticsService.ts
// ─────────────────────────────────────────────────────────────────────────────
// 꾸미기 — 산 칭호·테두리와 지금 끼운 것. 지갑(WalletService)의 유일한 소비처다.
//
// 저장: localStorage `pokemon-td-cosmetics-v1` 단독(Firestore 쓰기 없음).
//   클라우드 백업은 지갑 백업 문자열 안에 같이 실린다(DatabaseService.backupWallet).
//
// 구매는 "돈을 깎는 것"과 "물건을 넣는 것"이 한 몸이어야 한다. 둘 다 동기 코드이고 사이에
// await 가 없어서, 연타해도 두 번 사지지 않고 돈만 나가는 일도 없다.
// 검증: sim/app/cosmetics.sim.ts (npm run sim:cosmetics).
//
// [FIX-ACCOUNT-SCOPE] 계정별 저장 — 지갑(WalletService 머리말)과 같은 규칙.
//   bindAccount(계정 키) 뒤로는 `pokemon-td-cosmetics-v1::<계정 키>` 에 읽고 쓴다. 전역 키는 읽기 전용 이관 원본이고,
//   이 기기에서 처음 바인딩된 계정 하나만 그것을 복사해 간다(`pokemon-td-cosmetics-v1::claimed`). 나머지는 기본값에서 시작.
//   바인딩 전(시뮬)은 예전처럼 전역 키. 검증: sim/app/accountScope.sim.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { DEFAULT_FRAME, FRAMES, TITLES, WAVE_TITLES, isFrameId, isTitleId } from '../data/cosmetics';
import type { WinColor } from '../styles/pixel';
import {
  WalletService, walletService, accountScopedKey, claimedMarkerKey, DEVICE_ACCOUNT_KEY, inheritsDeviceSave,
} from './WalletService';

export const COSMETICS_STORAGE_KEY = 'pokemon-td-cosmetics-v1';

export interface Cosmetics {
  /** 가진 칭호 id. */
  titles: readonly string[];
  /** 가진 테두리(기본 테두리는 늘 들어 있다). */
  frames: readonly WinColor[];
  /** 끼운 칭호. 없으면 null. */
  title: string | null;
  /** 끼운 테두리. */
  frame: WinColor;
}

/** 남에게 보이는 부분만 — 방 데이터에 실어 보낼 때 쓴다. */
export interface CosmeticLook {
  title: string | null;
  frame: WinColor;
}

export type BuyResult = 'ok' | 'owned' | 'poor' | 'unknown';

type Listener = () => void;

const EMPTY: Cosmetics = Object.freeze({ titles: [], frames: [DEFAULT_FRAME], title: null, frame: DEFAULT_FRAME });

/**
 * 저장돼 있던 값을 지금의 품목표에 맞춘다. 품목표에서 빠진 id, 손상된 값, 가지지 않은 것을
 * 끼우고 있는 상태를 전부 걸러낸다 — 세이브를 손으로 고쳐도 없는 것을 끼울 수는 없다.
 */
export function sanitizeCosmetics(raw: unknown): Cosmetics {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<Cosmetics>;
  const titles = Array.from(new Set((Array.isArray(o.titles) ? o.titles : []).filter(isTitleId)));
  const frames = Array.from(new Set<WinColor>([DEFAULT_FRAME, ...(Array.isArray(o.frames) ? o.frames : []).filter(isFrameId)]));
  return Object.freeze({
    titles,
    frames,
    title: isTitleId(o.title) && titles.includes(o.title) ? o.title : null,
    frame: isFrameId(o.frame) && frames.includes(o.frame) ? o.frame : DEFAULT_FRAME,
  });
}

/** 남이 보낸 꾸밈 값(방 데이터)을 화면에 그려도 되는 값으로 — 모르는 id 는 기본으로 떨어진다. */
export function sanitizeLook(raw: unknown): CosmeticLook {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<CosmeticLook>;
  return { title: isTitleId(o.title) ? o.title : null, frame: isFrameId(o.frame) ? o.frame : DEFAULT_FRAME };
}

function defaultStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export class CosmeticsService {
  private state: Cosmetics;
  private listeners = new Set<Listener>();
  /** [FIX-ACCOUNT-SCOPE] 바인딩된 계정 키. null 이면 바인딩 전 — 예전처럼 전역 키를 쓴다. */
  private accountKey: string | null = null;
  /** [FIX-ACCOUNT-SCOPE] 저장소가 없을 때 계정별 값을 이 탭 메모리에만 나눠 둔다. */
  private memoryByAccount = new Map<string, Cosmetics>();

  /** @param storage·wallet 테스트가 갈아끼울 때만 넘긴다. */
  constructor(
    private readonly storage: Storage | null = defaultStorage(),
    private readonly wallet: WalletService = walletService,
  ) {
    this.state = this.load();
    // [FIX-MULTI-TAB] 다른 탭이 산·끼운 것을 이 탭도 따라간다(WalletService 와 같은 방식).
    if (storage && typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      window.addEventListener('storage', (e) => {
        if (e.key !== null && e.key !== this.storageKey()) return;
        this.syncFromStorage();
      });
    }
  }

  /** 지금 읽고 쓰는 키 — 바인딩 전엔 전역 키, 바인딩 뒤엔 계정 키. */
  private storageKey(): string {
    return this.accountKey === null ? COSMETICS_STORAGE_KEY : accountScopedKey(COSMETICS_STORAGE_KEY, this.accountKey);
  }

  /**
   * [FIX-MULTI-TAB] 저장소의 현재 값을 메모리로 가져온다. 예전엔 commit 이 이 탭의 낡은 메모리 값을 통째로 써서,
   * 다른 탭에서 (재화를 내고) 산 칭호·테두리가 이 탭의 다음 구매·끼우기에 덮여 사라졌다.
   * 구매·끼우기는 이걸 먼저 불러 최신 값 위에서 고친다. 키가 없거나 깨졌으면 메모리 값을 그대로 둔다.
   */
  private syncFromStorage(): void {
    if (!this.storage) return;
    let raw: string | null;
    try { raw = this.storage.getItem(this.storageKey()); } catch { return; }
    if (raw === null) return;
    let next: Cosmetics;
    try { next = sanitizeCosmetics(JSON.parse(raw)); } catch { return; }
    if (JSON.stringify(next) === JSON.stringify(this.state)) return;
    this.state = next;
    this.listeners.forEach(l => l());
  }

  private load(): Cosmetics {
    if (!this.storage) return EMPTY;
    try {
      const raw = this.storage.getItem(COSMETICS_STORAGE_KEY);
      return raw ? sanitizeCosmetics(JSON.parse(raw)) : EMPTY;
    } catch {
      console.warn('[CosmeticsService] 세이브를 읽지 못해 기본값으로 시작');
      return EMPTY;
    }
  }

  /** [FIX-ACCOUNT-SCOPE] 계정별 세이브를 읽는다(없으면 1회 이관 — 전역 키는 읽기만). 멱등. */
  private loadAccount(storage: Storage, accountKey: string): Cosmetics {
    const key = accountScopedKey(COSMETICS_STORAGE_KEY, accountKey);
    let raw: string | null;
    try { raw = storage.getItem(key); } catch { return EMPTY; }
    if (raw !== null) {
      try { return sanitizeCosmetics(JSON.parse(raw)); }
      catch {
        // 전역에서 다시 가져오지 않는다(지갑과 같은 원칙).
        console.warn('[CosmeticsService] 계정 세이브 손상 — 기본값으로 시작');
        return EMPTY;
      }
    }
    const marker = claimedMarkerKey(COSMETICS_STORAGE_KEY);
    let claimedBy: string | null = null;
    try { claimedBy = storage.getItem(marker); } catch { return EMPTY; }
    // [FIX-DEVICE-HANDOVER] device 가 가져가 있던 기기에 처음 온 실계정 → device 세이브를 옮겨 받는다(지갑과 같은 규칙).
    if (inheritsDeviceSave(claimedBy, accountKey)) {
      const deviceKey = accountScopedKey(COSMETICS_STORAGE_KEY, DEVICE_ACCOUNT_KEY);
      let inherited: Cosmetics = EMPTY;
      try {
        const deviceRaw = storage.getItem(deviceKey);
        if (deviceRaw !== null) inherited = sanitizeCosmetics(JSON.parse(deviceRaw));
      } catch {
        console.warn('[CosmeticsService] device 세이브를 읽지 못해 기본값으로 물려받음');
      }
      try {
        // 계정 세이브 → '가져감' 표시 → device 삭제 순.
        storage.setItem(key, JSON.stringify({ version: 1, ...inherited }));
        storage.setItem(marker, accountKey);
        storage.removeItem(deviceKey);
      } catch (e) {
        console.warn('[CosmeticsService] device 세이브 물려받기 저장 실패(다음 실행에 다시 시도)', e);
      }
      return inherited;
    }
    if (claimedBy !== null && claimedBy !== accountKey) return EMPTY;

    const copied = this.load(); // 전역 키를 읽기만 한다
    try {
      // 계정 세이브를 먼저, 성공했을 때만 '가져감' 표시.
      storage.setItem(key, JSON.stringify({ version: 1, ...copied }));
      storage.setItem(marker, accountKey);
    } catch (e) {
      console.warn('[CosmeticsService] 계정 이관 저장 실패(다음 실행에 다시 이관)', e);
    }
    return copied;
  }

  /**
   * [FIX-ACCOUNT-SCOPE] 이 계정의 꾸미기로 갈아 끼운다. 규칙은 WalletService.bindAccount 와 같다
   * (null 은 무시, 같은 키는 no-op, 새 키면 교체 후 통지).
   */
  bindAccount(accountKey: string | null): void {
    if (accountKey === null || accountKey === this.accountKey) return;
    if (this.accountKey !== null && !this.storage) this.memoryByAccount.set(this.accountKey, this.state);
    const next = this.storage
      ? this.loadAccount(this.storage, accountKey)
      : (this.memoryByAccount.get(accountKey) ?? EMPTY);
    this.accountKey = accountKey;
    // 새 스냅샷 객체 — get() 참조가 바뀌어야 useSyncExternalStore 가 다시 그린다.
    this.state = sanitizeCosmetics(next);
    this.listeners.forEach(l => l());
  }

  // ─── 조회 / 구독 (useSyncExternalStore 계약) ──────────────────────────────
  /** 바뀔 때만 참조가 바뀌는 불변 스냅샷. */
  get(): Cosmetics { return this.state; }
  /** 지금 끼운 모습. */
  getLook(): CosmeticLook { return { title: this.state.title, frame: this.state.frame }; }

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => { this.listeners.delete(l); };
  }

  // ─── 구매 ─────────────────────────────────────────────────────────────────
  /** 칭호 사기(코인). 산 직후 바로 끼운다 — 사 놓고 어디서 끼우는지 찾게 만들지 않는다. */
  buyTitle(id: string): BuyResult {
    const item = TITLES.find(t => t.id === id);
    if (!item) return 'unknown';
    this.syncFromStorage(); // [FIX-MULTI-TAB]
    if (this.state.titles.includes(id)) return 'owned';
    if (!this.wallet.spend({ coins: item.price })) return 'poor';
    this.commit({ ...this.state, titles: [...this.state.titles, id], title: id });
    return 'ok';
  }

  /** 테두리 사기(별조각). 산 직후 바로 끼운다. */
  buyFrame(id: WinColor): BuyResult {
    const item = FRAMES.find(f => f.id === id);
    if (!item) return 'unknown';
    this.syncFromStorage(); // [FIX-MULTI-TAB]
    if (this.state.frames.includes(id)) return 'owned';
    if (!this.wallet.spend({ starShards: item.price })) return 'poor';
    this.commit({ ...this.state, frames: [...this.state.frames, id], frame: id });
    return 'ok';
  }

  /** 싱글에서 `wave` 를 막았다 — 그 웨이브의 칭호를 처음 받는 것이면 id 를 돌려준다. 끼우는 것은 본인이 고른다. */
  earnWaveTitle(wave: number): string | null {
    const item = WAVE_TITLES.find(t => t.wave === wave);
    if (!item) return null;
    this.syncFromStorage(); // [FIX-MULTI-TAB]
    if (this.state.titles.includes(item.id)) return null;
    this.commit({ ...this.state, titles: [...this.state.titles, item.id] });
    return item.id;
  }

  // ─── 끼우기 ───────────────────────────────────────────────────────────────
  /** 칭호 끼우기. null 이면 뗀다. 가지지 않은 것은 못 끼운다. */
  equipTitle(id: string | null): boolean {
    this.syncFromStorage(); // [FIX-MULTI-TAB]
    if (id !== null && !this.state.titles.includes(id)) return false;
    if (this.state.title !== id) this.commit({ ...this.state, title: id });
    return true;
  }

  equipFrame(id: WinColor): boolean {
    this.syncFromStorage(); // [FIX-MULTI-TAB]
    if (!this.state.frames.includes(id)) return false;
    if (this.state.frame !== id) this.commit({ ...this.state, frame: id });
    return true;
  }

  /** 클라우드 백업 복원용 — 통째로 덮어쓴다(값은 다시 걸러낸다). */
  replace(next: unknown): void {
    this.commit(sanitizeCosmetics(next));
  }

  private commit(next: Cosmetics): void {
    this.state = sanitizeCosmetics(next);
    if (this.storage) {
      // [FIX-ACCOUNT-SCOPE] 바인딩됐으면 그 계정 키에만 쓴다. 바인딩 전엔 예전 그대로 전역 키.
      const key = this.storageKey();
      try { this.storage.setItem(key, JSON.stringify({ version: 1, ...this.state })); }
      catch (e) { console.warn('[CosmeticsService] 저장 실패', e); }
    }
    this.listeners.forEach(l => l());
  }
}

export const cosmeticsService = new CosmeticsService();
