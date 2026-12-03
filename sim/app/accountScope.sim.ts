// sim/app/accountScope.sim.ts
// 계정별 지갑·꾸미기 테스트 — [FIX-ACCOUNT-SCOPE].
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/accountScope.sim.ts
//
// 예전엔 코인·별조각·칭호·명패가 기기 전역 키 하나라, 같은 기기에서 계정을 바꾸면 앞 계정 것을 그대로 썼다.
//
// 고정하는 계약:
//   1) 전역 세이브는 처음 바인딩된 계정 하나만 가져간다(복사) — 전역 키 원문은 한 바이트도 안 바뀐다
//   2) 다른 계정은 0 / 0(꾸미기는 기본값)에서 시작
//   3) 계정을 오가도 각자 값이 유지된다
//   4) bindAccount(null) 은 아무것도 바꾸지 않는다
//   5) 옛 카드 키만 있는 기기 → 첫 계정이 이관 받고, 옛 키는 그대로
//   6) resolveAccountKey: 실계정 → uid(+owner 기록), 오프라인+owner → owner, 오프라인+없음 → 'device'
//   7) 꾸미기: A 가 산 칭호가 B 에 없다, 구매는 바인딩된 지갑에서 깎는다
//   8) 이관은 멱등이고, 손상된 계정 세이브는 전역에서 다시 가져오지 않는다
//   9) 오프라인('device')으로 먼저 놀던 기기 → 처음 로그인한 실계정이 device 세이브를 물려받는다(옮김 — 복제 없음)
import { describe, it, expect } from 'vitest';
import {
  WalletService, WALLET_STORAGE_KEY, LEGACY_CARD_STORAGE_KEY, accountScopedKey, claimedMarkerKey, loadAccountWallet,
} from '../../src/services/WalletService';
import { CosmeticsService, COSMETICS_STORAGE_KEY } from '../../src/services/CosmeticsService';
import { resolveAccountKey, ACCOUNT_OWNER_KEY, DEVICE_ACCOUNT_KEY } from '../../src/services/accountScope';
import { TITLES, DEFAULT_FRAME } from '../../src/data/cosmetics';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const globalWallet = (coins: number, starShards: number) => JSON.stringify({ version: 1, coins, starShards });

