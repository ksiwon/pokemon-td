// sim/app/wallet.sim.ts
// 지갑 이관 회귀 테스트 — 미니 포켓 삭제(2026-12) 때 코인·별조각을 살려 옮긴 규칙을 고정한다.
// 실행: npm run sim:wallet
//
// 고정하는 계약:
//   1) 옛 카드 세이브(pokemon-td-cards-v1)의 코인/별조각이 새 지갑에 그대로 보인다
//   2) 다시 불러와도(새로고침) 두 번 더해지지 않는다 — 새 키가 생기면 옛 키는 안 본다
//   3) 옛 세이브가 없으면 0 / 0
//   4) 옛 키는 읽기만 한다 — 이관 뒤에도 바이트 하나 안 바뀐다
//   5) 이관 뒤 번 재화가 다음 로드에 유지되고, 옛 키 값으로 되돌아가지 않는다
//   6) spend는 모자라면 아무것도 안 깎는다
import { describe, it, expect } from 'vitest';
import {
  WalletService, loadWallet, WALLET_STORAGE_KEY, LEGACY_CARD_STORAGE_KEY,
} from '../../src/services/WalletService';

/** 테스트마다 새 저장소 — 전역 localStorage(부트스트랩 폴리필)를 건드리지 않는다. */
class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

/** 미니 포켓 시절 CardService가 실제로 쓰던 모양(필드 일부 생략 — 지갑 이관과 무관). */
const legacyCardSave = (coins: number, starShards: number) => JSON.stringify({
  version: 1,
  wallet: { coins, starShards },
  collection: { 25: { pokemonId: 25, stars: 3, copies: 1, obtainedAt: 1, isNew: false } },
  packPity: 4,
  stats: { packsOpened: 12, totalPulls: 60 },
  towerProgress: 7,
  deck: [{ pokemonId: 25, row: 'front', slot: 0 }],
});

describe('지갑 이관 (pokemon-td-cards-v1 → pokemon-td-wallet-v1)', () => {
  it('옛 세이브 1234/56 → 지갑 1234/56, 다시 불러도 두 배가 되지 않는다', () => {
    const storage = new MemoryStorage();
    const legacy = legacyCardSave(1234, 56);
    storage.setItem(LEGACY_CARD_STORAGE_KEY, legacy);

    const first = new WalletService(storage).getWallet();
    expect(first).toEqual({ coins: 1234, starShards: 56 });
    expect(storage.getItem(WALLET_STORAGE_KEY)).not.toBeNull();

    // 새로고침 = 서비스를 새로 만든다. 두 키가 다 있는 상태.
    const second = new WalletService(storage).getWallet();
    expect(second).toEqual({ coins: 1234, starShards: 56 });
    const third = loadWallet(storage);
    expect(third).toEqual({ coins: 1234, starShards: 56 });

    // 옛 키는 그대로(읽기 전용)
    expect(storage.getItem(LEGACY_CARD_STORAGE_KEY)).toBe(legacy);
    console.log(`  옛 세이브 1234/56 → 1회차 ${first.coins}/${first.starShards}, 2회차 ${second.coins}/${second.starShards}`);
  });

  it('옛 세이브가 없으면 0 / 0', () => {
    const storage = new MemoryStorage();
    expect(new WalletService(storage).getWallet()).toEqual({ coins: 0, starShards: 0 });
  });

  it('이관 뒤 번·쓴 재화가 유지되고 옛 값으로 되돌아가지 않는다', () => {
    const storage = new MemoryStorage();
    storage.setItem(LEGACY_CARD_STORAGE_KEY, legacyCardSave(1234, 56));

    const w = new WalletService(storage);
    w.grantRewards({ coins: 350, starShards: 50 });   // 싱글 클리어 보너스와 같은 액수
    expect(w.spend({ coins: 100 })).toBe(true);
    expect(w.getWallet()).toEqual({ coins: 1484, starShards: 106 });

    const reloaded = new WalletService(storage).getWallet();
    expect(reloaded).toEqual({ coins: 1484, starShards: 106 });
  });

  it('spend는 하나라도 모자라면 아무것도 깎지 않는다', () => {
    const storage = new MemoryStorage();
    const w = new WalletService(storage);
    w.grantRewards({ coins: 50, starShards: 2 });
    expect(w.spend({ coins: 10, starShards: 5 })).toBe(false);
    expect(w.getWallet()).toEqual({ coins: 50, starShards: 2 });
    expect(w.spend({ coins: 50, starShards: 2 })).toBe(true);
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });
  });

  it('구독자는 바뀔 때만 새 스냅샷을 받는다 (useSyncExternalStore 계약)', () => {
    const w = new WalletService(new MemoryStorage());
    const before = w.getWallet();
    expect(w.getWallet()).toBe(before);              // 안 바뀌면 같은 참조
    let calls = 0;
    const off = w.subscribe(() => { calls++; });
    w.grantRewards({ coins: 0 });                     // 변화 없음 → 통지 없음
    w.grantRewards({ coins: 5 });
    off();
    w.grantRewards({ coins: 5 });
    expect(calls).toBe(1);
    expect(w.getWallet()).not.toBe(before);
  });

  it('손상된 옛 세이브·이상한 숫자는 0으로 막는다', () => {
    const broken = new MemoryStorage();
    broken.setItem(LEGACY_CARD_STORAGE_KEY, '{not json');
    expect(new WalletService(broken).getWallet()).toEqual({ coins: 0, starShards: 0 });

    const weird = new MemoryStorage();
    weird.setItem(LEGACY_CARD_STORAGE_KEY, JSON.stringify({ wallet: { coins: -5, starShards: 'lots' } }));
    expect(new WalletService(weird).getWallet()).toEqual({ coins: 0, starShards: 0 });

    // 저장소가 아예 없어도(시크릿 모드 등) 메모리에서 돈다
    const mem = new WalletService(null);
    mem.grantRewards({ coins: 3 });
    expect(mem.getWallet()).toEqual({ coins: 3, starShards: 0 });
  });
});

