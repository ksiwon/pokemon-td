// sim/multi2/roomDeletion.sim.ts
// 판이 사라지거나 여러 사람이 한꺼번에 나갈 때(감사 2026-12-25 B01). 실행: npm run sim:2p
//   [V1] 승부가 나기 전에 판이 사라지면 — 남은 사람의 레이팅이 깎이지 않는다
//   [V2] 내 순위가 정해진 뒤에 사라지면 — 그 순위대로 정산한다
//   [V3] 끊겨 있던 사람(탭을 닫은 사람)은 지금까지처럼 패배로 정산된다
//   [V4] 두 사람이 동시에 나가도 — 방이 남지 않고, 두 사람 모두 끝까지 나간다
//   [V5] 낡은 시각 때문에 규칙이 거절한 '웨이브 완료'는 다시 계산해 올린다
import { describe, it, expect, afterEach, vi } from 'vitest';
import type { PlayerGameState } from '../../src/types/multiplayer';
import { readServer } from './match';
import { spawnClient, makeUser, ClientModules } from '../net/clientKit';
import { resetWorld } from '../net/rtdb';
import { readRatedLedger } from '../../src/services/ratedLedger';

const A = 'u_alice', B = 'u_bob', C = 'u_carol';
const G = globalThis as any;
const ratingWrites = (uid: string): number[] => (G.__SIM_DB_CALLS as Array<{ method: string; args: unknown[] }>)
  .filter(c => c.method === 'updateUserRating' && c.args[0] === uid).map(c => c.args[1] as number);
const mkP = (userId: string, extra: Partial<PlayerGameState> = {}): PlayerGameState => ({
  userId, userName: userId, wave: 4, lives: 30, money: 100, towers: 3, isAlive: true, rating: 1000, waveCompleted: false,
  battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
});
function seed(mods: ClientModules, roomId: string, players: PlayerGameState[], gs: Record<string, unknown> = {}) {
  mods.net.seedServer(`rooms/${roomId}`, {
    id: roomId, name: 'r', mapId: 'easiest_straight', mapName: 'm', hostId: players[0].userId, hostName: players[0].userId,
    players: players.map(p => ({ userId: p.userId, userName: p.userId, isReady: true, isAI: false, rating: 1000 })),
    maxPlayers: 8, status: 'playing', createdAt: Date.now(), mode: 'pvp',
    memberIds: Object.fromEntries(players.map(p => [p.userId, true])),
  });
  mods.net.seedServer(`gameStates/${roomId}`, {
    roomId, startTime: Date.now(), currentRound: 4, currentPhase: 'wave', phaseEndTime: null, players, rankings: [], ...gs,
  });
}
function fresh() {
  G.__SIM_DB_CALLS = []; G.__SIM_DB_FAIL = {}; G.__SIM_FB_CALLS = {};
  resetWorld(); localStorage.clear();
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  return (ms: number) => vi.advanceTimersByTimeAsync(ms);
}