describe('계정별 지갑', () => {
  it('① 전역 100코인 → A 바인딩 → A=100, 전역 원문 불변, claimed 기록', () => {
    const storage = new MemoryStorage();
    const original = globalWallet(100, 7);
    storage.setItem(WALLET_STORAGE_KEY, original);
    const w = new WalletService(storage);
    w.bindAccount('A');
    expect(w.getWallet()).toEqual({ coins: 100, starShards: 7 });
    expect(storage.getItem(WALLET_STORAGE_KEY)).toBe(original);
    expect(storage.getItem(claimedMarkerKey(WALLET_STORAGE_KEY))).toBe('A');
    expect(storage.getItem(accountScopedKey(WALLET_STORAGE_KEY, 'A'))).not.toBeNull();

    // 바인딩 뒤에 번 것은 계정 키에만 — 전역 키는 여전히 그대로
    w.grantRewards({ coins: 1 });
    expect(storage.getItem(WALLET_STORAGE_KEY)).toBe(original);
  });

  it('② 다른 계정 B 는 0 / 0 에서 시작, ③ 오가도 각자 값이 유지된다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(100, 0));
    const w = new WalletService(storage);
    w.bindAccount('A');
    w.grantRewards({ coins: 50 });
    w.bindAccount('B');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });
    w.grantRewards({ starShards: 3 });
    w.bindAccount('A');
    expect(w.getWallet()).toEqual({ coins: 150, starShards: 0 });
    w.bindAccount('B');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 3 });

    // 새로고침(서비스 새로 생성) 뒤에도 같다
    const w2 = new WalletService(storage);
    w2.bindAccount('A');
    expect(w2.getWallet()).toEqual({ coins: 150, starShards: 0 });
  });

  it('④ bindAccount(null) 은 상태·참조를 바꾸지 않고, 같은 키 재바인딩은 통지도 없다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(30, 0));
    const w = new WalletService(storage);
    w.bindAccount('A');
    let calls = 0;
    w.subscribe(() => { calls++; });
    const before = w.getWallet();
    w.bindAccount(null);
    w.bindAccount('A');
    expect(w.getWallet()).toBe(before);
    expect(calls).toBe(0);
    expect(w.getBoundAccount()).toBe('A');

    // 바인딩이 바뀌면 새 참조 + 통지(useSyncExternalStore 가 다시 그린다)
    w.bindAccount('B');
    expect(w.getWallet()).not.toBe(before);
    expect(calls).toBe(1);
  });

  it('⑤ 옛 카드 키만 있는 기기 → 첫 계정이 이관 받고, 옛 키·전역 키는 건드리지 않는다', () => {
    const storage = new MemoryStorage();
    const legacy = JSON.stringify({ version: 1, wallet: { coins: 1234, starShards: 56 }, collection: {} });
    storage.setItem(LEGACY_CARD_STORAGE_KEY, legacy);

    // 계정 이관 함수만 — 전역 키를 거치지 않고 옛 키에서 곧장 읽으며, 전역 키를 만들지도 않는다
    expect(loadAccountWallet(storage, 'A')).toEqual({ coins: 1234, starShards: 56 });
    expect(storage.getItem(LEGACY_CARD_STORAGE_KEY)).toBe(legacy);
    expect(storage.getItem(WALLET_STORAGE_KEY)).toBeNull();
    expect(storage.getItem(claimedMarkerKey(WALLET_STORAGE_KEY))).toBe('A');

    // 실제 앱 경로(서비스 생성 = 예전 전역 이관 → 바인딩)
    const fresh = new MemoryStorage();
    fresh.setItem(LEGACY_CARD_STORAGE_KEY, legacy);
    const w = new WalletService(fresh);
    w.bindAccount('B');
    expect(w.getWallet()).toEqual({ coins: 1234, starShards: 56 });
    w.bindAccount('C');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 }); // 이미 B 가 가져갔다
    expect(fresh.getItem(LEGACY_CARD_STORAGE_KEY)).toBe(legacy);
  });

  it('⑧ 이관은 멱등이고, 손상된 계정 세이브는 전역에서 다시 가져오지 않는다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(100, 0));
    for (let i = 0; i < 3; i++) {
      const w = new WalletService(storage);
      w.bindAccount('A');
      expect(w.getWallet()).toEqual({ coins: 100, starShards: 0 });
    }
    storage.setItem(accountScopedKey(WALLET_STORAGE_KEY, 'A'), '{broken');
    const w = new WalletService(storage);
    w.bindAccount('A');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });
  });

  it('바인딩 전에는 예전과 똑같이 전역 키를 읽고 쓴다(시뮬 경로)', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(10, 0));
    const w = new WalletService(storage);
    w.grantRewards({ coins: 5 });
    expect(JSON.parse(storage.getItem(WALLET_STORAGE_KEY)!).coins).toBe(15);
    expect(storage.getItem(claimedMarkerKey(WALLET_STORAGE_KEY))).toBeNull();
  });

  it('저장소가 없어도(시크릿 모드) 계정끼리 탭 메모리에서 나뉜다', () => {
    const w = new WalletService(null);
    w.bindAccount('A');
    w.grantRewards({ coins: 9 });
    w.bindAccount('B');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });
    w.bindAccount('A');
    expect(w.getWallet()).toEqual({ coins: 9, starShards: 0 });
  });

  it('⑨ 오프라인(device)으로 먼저 놀던 기기 → 처음 로그인한 실계정이 device 지갑을 물려받는다(옮김 — 복제 없음)', () => {
    const storage = new MemoryStorage();
    const original = globalWallet(100, 7);
    storage.setItem(WALLET_STORAGE_KEY, original);

    // 업데이트 뒤 첫 세션이 오프라인 — device 가 전역 세이브를 가져가고, 거기서 20코인을 더 번다
    const w = new WalletService(storage);
    w.bindAccount(DEVICE_ACCOUNT_KEY);
    w.grantRewards({ coins: 20 });
    expect(storage.getItem(claimedMarkerKey(WALLET_STORAGE_KEY))).toBe(DEVICE_ACCOUNT_KEY);

    // 그 뒤 실계정으로 로그인 — 예전(전역 지갑)처럼 재화가 따라와야 한다. 0 / 0 이면 유저에겐 "코인이 사라졌다".
    w.bindAccount('u1');
    expect(w.getWallet()).toEqual({ coins: 120, starShards: 7 });
    expect(storage.getItem(claimedMarkerKey(WALLET_STORAGE_KEY))).toBe('u1');
    expect(storage.getItem(accountScopedKey(WALLET_STORAGE_KEY, DEVICE_ACCOUNT_KEY))).toBeNull(); // 옮겼다 — 남기지 않는다
    expect(storage.getItem(WALLET_STORAGE_KEY)).toBe(original); // 전역 원문은 여전히 그대로

    // 두 번째 실계정·다시 온 device 는 0 / 0 — 한 기기의 재화가 복제되지 않는다
    w.bindAccount('u2');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });
    w.bindAccount(DEVICE_ACCOUNT_KEY);
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });

    // 새로고침 뒤에도 u1 의 것
    const w2 = new WalletService(storage);
    w2.bindAccount('u1');
    expect(w2.getWallet()).toEqual({ coins: 120, starShards: 7 });
  });

  it('⑨-2 실계정이 먼저 가져간 기기에서는 device 가 아무것도 물려받지도, 물려주지도 않는다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(100, 0));
    const w = new WalletService(storage);
    w.bindAccount('u1');
    w.bindAccount(DEVICE_ACCOUNT_KEY);
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 });
    w.grantRewards({ coins: 5 });
    w.bindAccount('u2');
    expect(w.getWallet()).toEqual({ coins: 0, starShards: 0 }); // claimed 는 u1 — device 의 5코인은 device 에 남는다
    w.bindAccount(DEVICE_ACCOUNT_KEY);
    expect(w.getWallet()).toEqual({ coins: 5, starShards: 0 });
    w.bindAccount('u1');
    expect(w.getWallet()).toEqual({ coins: 100, starShards: 0 });
  });
});