// [FIX-MULTI-TAB] 같은 저장소를 쓰는 서비스 둘 = 같은 브라우저의 탭 둘. 예전엔 탭마다 처음 읽은 값을 들고 있다가
//   통째로 setItem 해서, 한 탭에서 번 재화가 다른 탭의 다음 지급·차감에 덮여 사라졌다.
describe('지갑 — 탭 두 개', () => {
  it('한 탭에서 번 재화가 다른 탭의 지급·차감에 덮이지 않는다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, JSON.stringify({ version: 1, coins: 100, starShards: 10 }));
    const tabA = new WalletService(storage);
    const tabB = new WalletService(storage);

    tabA.grantRewards({ coins: 50 });                  // A: 150
    tabB.grantRewards({ coins: 5, starShards: 1 });     // B는 100을 들고 있었다 — 예전엔 105로 덮었다
    expect(tabB.getWallet()).toEqual({ coins: 155, starShards: 11 });

    expect(tabA.spend({ coins: 155 })).toBe(true);      // A가 저장소 최신 값(155)으로 판정
    expect(tabB.spend({ coins: 1 })).toBe(false);       // B는 이미 다 쓴 걸 다시 쓰지 못한다
    expect(new WalletService(storage).getWallet()).toEqual({ coins: 0, starShards: 11 });
  });

  it('저장소 값이 깨졌거나 사라졌으면 메모리 값을 0으로 덮지 않는다', () => {
    const storage = new MemoryStorage();
    const w = new WalletService(storage);
    w.grantRewards({ coins: 30 });
    storage.setItem(WALLET_STORAGE_KEY, '{broken');
    w.grantRewards({ coins: 1 });
    expect(w.getWallet()).toEqual({ coins: 31, starShards: 0 });
    storage.removeItem(WALLET_STORAGE_KEY);
    w.grantRewards({ coins: 1 });
    expect(w.getWallet()).toEqual({ coins: 32, starShards: 0 });
  });
});
