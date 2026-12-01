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
// ─────────────────────────────────────────────────────────────────────────────

import { DEFAULT_FRAME, FRAMES, TITLES, isFrameId, isTitleId } from '../data/cosmetics';
import type { WinColor } from '../styles/pixel';
import { WalletService, walletService } from './WalletService';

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

  /** @param storage·wallet 테스트가 갈아끼울 때만 넘긴다. */
  constructor(
    private readonly storage: Storage | null = defaultStorage(),
    private readonly wallet: WalletService = walletService,
  ) {
    this.state = this.load();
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
    if (this.state.titles.includes(id)) return 'owned';
    if (!this.wallet.spend({ coins: item.price })) return 'poor';
    this.commit({ ...this.state, titles: [...this.state.titles, id], title: id });
    return 'ok';
  }

  /** 테두리 사기(별조각). 산 직후 바로 끼운다. */
  buyFrame(id: WinColor): BuyResult {
    const item = FRAMES.find(f => f.id === id);
    if (!item) return 'unknown';
    if (this.state.frames.includes(id)) return 'owned';
    if (!this.wallet.spend({ starShards: item.price })) return 'poor';
    this.commit({ ...this.state, frames: [...this.state.frames, id], frame: id });
    return 'ok';
  }

  // ─── 끼우기 ───────────────────────────────────────────────────────────────
  /** 칭호 끼우기. null 이면 뗀다. 가지지 않은 것은 못 끼운다. */
  equipTitle(id: string | null): boolean {
    if (id !== null && !this.state.titles.includes(id)) return false;
    if (this.state.title !== id) this.commit({ ...this.state, title: id });
    return true;
  }

  equipFrame(id: WinColor): boolean {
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
      try { this.storage.setItem(COSMETICS_STORAGE_KEY, JSON.stringify({ version: 1, ...this.state })); }
      catch (e) { console.warn('[CosmeticsService] 저장 실패', e); }
    }
    this.listeners.forEach(l => l());
  }
}

export const cosmeticsService = new CosmeticsService();