describe('resolveAccountKey', () => {
  it('⑥ 실계정 → uid + owner 기록, 오프라인+owner → owner, 오프라인+없음 → device, null → null', () => {
    const fresh = new MemoryStorage();
    expect(resolveAccountKey({ uid: 'offline-1' }, true, fresh)).toBe(DEVICE_ACCOUNT_KEY);
    expect(fresh.getItem(ACCOUNT_OWNER_KEY)).toBeNull(); // 오프라인은 owner 를 쓰지 않는다

    expect(resolveAccountKey({ uid: 'u1' }, false, fresh)).toBe('u1');
    expect(fresh.getItem(ACCOUNT_OWNER_KEY)).toBe('u1');
    expect(resolveAccountKey({ uid: 'offline-2' }, true, fresh)).toBe('u1');

    expect(resolveAccountKey(null, false, fresh)).toBeNull();
    expect(resolveAccountKey(null, true, fresh)).toBeNull();
    expect(resolveAccountKey({ uid: 'u2' }, false, null)).toBe('u2'); // 저장소 없어도 동작
  });
});

describe('계정별 꾸미기', () => {
  const title = TITLES[0];

  it('⑦ A 가 산 칭호가 B 에 없고, 구매는 바인딩된 지갑에서 깎인다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(title.price * 2, 0));
    const globalCos = JSON.stringify({ version: 1, titles: [], frames: [DEFAULT_FRAME], title: null, frame: DEFAULT_FRAME });
    storage.setItem(COSMETICS_STORAGE_KEY, globalCos);
    const wallet = new WalletService(storage);
    const cos = new CosmeticsService(storage, wallet);

    wallet.bindAccount('A'); cos.bindAccount('A');
    expect(cos.buyTitle(title.id)).toBe('ok');
    expect(wallet.getWallet().coins).toBe(title.price);

    wallet.bindAccount('B'); cos.bindAccount('B');
    expect(cos.get().titles).toEqual([]);
    expect(cos.buyTitle(title.id)).toBe('poor');   // B 의 지갑은 0 — A 의 돈으로 사지 못한다
    wallet.grantRewards({ coins: title.price });
    expect(cos.buyTitle(title.id)).toBe('ok');
    expect(wallet.getWallet().coins).toBe(0);

    wallet.bindAccount('A'); cos.bindAccount('A');
    expect(cos.get().titles).toEqual([title.id]);
    expect(wallet.getWallet().coins).toBe(title.price);

    // 전역 원본은 그대로
    expect(storage.getItem(COSMETICS_STORAGE_KEY)).toBe(globalCos);
  });

  it('전역 꾸미기는 첫 계정만 복사해 간다 — 새로고침 뒤에도 같다', () => {
    const storage = new MemoryStorage();
    const globalCos = JSON.stringify({ version: 1, titles: [title.id], frames: [DEFAULT_FRAME], title: title.id, frame: DEFAULT_FRAME });
    storage.setItem(COSMETICS_STORAGE_KEY, globalCos);
    const cos = new CosmeticsService(storage, new WalletService(storage));
    cos.bindAccount('A');
    expect(cos.get().titles).toEqual([title.id]);
    cos.bindAccount('B');
    expect(cos.get()).toEqual({ titles: [], frames: [DEFAULT_FRAME], title: null, frame: DEFAULT_FRAME });
    expect(storage.getItem(claimedMarkerKey(COSMETICS_STORAGE_KEY))).toBe('A');

    const cos2 = new CosmeticsService(storage, new WalletService(storage));
    cos2.bindAccount('A');
    expect(cos2.get().title).toBe(title.id);
    expect(storage.getItem(COSMETICS_STORAGE_KEY)).toBe(globalCos);
  });

  it('⑨ device 로 먼저 놀며 산 칭호도 처음 로그인한 실계정이 물려받는다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, globalWallet(title.price, 0));
    const wallet = new WalletService(storage);
    const cos = new CosmeticsService(storage, wallet);

    wallet.bindAccount(DEVICE_ACCOUNT_KEY); cos.bindAccount(DEVICE_ACCOUNT_KEY);
    expect(cos.buyTitle(title.id)).toBe('ok');
    expect(cos.equipTitle(title.id)).toBe(true);

    wallet.bindAccount('u1'); cos.bindAccount('u1');
    expect(cos.get().titles).toEqual([title.id]);
    expect(cos.get().title).toBe(title.id);
    expect(wallet.getWallet().coins).toBe(0); // 값은 device 에서 이미 치렀다
    expect(storage.getItem(claimedMarkerKey(COSMETICS_STORAGE_KEY))).toBe('u1');
    expect(storage.getItem(accountScopedKey(COSMETICS_STORAGE_KEY, DEVICE_ACCOUNT_KEY))).toBeNull();

    wallet.bindAccount('u2'); cos.bindAccount('u2');
    expect(cos.get().titles).toEqual([]);

    const cos2 = new CosmeticsService(storage, new WalletService(storage));
    cos2.bindAccount('u1');
    expect(cos2.get().title).toBe(title.id);
  });
});
