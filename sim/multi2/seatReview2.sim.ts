// sim/multi2/seatReview2.sim.ts
// 2차 독립 리뷰가 재현한 결함의 회귀 시뮬. 실행: npm run sim:review2
//
// 1차(seatReview.sim.ts)가 고친 것 위에서 남아 있던 것들이다. 공통점 — **시뮬 하네스의 순서가 실제 앱과 달라서**
// 1차 시뮬이 못 본 경로다. 그래서 여기서는 화면이 실제로 부르는 순서를 그대로 흉내 낸다
// (App.handleLeaveGame 의 2초 경주 → clearCurrentRoom → GameLayout 언마운트의 teardownMultiplayer 등).
//
//   [R1] 대기방을 나갔다 같은 방에 다시 들어가면 — 내 상태·보드가 다시 올라간다(걸쇠가 풀린다)
//   [R2] 웨이브 도중에 나가면 — 치르지 않은 웨이브가 '완료'로 찍히지 않는다
//   [R3] 밀린 판의 정산은 '지금 레이팅'에 변화량만 얹는다(그 사이의 점수를 지우지 않는다)
//   [R4] 정산하면 이 세션의 내 레이팅도 바뀐다 — 다음 판이 옛 값에서 출발하지 않는다
//   [R5] 레이팅 쓰기가 실패하면 장부가 남는다
//   [R6] 느린 망에서 앱 순서대로 나가도 — 인계와 정산이 끝까지 간다(연결을 붙잡는다)
//   [R7] AI 대전만 한 세션은 진짜 연결 함수를 한 번도 부르지 않는다(나간 뒤 화면이 내려가도)
//   [R8] 유예(90초)를 넘겨 끊긴 상대를 두고 나가면 — 그 사람이 먼저 빠진 것으로 정산되고 방이 닫힌다
//   [R9] 유예 안에 있는 상대를 두고 나가면 — 지금까지처럼 나간 쪽이 진다
//   [R10] 몰수 쓰기가 실패해 자리가 살아 있으면 — 90초를 다시 세지 않고 곧 다시 시도한다

import { describe, it, expect, afterEach, vi } from 'vitest';
import type { PlayerGameState } from '../../src/types/multiplayer';
import { readServer } from './match';
import { spawnClient, makeUser, ClientModules } from '../net/clientKit';
import { resetWorld } from '../net/rtdb';
import { readRatedLedger, writeRatedLedger } from '../../src/services/ratedLedger';
import { FORFEIT_MS } from '../../src/utils/aiSeat';

const A = 'u_alice';
const B = 'u_bob';
const C = 'u_carol';
const G = globalThis as any;

const ratingWrites = (uid: string): number[] =>
  ((G.__SIM_DB_CALLS ?? []) as Array<{ method: string; args: unknown[] }>)
    .filter(c => c.method === 'updateUserRating' && c.args[0] === uid)
    .map(c => c.args[1] as number);

const mkP = (userId: string, isAlive: boolean, extra: Partial<PlayerGameState> = {}): PlayerGameState => ({
  userId, userName: userId, wave: 4, lives: isAlive ? 30 : 0, money: 100, towers: 3,
  isAlive, rating: 1000, waveCompleted: false,
  battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
});

function seedRoom(mods: ClientModules, roomId: string, humans: string[], status = 'playing', hostId = humans[0]) {
  mods.net.seedServer(`rooms/${roomId}`, {
    id: roomId, name: 'r', mapId: 'easiest_straight', mapName: 'm', hostId, hostName: hostId,
    players: humans.map(u => ({ userId: u, userName: u, isReady: true, isAI: false, rating: 1000 })),
    maxPlayers: 8, status, createdAt: Date.now(),
    memberIds: Object.fromEntries(humans.map(u => [u, true])), mode: 'pvp',
  });
}

function fresh() {
  G.__SIM_DB_CALLS = [];
  G.__SIM_DB_FAIL = {};
  G.__SIM_FB_CALLS = {};
  resetWorld();
  localStorage.clear();
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  return (ms: number) => vi.advanceTimersByTimeAsync(ms);
}

