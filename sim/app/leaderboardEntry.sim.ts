// sim/app/leaderboardEntry.sim.ts
// 리더보드 쓰기 병합 회귀 테스트 — 첫 기록이 undefined 필드로 거부되던 버그(S1)와
// 빠른 클리어가 최고 웨이브를 되돌리던 버그(S2)를 고정한다.
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/leaderboardEntry.sim.ts
import { describe, it, expect } from 'vitest';
import { buildLeaderboardWrite, MIN_CLEAR_TIME_MS } from '../../src/services/leaderboardEntry';

const base = { userId: 'u1', userName: '테스터', mapId: 'map1', rating: 1200, now: 1_700_000_000_000 };
const noUndefined = (o: Record<string, unknown>) => !Object.values(o).includes(undefined);

describe('buildLeaderboardWrite — 문서 없음 (첫 기록)', () => {
  it('clearTime undefined → clearTime 키가 없고 undefined 값도 없다', () => {
    const r = buildLeaderboardWrite(null, { ...base, highestWave: 10 })!;
    expect(r).not.toBeNull();
    expect('clearTime' in r).toBe(false);
    expect(noUndefined(r)).toBe(true);
    expect(r).toMatchObject({ userId: 'u1', mapId: 'map1', highestWave: 10, timestamp: base.now, rating: 1200 });
  });

  it('clearTime 1_800_000 → 포함', () => {
    const r = buildLeaderboardWrite(null, { ...base, highestWave: 50, clearTime: 1_800_000 })!;
    expect(r.clearTime).toBe(1_800_000);
    expect(noUndefined(r)).toBe(true);
  });

  it.each([0, 1000, NaN, -5, MIN_CLEAR_TIME_MS - 1])('무효 clearTime %s → 키 없음', (bad) => {
    const r = buildLeaderboardWrite(null, { ...base, highestWave: 5, clearTime: bad })!;
    expect('clearTime' in r).toBe(false);
  });

  it('하한(180000)은 포함한다', () => {
    const r = buildLeaderboardWrite(null, { ...base, highestWave: 5, clearTime: MIN_CLEAR_TIME_MS })!;
    expect(r.clearTime).toBe(MIN_CLEAR_TIME_MS);
  });

  it('rating 이 number 가 아니면 필드를 뺀다', () => {
    const r = buildLeaderboardWrite(null, { ...base, rating: undefined, highestWave: 5 })!;
    expect('rating' in r).toBe(false);
    expect(noUndefined(r)).toBe(true);
  });
});

describe('buildLeaderboardWrite — 기존 문서 있음', () => {
  const existing = { userId: 'u1', userName: '옛이름', mapId: 'map1', highestWave: 72, clearTime: 2_400_000, timestamp: 1, rating: 1000 };

  it('더 빠른 클리어(50웨이브)가 최고 웨이브 72를 되돌리지 않는다 (S2)', () => {
    const r = buildLeaderboardWrite(existing, { ...base, highestWave: 50, clearTime: 2_100_000 })!;
    expect(r.highestWave).toBe(72);
    expect(r.clearTime).toBe(2_100_000);
    expect(r.userName).toBe('테스터');
    expect(r.timestamp).toBe(base.now);
    expect(noUndefined(r)).toBe(true);
  });

  it('느린 클리어 + 같은 웨이브 → null (쓰기 생략)', () => {
    expect(buildLeaderboardWrite(existing, { ...base, highestWave: 50, clearTime: 2_900_000 })).toBeNull();
  });

  it('동일 입력 → null', () => {
    expect(buildLeaderboardWrite(existing, { ...base, highestWave: 72, clearTime: 2_400_000 })).toBeNull();
  });

  it('웨이브만 갱신 → 기존 clearTime 유지', () => {
    const r = buildLeaderboardWrite(existing, { ...base, highestWave: 80 })!;
    expect(r.highestWave).toBe(80);
    expect(r.clearTime).toBe(2_400_000);
  });

  it('더 낮은 웨이브·시간 없음 → null', () => {
    expect(buildLeaderboardWrite(existing, { ...base, highestWave: 30 })).toBeNull();
  });

  it.each([null, 0])('기존 clearTime %s + 웨이브만 갱신 → clearTime 키 없음', (bad) => {
    const r = buildLeaderboardWrite({ ...existing, clearTime: bad }, { ...base, highestWave: 90 })!;
    expect(r.highestWave).toBe(90);
    expect('clearTime' in r).toBe(false);
    expect(noUndefined(r)).toBe(true);
  });

  it('기존 clearTime 이 무효(0)면 웨이브가 같아도 걷어내는 쓰기를 한다', () => {
    const r = buildLeaderboardWrite({ ...existing, clearTime: 0 }, { ...base, highestWave: 10 })!;
    expect(r).not.toBeNull();
    expect('clearTime' in r).toBe(false);
  });

  it('기존 문서에 undefined 값이 섞여 있어도 결과에는 없다', () => {
    const r = buildLeaderboardWrite({ ...existing, rating: undefined }, { ...base, rating: undefined, highestWave: 99 })!;
    expect(noUndefined(r)).toBe(true);
    expect('rating' in r).toBe(false);
  });

  it('기존 문서에 clearTime 이 없고 클리어가 들어오면 추가된다', () => {
    const { clearTime: _drop, ...noTime } = existing;
    const r = buildLeaderboardWrite(noTime, { ...base, highestWave: 50, clearTime: 1_500_000 })!;
    expect(r.clearTime).toBe(1_500_000);
    expect(r.highestWave).toBe(72);
  });
});
