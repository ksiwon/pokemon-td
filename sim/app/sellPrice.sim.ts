// sim/app/sellPrice.sim.ts
// 판매가 단일 출처 — 확인창·버튼 라벨·실제 정산이 같은 식(max(레벨×20, 구매가의 절반))을 쓴다.
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/sellPrice.sim.ts
import { describe, it, expect } from 'vitest';
import { sellPriceOf } from '../../src/store/gameStore';

describe('sellPriceOf', () => {
  it('갓 산 250G 포켓몬(sellValue 125)을 Lv.1 에 팔면 125', () => {
    expect(sellPriceOf({ level: 1, sellValue: 125 })).toBe(125);
  });
  it('레벨가치가 더 크면 레벨가치 (Lv.10, sellValue 25 → 200)', () => {
    expect(sellPriceOf({ level: 10, sellValue: 25 })).toBe(200);
  });
  it('sellValue 가 없으면 레벨×20', () => {
    expect(sellPriceOf({ level: 3, sellValue: undefined as any })).toBe(60);
  });
});
