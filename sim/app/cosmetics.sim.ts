// sim/app/cosmetics.sim.ts
// 꾸미기 상점 계약 테스트 — 코인·별조각의 유일한 소비처라, 여기가 틀리면 재화가 증발하거나 복사된다.
// 실행: npm run sim:cosmetics
//
// 고정하는 계약:
//   1) 사면 정확히 그 가격만큼 깎이고, 산 것이 생기고, 바로 끼워진다
//   2) 모자라면 아무것도 안 깎이고 아무것도 안 생긴다
//   3) 이미 가진 것을 다시 사도 돈이 나가지 않는다(연타·중복 구매)
//   4) 가지지 않은 것은 끼울 수 없다
//   5) 다시 불러와도(새로고침) 가진 것·끼운 것이 그대로다
//   6) 손상되거나 손으로 고친 세이브로는 없는 것을 가질 수 없다
//   7) 품목표의 모든 품목에 한/영 이름이 있다
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { WalletService, WALLET_STORAGE_KEY } from '../../src/services/WalletService';
import { CosmeticsService, COSMETICS_STORAGE_KEY, sanitizeCosmetics, sanitizeLook } from '../../src/services/CosmeticsService';
import { TITLES, WAVE_TITLES, FRAMES, DEFAULT_FRAME } from '../../src/data/cosmetics';

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

/** 지갑에 coins/shards 를 넣은 새 세계. */
function world(coins: number, starShards: number) {
  const storage = new MemoryStorage();
  storage.setItem(WALLET_STORAGE_KEY, JSON.stringify({ version: 1, coins, starShards }));
  const wallet = new WalletService(storage);
  const cosmetics = new CosmeticsService(storage, wallet);
  return { storage, wallet, cosmetics };
}

const cheapTitle = TITLES[0];
const dearTitle = TITLES[TITLES.length - 1];
const paidFrame = FRAMES.find(f => f.price > 0)!;