describe('2차 리뷰 회귀', () => {
  afterEach(() => { G.__SIM_DB_FAIL = {}; vi.useRealTimers(); });

  it('[R1] 대기방을 나갔다 같은 방에 다시 들어가면 — 내 상태·보드가 다시 올라간다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_r1', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService;
    const roomId = 'room_r1';
    seedRoom(mB, roomId, [A], 'waiting');
    let p: Promise<unknown> = ms.joinRoom(roomId); await flush(500); await p;
    p = ms.leaveRoom(roomId); await flush(1000); await p;
    p = ms.withRtdb(() => ms.joinRoom(roomId)); await flush(2000); await p;
    expect((readServer(`rooms/${roomId}`) as any).players.map((x: any) => x.userId)).toEqual([A, B]);

    mB.net.seedServer(`rooms/${roomId}/status`, 'playing');
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 1, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true), mkP(B, true, { money: 500, lives: 50, wave: 0 })], rankings: [],
    });
    p = ms.updatePlayerState(roomId, B, { money: 123, wave: 1, lives: 40 }); await flush(10); await p;
    p = ms.flushPlayerState(roomId, B); await flush(100); await p;
    p = ms.flushTowerUpdate(roomId, B, [{
      pokemonId: 25, name: 'p', level: 5, sprite: '', position: { x: 1, y: 1 }, currentHp: 50, maxHp: 50, isFainted: false,
    }]); await flush(100); await p;
    await flush(4000);
    const me = (readServer(`gameStates/${roomId}`) as any).players.find((x: any) => x.userId === B);
    const board = readServer(`towerDetails/${roomId}/${B}`) as any;
    console.log(`[R1] 재입장 뒤 서버의 내 자리 money=${me.money} lives=${me.lives} wave=${me.wave}, 보드 ${board ? "있음" : "없음"}`);
    expect(me).toMatchObject({ money: 123, lives: 40, wave: 1 });
    expect(board).not.toBeNull();
  }, 60_000);

  it('[R2] 웨이브 도중에 나가면 — 치르지 않은 웨이브가 완료로 찍히지 않는다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_r2', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService;
    const store = mB.useGameStore;
    const roomId = 'room_r2';
    seedRoom(mB, roomId, [A, B, C]);
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 4, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true, { waveCompleted: true }), mkP(B, true, { lives: 20, money: 900 }), mkP(C, true, { waveCompleted: true })],
      rankings: [],
    });
    // GameLayout 의 '웨이브 완료 감지' 구독을 그대로 옮긴 것.
    store.setState({ isWaveActive: true, lives: 20, money: 900, wave: 4 });
    const wasWaveActive = { current: true };
    const unsubStore = store.subscribe((state: any, prev: any) => {
      if (prev.isWaveActive && !state.isWaveActive && wasWaveActive.current) {
        ms.flushTowerUpdate(roomId, B, [])
          .then(() => ms.markWaveCompleted(roomId, B))
          .catch(() => ms.markWaveCompleted(roomId, B));
      }
      wasWaveActive.current = state.isWaveActive;
    });
    await flush(100);
    const p = ms.leaveRoom(roomId);
    store.getState().reset();          // App.handleLeaveGame: leaveRoom 을 부른 직후 스토어를 비운다
    await flush(3000); await p;
    unsubStore();
    const gs = readServer(`gameStates/${roomId}`) as any;
    const sub = gs.players.find((x: any) => x.subOf === B);
    const left = gs.players.find((x: any) => x.userId === B);
    console.log(`[R2] phase=${gs.currentPhase}; 나간 자리 waveCompleted=${left.waveCompleted}; 대체 AI waveCompleted=${sub?.waveCompleted} lives=${sub?.lives}`);
    expect(sub).toBeTruthy();
    expect(sub.waveCompleted).toBe(false);
    expect(gs.currentPhase).toBe('wave'); // 남은 웨이브를 AI가 치러야 하므로 페이즈가 넘어가면 안 된다
    expect(sub).toMatchObject({ lives: 20, money: 900 });
  }, 60_000);

  it('[R3] 밀린 판의 정산은 지금 레이팅에 변화량만 얹는다', async () => {
    const flush = fresh();
    // 지금 레이팅은 1100 — 장부를 남긴 판(시작 1000) 뒤로 다른 판들을 이겼다.
    const mB = await spawnClient('cB_r3', makeUser(B, 1100), { latencyMs: 0 });
    writeRatedLedger({ roomId: '-OldRoom', uid: B, humans: [{ userId: A, rating: 1000 }, { userId: B, rating: 1000 }], rankings: [], updatedAt: 1 });
    const p = mB.multiplayerService.withRtdb(() => mB.multiplayerService.settleAbandonedMatch());
    await flush(1000);
    const delta = await p;
    console.log(`[R3] 지금 1100, 장부(시작 1000) 정산 ${delta} → 쓰인 레이팅 ${JSON.stringify(ratingWrites(B))}`);
    expect(delta).toBe(-16);
    expect(ratingWrites(B)).toEqual([1084]);
    expect(readRatedLedger(B)).toBeNull();
    // 한 번 더 불러도 또 깎이지 않는다
    const p2 = mB.multiplayerService.withRtdb(() => mB.multiplayerService.settleAbandonedMatch());
    await flush(1000);
    expect(await p2).toBeNull();
    expect(ratingWrites(B)).toEqual([1084]);
  }, 60_000);

  it('[R4] 정산하면 세션의 내 레이팅도 바뀐다 — 다음 방에 새 값으로 들어간다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_r4', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService;
    const roomId = 'room_r4';
    seedRoom(mB, roomId, [A, B]);
    // A 는 이미 탈락. B 가 마지막 사람으로 나간다 → +16
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 5, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, false, { placement: 2 }), mkP(B, true)], rankings: [A],
    });
    let p: Promise<unknown> = ms.leaveRoom(roomId); await flush(3000); await p;
    expect(ratingWrites(B)).toEqual([1016]);
    expect(mB.authService.getCurrentUser().rating).toBe(1016);

    // 로비가 하는 대로 — 연결을 잡고 방을 만든다.
    const pCreate = ms.withRtdb(() => ms.createRoom('easiest_straight', '직선')); await flush(3000);
    const nextRoom: string = await pCreate;
    const entry = (readServer(`rooms/${nextRoom}`) as any).players[0];
    console.log(`[R4] 첫 판 정산 뒤 세션 레이팅 ${mB.authService.getCurrentUser().rating}, 다음 방에 실린 값 ${entry.rating}`);
    expect(entry.rating).toBe(1016);
    p = ms.leaveRoom(nextRoom); await flush(1000); await p;
  }, 60_000);

  it('[R5] 레이팅 쓰기가 실패하면 장부가 남고, 다음에 다시 정산된다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_r5', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mB.multiplayerService;
    writeRatedLedger({ roomId: '-Gone', uid: B, humans: [{ userId: A, rating: 1000 }, { userId: B, rating: 1000 }], rankings: [], updatedAt: 1 });
    G.__SIM_DB_FAIL = { updateUserRating: true };
    let p = ms.withRtdb(() => ms.settleAbandonedMatch()); await flush(1000);
    expect(await p).toBeNull();
    expect(readRatedLedger(B)).not.toBeNull();
    expect(mB.authService.getCurrentUser().rating).toBe(1000);
    G.__SIM_DB_FAIL = {};
    p = ms.withRtdb(() => ms.settleAbandonedMatch()); await flush(1000);
    expect(await p).toBe(-16);
    expect(readRatedLedger(B)).toBeNull();
    console.log(`[R5] 실패 뒤 장부 유지 → 재시도 성공, 쓰기 시도 ${JSON.stringify(ratingWrites(B))}`);
  }, 60_000);

  for (const latencyMs of [175, 300]) {
    it(`[R6] 느린 망(편도 ${latencyMs}ms) — 앱 순서대로 나가도 인계와 정산이 끝까지 간다`, async () => {
      const flush = fresh();
      const mB = await spawnClient(`cB_r6_${latencyMs}`, makeUser(B, 1000), { latencyMs });
      const ms = mB.multiplayerService;
      const roomId = `room_r6_${latencyMs}`;
      seedRoom(mB, roomId, [A, B, C]);
      mB.net.seedServer(`gameStates/${roomId}`, {
        roomId, startTime: Date.now(), currentRound: 4, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 30000,
        players: [mkP(A, true), mkP(B, true, { lives: 20, money: 900 }), mkP(C, true)], rankings: [],
      });
      localStorage.setItem('currentRoomId', roomId);
      ms.initForMultiplayer();                       // GameLayout 마운트
      const unsub = ms.onGameStateUpdateWithPhase(roomId, () => {});
      await flush(3000);
      let done = false;
      const leaving = ms.leaveRoom(roomId).then(() => { done = true; });
      await flush(2000);                             // App: Promise.race(leaving, 2초)
      const doneAt2s = done;
      ms.clearCurrentRoom();                         // App: 타임아웃 경로
      unsub();
      ms.teardownMultiplayer();                      // GameLayout 언마운트
      await flush(30_000);
      await leaving;
      const gs = readServer(`gameStates/${roomId}`) as any;
      const b = gs.players.find((x: any) => x.userId === B);
      const sub = gs.players.find((x: any) => x.subOf === B);
      console.log(`[R6 ${latencyMs}ms] 2초 시점 끝남=${doneAt2s} → 그 뒤 끝남=${done}, B isAlive=${b.isAlive}, 대체 AI=${!!sub}(lives ${sub?.lives}), 레이팅 ${JSON.stringify(ratingWrites(B))}, 장부 남음=${!!readRatedLedger(B)}`);
      expect(done).toBe(true);
      expect(b.isAlive).toBe(false);
      expect(sub).toMatchObject({ lives: 20, money: 900 });
      expect(ratingWrites(B)).toEqual([968]);
      expect(readRatedLedger(B)).toBeNull();
      // 다 끝난 뒤에는 연결을 돌려준다(붙잡은 채로 남지 않는다)
      expect(G.__SIM_FB_CALLS.releaseRtdbConnection ?? 0).toBeGreaterThanOrEqual(1);
    }, 120_000);
  }

  it('[R7] AI 대전만 한 세션 — 나간 뒤 화면이 내려가도 진짜 연결 함수를 부르지 않는다', async () => {
    const flush = fresh();
    const mods = await spawnClient('cSolo_r7', makeUser('u_solo7', 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    const p = ms.startLocalMatch('easiest_straight', 'm', ['easy']);
    await flush(4500);
    const roomId = await p;
    ms.initForMultiplayer();                 // GameLayout 마운트(로컬 모드)
    await flush(1000);
    const leaving = ms.leaveRoom(roomId).catch(() => {});
    await flush(2000); await leaving;
    mods.aiPlayerManager.stopAll();
    ms.teardownMultiplayer();                // GameLayout 언마운트 — 이때는 이미 로컬을 벗어나 있다
    await flush(1000);
    console.log(`[R7] 나간 뒤 Firebase 연결 함수 호출 ${JSON.stringify(G.__SIM_FB_CALLS)}`);
    expect(G.__SIM_FB_CALLS).toEqual({});
    expect(ms.isLocalMatch()).toBe(false);
  }, 60_000);

  it('[R8] 90초 넘게 끊긴 상대를 두고 나가면 — 그 사람이 먼저 빠진 것으로 정산되고 방이 닫힌다', async () => {
    const flush = fresh();
    const mA = await spawnClient('cA_r8', makeUser(A, 1000), { latencyMs: 0 });
    const roomId = 'room_r8';
    seedRoom(mA, roomId, [A, B]);
    mA.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 5, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true, { lives: 12, money: 345 }), mkP(B, true)], rankings: [],
    });
    const unsubA = mA.multiplayerService.onGameStateUpdateWithPhase(roomId, () => {});
    await flush(200);
    unsubA();                                  // A 의 탭이 죽었다 — 이 기기에는 장부만 남는다
    expect(readRatedLedger(A)).not.toBeNull();
    mA.net.seedServer(`presence/${roomId}/${A}`, { online: false, lastSeen: Date.now() - FORFEIT_MS - 5000 });

    const mB = await spawnClient('cB_r8', makeUser(B, 1000), { latencyMs: 0 });
    mB.net.seedServer(`presence/${roomId}/${B}`, { online: true, joinedAt: Date.now() });
    let p: Promise<unknown> = mB.multiplayerService.leaveRoom(roomId);
    await flush(4000); await p;
    console.log(`[R8] 나간 쪽(B) 레이팅 ${JSON.stringify(ratingWrites(B))}, 방 남음=${readServer(`rooms/${roomId}`) !== null}`);
    expect(ratingWrites(B)).toEqual([1016]);
    expect(readServer(`rooms/${roomId}`)).toBeNull();

    p = mA.multiplayerService.withRtdb(() => mA.multiplayerService.settleAbandonedMatch());
    await flush(2000);
    const delta = await p;
    console.log(`[R8] 끊겼던 쪽(A) 돌아와 정산 ${delta}, 레이팅 ${JSON.stringify(ratingWrites(A))}`);
    expect(delta).toBe(-16);
    expect(ratingWrites(A)).toEqual([984]);
  }, 60_000);

  it('[R9] 유예 안에 있는 상대를 두고 나가면 — 지금까지처럼 나간 쪽이 지고, 상대 자리는 그대로다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB_r9', makeUser(B, 1000), { latencyMs: 0 });
    const roomId = 'room_r9';
    seedRoom(mB, roomId, [A, B]);
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 5, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true), mkP(B, true)], rankings: [],
    });
    mB.net.seedServer(`presence/${roomId}/${A}`, { online: false, lastSeen: Date.now() - 30_000 });
    const p = mB.multiplayerService.leaveRoom(roomId);
    await flush(4000); await p;
    const gs = readServer(`gameStates/${roomId}`) as any;
    const a = gs.players.find((x: any) => x.userId === A);
    console.log(`[R9] 30초 끊긴 상대: A isAlive=${a.isAlive}, 나간 쪽(B) 레이팅 ${JSON.stringify(ratingWrites(B))}`);
    expect(a.isAlive).toBe(true);
    expect(gs.players.some((x: any) => x.subOf === A)).toBe(false);
    expect(ratingWrites(B)).toEqual([984]);
  }, 60_000);

  it('[R10] 몰수를 시도한 자리가 여전히 살아 있으면 — 90초를 다시 세지 않고 20초 뒤 다시 시도한다', async () => {
    fresh();
    const mB = await spawnClient('cB_r10', makeUser(B, 1000), { latencyMs: 0 });
    const { notePresence, takeForfeits, resetPresenceTracking } = mB.aiHost;
    resetPresenceTracking();
    const players = [mkP(A, true), mkP(B, true)];
    const t0 = 1_000_000;
    notePresence(players, { [A]: { online: false }, [B]: { online: true } }, t0);
    expect(takeForfeits(players, B, t0 + FORFEIT_MS - 1)).toEqual([]);
    expect(takeForfeits(players, B, t0 + FORFEIT_MS)).toEqual([A]);
    // 쓰기가 실패했다고 치자 — A 는 여전히 살아 있고 오프라인이다.
    notePresence(players, { [A]: { online: false }, [B]: { online: true } }, t0 + FORFEIT_MS + 5_000);
    expect(takeForfeits(players, B, t0 + FORFEIT_MS + 5_000)).toEqual([]);   // 곧바로 연타하지 않는다
    expect(takeForfeits(players, B, t0 + FORFEIT_MS + 20_000)).toEqual([A]); // 20초 뒤 재시도
    // 돌아오면 기록이 지워진다
    notePresence(players, { [A]: { online: true }, [B]: { online: true } }, t0 + FORFEIT_MS + 21_000);
    expect(takeForfeits(players, B, t0 + FORFEIT_MS + 60_000)).toEqual([]);
    resetPresenceTracking();
  });
});