describe('방 삭제와 동시 이탈', () => {
  afterEach(() => { vi.useRealTimers(); });

  /** 화면(GameLayout)이 하는 순서: 구독하다 null 이 오면 settleVanishedMatch. */
  const watchThenVanish = async (id: string, players: PlayerGameState[], rankings: string[]) => {
    const flush = fresh();
    const mB = await spawnClient(`cB_${id}`, makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService, roomId = `room_${id}`;
    seed(mB, roomId, players, { rankings });
    localStorage.setItem('currentRoomId', roomId);
    let outcome: string | null = null, saw = false;
    ms.onGameStateUpdateWithPhase(roomId, (s: unknown) => {
      if (s) { saw = true; return; }
      if (saw) ms.settleVanishedMatch(roomId).then((o: string) => { outcome = o; });
    });
    await flush(500);
    expect(readRatedLedger(B)).not.toBeNull();
    mB.net.seedServer(`rooms/${roomId}`, null);
    mB.net.seedServer(`gameStates/${roomId}`, null);
    await flush(1000);
    // 로비로 돌아간 뒤의 정산까지 지나간다.
    ms.clearCurrentRoom();
    const p = ms.withRtdb(() => ms.settleAbandonedMatch()); await flush(1000); await p;
    return outcome;
  };

  it('[V1] 승부 전에 사라진 판은 정산하지 않는다', async () => {
    expect(await watchThenVanish('v1', [mkP(A), mkP(B), mkP(C)], [])).toBe('void');
    expect(ratingWrites(B)).toEqual([]);
    expect(readRatedLedger(B)).toBeNull();
  }, 60_000);

  it('[V2] 순위가 정해진 판은 그 순위대로 정산한다', async () => {
    expect(await watchThenVanish('v2a', [mkP(A, { isAlive: false }), mkP(B)], [A])).toBe('decided');
    expect(ratingWrites(B)).toEqual([1016]);
    expect(await watchThenVanish('v2b', [mkP(A), mkP(B, { isAlive: false }), mkP(C)], [B])).toBe('decided');
    expect(ratingWrites(B)).toHaveLength(1);
    expect(ratingWrites(B)[0]).toBeLessThan(1000);
  }, 60_000);

  it('[V3] 자리를 비운 사이 끝난 판은 패배로 정산한다(탭을 닫아 패배를 피하지 못한다)', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_v3', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService, roomId = 'room_v3';
    seed(mB, roomId, [mkP(A), mkP(B)]);
    const off = ms.onGameStateUpdateWithPhase(roomId, () => {});
    await flush(500); off();
    mB.net.seedServer(`rooms/${roomId}`, null); mB.net.seedServer(`gameStates/${roomId}`, null);
    const p = ms.withRtdb(() => ms.settleAbandonedMatch()); await flush(1000);
    expect(await p).toBe(-16);
  }, 60_000);

  for (const [la, lb] of [[0, 0], [80, 80], [40, 250], [250, 40]]) {
    it(`[V4] 두 사람이 동시에 나간다(편도 ${la}/${lb}ms) — 방이 남지 않는다`, async () => {
      const flush = fresh();
      const id = `v4_${la}_${lb}`, roomId = `room_${id}`;
      const mA = await spawnClient(`cA_${id}`, makeUser(A, 1000), { latencyMs: la });
      const mB = await spawnClient(`cB_${id}`, makeUser(B, 1000), { latencyMs: lb });
      seed(mA, roomId, [mkP(A), mkP(B)]);
      const seen = [mA, mB].map(m => m.multiplayerService.onGameStateUpdateWithPhase(roomId, () => {}));
      await flush(2000);
      const both = Promise.all([mA.multiplayerService.leaveRoom(roomId), mB.multiplayerService.leaveRoom(roomId)]);
      await flush(20_000); await both; seen.forEach(f => f());
      // 방이 내 정산보다 먼저 지워졌으면 장부로 정산한다 — 로비가 열릴 때 하는 일.
      const atLeave = [ratingWrites(A).length, ratingWrites(B).length];
      for (const m of [mA, mB]) {
        const p = m.multiplayerService.withRtdb(() => m.multiplayerService.settleAbandonedMatch());
        await flush(3000); await p;
      }
      const gs = readServer(`gameStates/${roomId}`) as any;
      console.log(`[V4 ${la}/${lb}] 방=${readServer(`rooms/${roomId}`) !== null} 상태=${gs !== null} 나갈 때 정산 ${atLeave} → 레이팅 A ${JSON.stringify(ratingWrites(A))} B ${JSON.stringify(ratingWrites(B))}`);
      expect(readServer(`rooms/${roomId}`)).toBeNull();
      expect(gs).toBeNull();
      // 둘 다 정확히 한 번 정산되고, 둘 다 이기는 일은 없다.
      expect(ratingWrites(A)).toHaveLength(1);
      expect(ratingWrites(B)).toHaveLength(1);
      expect(ratingWrites(A)[0] + ratingWrites(B)[0]).toBeLessThanOrEqual(2000);
    }, 60_000);
  }

  it('[V5] 거절된 웨이브 완료를 다시 올린다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_v5', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService, roomId = 'room_v5';
    seed(mB, roomId, [mkP(A, { waveCompleted: true }), mkP(B)]);
    // 이 기기의 시계를 20초 늦춰 '이미 지난 시각'을 적게 만든다. 첫 시도가 거절된 뒤 시계가 맞는다.
    const orig = ms.now.bind(ms);
    let n = 0;
    ms.now = () => orig() - (n++ === 0 ? 20_000 : 0);
    const p = ms.markWaveCompleted(roomId, B); await flush(3000); await p;
    const gs = readServer(`gameStates/${roomId}`) as any;
    console.log(`[V5] 시각 계산 ${n}번, 페이즈 ${gs.currentPhase}`);
    expect(n).toBeGreaterThan(1);
    expect(gs.currentPhase).toBe('waiting_wave');
  }, 60_000);
});