describe('꾸미기 상점', () => {
  it('처음에는 칭호가 없고 기본 테두리만 가진다', () => {
    const { cosmetics } = world(0, 0);
    expect(cosmetics.get()).toEqual({ titles: [], frames: [DEFAULT_FRAME], title: null, frame: DEFAULT_FRAME });
  });

  it('칭호를 사면 그 가격만큼 코인이 깎이고, 바로 끼워진다', () => {
    const { wallet, cosmetics } = world(1000, 50);
    expect(cosmetics.buyTitle(cheapTitle.id)).toBe('ok');
    expect(wallet.getWallet()).toEqual({ coins: 1000 - cheapTitle.price, starShards: 50 });
    expect(cosmetics.get().titles).toEqual([cheapTitle.id]);
    expect(cosmetics.get().title).toBe(cheapTitle.id);
  });

  it('테두리를 사면 그 가격만큼 별조각이 깎이고, 바로 끼워진다', () => {
    const { wallet, cosmetics } = world(0, 500);
    expect(cosmetics.buyFrame(paidFrame.id)).toBe('ok');
    expect(wallet.getWallet()).toEqual({ coins: 0, starShards: 500 - paidFrame.price });
    expect(cosmetics.get().frame).toBe(paidFrame.id);
    expect(cosmetics.get().frames).toContain(DEFAULT_FRAME); // 기본 테두리는 사라지지 않는다
  });

  it('모자라면 아무것도 깎이지 않고 아무것도 생기지 않는다', () => {
    const { wallet, cosmetics } = world(dearTitle.price - 1, paidFrame.price - 1);
    expect(cosmetics.buyTitle(dearTitle.id)).toBe('poor');
    expect(cosmetics.buyFrame(paidFrame.id)).toBe('poor');
    expect(wallet.getWallet()).toEqual({ coins: dearTitle.price - 1, starShards: paidFrame.price - 1 });
    expect(cosmetics.get().titles).toEqual([]);
    expect(cosmetics.get().frames).toEqual([DEFAULT_FRAME]);
  });

  it('이미 가진 것을 다시 사도 돈이 나가지 않는다', () => {
    const { wallet, cosmetics } = world(5000, 500);
    cosmetics.buyTitle(cheapTitle.id);
    cosmetics.buyFrame(paidFrame.id);
    const after = wallet.getWallet();
    for (let i = 0; i < 5; i++) {
      expect(cosmetics.buyTitle(cheapTitle.id)).toBe('owned');
      expect(cosmetics.buyFrame(paidFrame.id)).toBe('owned');
      expect(cosmetics.buyFrame(DEFAULT_FRAME)).toBe('owned'); // 기본 테두리는 처음부터 가진 것
    }
    expect(wallet.getWallet()).toEqual(after);
    expect(cosmetics.get().titles).toEqual([cheapTitle.id]);
  });

  it('품목표에 없는 것은 살 수 없다', () => {
    const { wallet, cosmetics } = world(99999, 99999);
    expect(cosmetics.buyTitle('nope')).toBe('unknown');
    expect(cosmetics.buyFrame('rainbow' as never)).toBe('unknown');
    expect(wallet.getWallet()).toEqual({ coins: 99999, starShards: 99999 });
  });

  it('가지지 않은 것은 끼울 수 없고, 가진 것은 바꿔 끼우거나 뗄 수 있다', () => {
    const { cosmetics } = world(5000, 500);
    expect(cosmetics.equipTitle(dearTitle.id)).toBe(false);
    expect(cosmetics.equipFrame(paidFrame.id)).toBe(false);
    cosmetics.buyTitle(cheapTitle.id);
    cosmetics.buyTitle(TITLES[1].id);
    expect(cosmetics.get().title).toBe(TITLES[1].id); // 마지막에 산 것이 끼워져 있다
    expect(cosmetics.equipTitle(cheapTitle.id)).toBe(true);
    expect(cosmetics.get().title).toBe(cheapTitle.id);
    expect(cosmetics.equipTitle(null)).toBe(true);
    expect(cosmetics.get().title).toBeNull();
    expect(cosmetics.get().titles).toHaveLength(2); // 떼어도 가진 것은 남는다
    cosmetics.buyFrame(paidFrame.id);
    expect(cosmetics.equipFrame(DEFAULT_FRAME)).toBe(true);
    expect(cosmetics.get().frame).toBe(DEFAULT_FRAME);
  });

  it('다시 불러와도 가진 것·끼운 것·잔액이 그대로다', () => {
    const { storage, cosmetics } = world(5000, 500);
    cosmetics.buyTitle(cheapTitle.id);
    cosmetics.buyFrame(paidFrame.id);
    const wallet2 = new WalletService(storage);
    const cosmetics2 = new CosmeticsService(storage, wallet2);
    expect(cosmetics2.get()).toEqual(cosmetics.get());
    expect(wallet2.getWallet()).toEqual({ coins: 5000 - cheapTitle.price, starShards: 500 - paidFrame.price });
  });

  it('구독자는 바뀔 때만 불린다', () => {
    const { cosmetics } = world(5000, 500);
    let calls = 0;
    const stop = cosmetics.subscribe(() => { calls++; });
    cosmetics.buyTitle(cheapTitle.id);          // 1
    cosmetics.equipTitle(cheapTitle.id);        // 이미 끼운 것 — 변화 없음
    cosmetics.buyTitle(cheapTitle.id);          // owned — 변화 없음
    cosmetics.equipTitle(null);                 // 2
    stop();
    cosmetics.equipTitle(cheapTitle.id);
    expect(calls).toBe(2);
  });

  it('손상되거나 손으로 고친 세이브로는 없는 것을 가질 수 없다', () => {
    expect(sanitizeCosmetics(null)).toEqual({ titles: [], frames: [DEFAULT_FRAME], title: null, frame: DEFAULT_FRAME });
    expect(sanitizeCosmetics({ titles: ['master', 'hacked', 'master', 7], frames: ['gold', 'nope'], title: 'champion', frame: 'red' }))
      // champion 은 가진 목록에 없고, red 도 없다 → 끼운 것은 기본으로 떨어진다
      .toEqual({ titles: ['master'], frames: [DEFAULT_FRAME, 'gold'], title: null, frame: DEFAULT_FRAME });

    const storage = new MemoryStorage();
    storage.setItem(COSMETICS_STORAGE_KEY, '{이건 JSON이 아니다');
    expect(new CosmeticsService(storage, new WalletService(storage)).get().titles).toEqual([]);
  });

  it('남이 보낸 꾸밈 값은 아는 것만 통과시킨다', () => {
    expect(sanitizeLook({ title: 'master', frame: 'gold' })).toEqual({ title: 'master', frame: 'gold' });
    expect(sanitizeLook({ title: '<b>x</b>', frame: 'url(evil)' })).toEqual({ title: null, frame: DEFAULT_FRAME });
    expect(sanitizeLook(undefined)).toEqual({ title: null, frame: DEFAULT_FRAME });
  });

  it('백업 복원은 통째로 덮어쓰되 값은 다시 걸러낸다', () => {
    const { cosmetics } = world(0, 0);
    cosmetics.replace({ titles: ['ace', 'bogus'], frames: ['teal'], title: 'ace', frame: 'teal' });
    expect(cosmetics.get()).toEqual({ titles: ['ace'], frames: [DEFAULT_FRAME, 'teal'], title: 'ace', frame: 'teal' });
  });

  it('품목표: id 가 겹치지 않고, 가격이 오름차순이며, 모든 칭호에 세 언어 이름이 있다', () => {
    expect(new Set(TITLES.map(t => t.id)).size).toBe(TITLES.length);
    expect(new Set(FRAMES.map(f => f.id)).size).toBe(FRAMES.length);
    expect(FRAMES[0]).toEqual({ id: DEFAULT_FRAME, price: 0 });
    for (const list of [TITLES, FRAMES]) {
      for (let i = 1; i < list.length; i++) expect(list[i].price).toBeGreaterThanOrEqual(list[i - 1].price);
    }
    for (const lang of ['ko', 'en', 'ja']) {
      const dict = JSON.parse(readFileSync(new URL(`../../src/i18n/translations/${lang}.json`, import.meta.url), 'utf8'));
      const all = [...TITLES, ...WAVE_TITLES];
      for (const t of all) expect(dict.cosmetics.titles[t.id], `${lang} cosmetics.titles.${t.id}`).toBeTruthy();
      expect(Object.keys(dict.cosmetics.titles).sort()).toEqual(all.map(t => t.id).sort());
    }
  });

  it('50웨이브 뒤의 칭호는 그 웨이브를 막았을 때 한 번만 받고, 살 수는 없다', () => {
    const { cosmetics } = world(0, 0);
    expect(cosmetics.earnWaveTitle(59)).toBeNull();
    expect(cosmetics.equipTitle('wave60')).toBe(false);
    expect(cosmetics.buyTitle('wave60')).toBe('unknown');
    expect(cosmetics.earnWaveTitle(60)).toBe('wave60');
    expect(cosmetics.get().title).toBeNull(); // 끼우는 것은 본인이 고른다
    expect(cosmetics.earnWaveTitle(60)).toBeNull();
    expect(cosmetics.equipTitle('wave60')).toBe(true);
  });
});

// [FIX-MULTI-TAB] 탭 둘이 같은 저장소를 쓸 때 — 한 탭에서 산 것이 다른 탭의 다음 구매로 지워지면 안 된다.
describe('꾸미기 — 탭 두 개', () => {
  it('A 탭에서 산 칭호가 B 탭의 구매·끼우기에 덮이지 않는다', () => {
    const storage = new MemoryStorage();
    storage.setItem(WALLET_STORAGE_KEY, JSON.stringify({ version: 1, coins: 1_000_000, starShards: 1_000_000 }));
    const a = new CosmeticsService(storage, new WalletService(storage));
    const walletB = new WalletService(storage);
    const b = new CosmeticsService(storage, walletB);

    expect(a.buyTitle(cheapTitle.id)).toBe('ok');
    expect(b.buyFrame(paidFrame.id)).toBe('ok');         // 예전엔 B의 낡은 상태로 통째 저장 → A의 칭호가 사라졌다
    expect(b.buyTitle(cheapTitle.id)).toBe('owned');     // 이미 A에서 샀다 — 돈이 또 나가지 않는다
    const reloaded = new CosmeticsService(storage, new WalletService(storage)).get();
    expect(reloaded.titles).toContain(cheapTitle.id);
    expect(reloaded.frames).toContain(paidFrame.id);
    expect(walletB.getWallet().coins).toBe(1_000_000 - cheapTitle.price);
  });
});
