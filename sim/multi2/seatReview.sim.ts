// sim/multi2/seatReview.sim.ts
// 독립 리뷰(2026-12-01)가 실제 코드에서 재현한 결함들의 회귀 감시.
// 실행: npm run sim:review
//
// 리뷰가 짚은 것: 앞선 handover/pveLocal 시뮬이 초록인데도 운영에서 깨지는 경로가 있었다. 이유 둘.
//   ① 인메모리 RTDB 는 보안 규칙을 적용하지 않는다 → 규칙 쪽은 scripts/rulesCheck.mjs(에뮬레이터)가 본다.
//      흐름을 바꾸는 규칙 하나(hostId 불변)만 memoryRtdb 가 흉내 낸다(lobby.sim.ts 가 감시).
//   ② 시뮬 클라이언트의 leave() 가 실제 앱(App.handleLeaveGame)과 순서가 달랐다 → client.ts 를 고쳤고,
//      여기 R1 은 그 순서(leaveRoom → 스토어 초기화, 구독은 살아 있음)를 손으로 한 번 더 못 박는다.
//
// 각 테스트 이름 앞의 [n] 은 리뷰 지적 번호다.

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { buildBoard } from '../support/teamBuilder';
import { BOARD_SPECS } from '../pvp/boards';
import type { PlayerGameState, TowerDetail } from '../../src/types/multiplayer';
import { runTwoPlayerMatch, readServer, PlayerSpec } from './match';
import { spawnClient, makeUser, ClientModules } from '../net/clientKit';
import { resetWorld } from '../net/rtdb';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import { claimMatchReward, forgetSessionRewards } from '../../src/services/matchRewardMemory';
import { readRatedLedger } from '../../src/services/ratedLedger';

const A = 'u_alice';
const B = 'u_bob';
const C = 'u_carol';
const G = globalThis as any;
const spec = (name: string) => BOARD_SPECS.find(s => s.name === name)!;
let boardA: TowerDetail[] = [];
let boardB: TowerDetail[] = [];

const ratingWrites = (uid: string): number[] =>
  ((G.__SIM_DB_CALLS ?? []) as Array<{ method: string; args: unknown[] }>)
    .filter(c => c.method === 'updateUserRating' && c.args[0] === uid)
    .map(c => c.args[1] as number);

const mkP = (userId: string, isAlive: boolean, extra: Partial<PlayerGameState> = {}): PlayerGameState => ({
  userId, userName: userId, wave: 4, lives: isAlive ? 30 : 0, money: 100, towers: 3,
  isAlive, rating: 1000, waveCompleted: false,
  battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
});

function seedRoom(mods: ClientModules, roomId: string, humans: string[], extraPlayers: any[] = [], hostId = humans[0]) {
  mods.net.seedServer(`rooms/${roomId}`, {
    id: roomId, name: 'r', mapId: 'easiest_straight', mapName: 'm', hostId, hostName: hostId,
    players: [
      ...humans.map(u => ({ userId: u, userName: u, isReady: true, isAI: false, rating: 1000 })),
      ...extraPlayers,
    ],
    maxPlayers: 8, status: 'playing', createdAt: Date.now(),
    memberIds: Object.fromEntries(humans.map(u => [u, true])), mode: 'pvp',
  });
}

/** 로비가 하는 그대로 — 연결을 잡고 정산한다(MultiplayerLobby.settleAbandoned). */
const settle = (m: ClientModules): Promise<number | null> =>
  m.multiplayerService.withRtdb(() => m.multiplayerService.settleAbandonedMatch());

/** 한 테스트의 공통 준비: 빈 세계 + 가짜 시계 + 기록 초기화. */
function fresh() {
  G.__SIM_DB_CALLS = [];
  resetWorld();
  localStorage.clear();
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  return (ms: number) => vi.advanceTimersByTimeAsync(ms);
}

describe('리뷰 지적 회귀 감시 — 자리 인계·정산·AI 대전 누수', () => {
  beforeAll(async () => {
    setRngSource(mulberry32(20260711));
    boardA = JSON.parse(JSON.stringify((await buildBoard('water6', '', spec('water6').members)).details));
    boardB = JSON.parse(JSON.stringify((await buildBoard('tank6', '', spec('tank6').members)).details));
  }, 120_000);
  afterEach(() => { vi.useRealTimers(); });

  it('[1] 자진 퇴장 — 대체 AI는 초기값이 아니라 나간 사람의 실제 상태를 물려받는다', async () => {
    const flush = fresh();
    const mods = await spawnClient('cB', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    const store = mods.useGameStore;
    const roomId = 'room_r1';
    seedRoom(mods, roomId, [A, B, C]);
    mods.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 4, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true), mkP(B, true, { lives: 20, money: 900, wave: 4 }), mkP(C, true)],
      rankings: [],
    });
    mods.net.seedServer(`towerDetails/${roomId}/${B}`, { towers: boardB, updatedAt: Date.now() });

    // GameLayout 의 '스토어 → 서버' 구독(나가는 동안에도 살아 있다).
    store.setState({ lives: 20, money: 900, wave: 4 });
    store.subscribe((s: any, prev: any) => {
      const changed = s.wave !== prev.wave || s.lives !== prev.lives || s.money !== prev.money
        || s.towers.length !== prev.towers.length;
      if (!changed) return;
      ms.updatePlayerState(roomId, B, { wave: s.wave, lives: s.lives, money: s.money, towers: s.towers.length });
    });
    await flush(5000);
    // 나가기 직전의 변화(3초 스로틀에 걸려 아직 서버에 없다) — 이것까지 넘어가야 한다.
    store.setState({ lives: 7, money: 1234 });
    await flush(200);

    // App.handleLeaveGame 의 순서: leaveRoom 을 걸고 → 스토어를 비운다.
    const p = ms.leaveRoom(roomId);
    store.getState().reset();
    await flush(3000);
    await p;
    await flush(5000); // 걸쇠가 없다면 초기값이 여기서 뒤늦게 올라간다

    const gs = readServer(`gameStates/${roomId}`) as any;
    const sub = gs.players.find((x: any) => x.subOf === B);
    const left = gs.players.find((x: any) => x.userId === B);
    console.log(`[review 1] 나간 사람 lives=7 money=1234 wave=4 → 대체 AI lives=${sub?.lives} money=${sub?.money} wave=${sub?.wave} / 나간 자리 lives=${left.lives} money=${left.money}`);
    expect(sub).toBeTruthy();
    expect(sub.lives).toBe(7);
    expect(sub.money).toBe(1234);
    expect(sub.wave).toBe(4);
    // 나간 자리에도 초기값(50/500/0)이 뒤늦게 덮이지 않는다.
    expect(left.lives).toBe(7);
    expect(left.money).toBe(1234);
  }, 120_000);

  it('[6] 나가기 3초 안에 산 포켓몬 — 돈만 빠지지 않고 보드에도 있다', async () => {
    const flush = fresh();
    const mods = await spawnClient('cB2', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    const roomId = 'room_r2';
    seedRoom(mods, roomId, [A, B]);
    mods.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 2, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 9000,
      players: [mkP(A, true), mkP(B, true, { money: 1000 })], rankings: [],
    });
    let p: Promise<unknown> = ms.updatePlayerTowerDetails(roomId, B, boardB.slice(0, 5)); // 즉시 올라감
    await flush(10); await p;
    await flush(1000);
    p = ms.updatePlayerTowerDetails(roomId, B, boardB.slice(0, 6));                         // 스로틀 — 예약만
    await flush(10); await p;
    p = ms.updatePlayerState(roomId, B, { money: 700, towers: 6 });
    await flush(10); await p;
    await flush(500);
    const pl = ms.leaveRoom(roomId);
    await flush(4000);
    await pl;
    const gs = readServer(`gameStates/${roomId}`) as any;
    const sub = gs.players.find((x: any) => x.subOf === B);
    const subBoard = (readServer(`towerDetails/${roomId}/${sub.userId}`) as any)?.towers ?? [];
    console.log(`[review 6] 대체 AI money=${sub.money}, 보드 ${subBoard.length}마리`);
    expect(sub.money).toBe(700);
    expect(subBoard.length).toBe(6);
  }, 120_000);

  it('[6] 배틀 중 이탈 — 치를 사람이 없는 매치를 바로 찾아내고, 결과는 대체 AI에게 붙는다', async () => {
    const flush = fresh();
    const mA = await spawnClient('cA6', makeUser(A, 1000), { latencyMs: 0 });
    const roomId = 'room_r6b';
    const sub = 'ai_medium_sub_x';
    const bot = 'ai_easy_bot1';
    seedRoom(mA, roomId, [A]);
    const base = {
      roomId, startTime: Date.now(), currentRound: 6, currentPhase: 'battle', phaseEndTime: null,
      roundMatchups: { roundNumber: 6, matches: [{ player1Id: B, player2Id: bot }], skipPlayerId: A, timestamp: Date.now() },
      rankings: [B],
    };
    const players = [
      mkP(A, true),
      mkP(B, false, { lives: 30, placement: 3, leftGame: true }),
      mkP(sub, true, { subOf: B, lives: 30, money: 100 }),
      mkP(bot, true, { lives: 30 }),
    ];
    mA.net.seedServer(`gameStates/${roomId}`, { ...base, players });

    // 배틀 도중 B가 나갔다 → 이 매치는 화면이 없다.
    expect(mA.aiHost.orphanMatches({ ...base, players, battleResults: [] } as any)).toHaveLength(1);
    // B가 아직 있었다면(살아 있는 사람) 그 사람의 화면이 치른다 → 대상이 아니다.
    const withB = players.map(p => (p.userId === B ? { ...p, isAlive: true, leftGame: false } : p));
    expect(mA.aiHost.orphanMatches({ ...base, players: withB, battleResults: [] } as any)).toHaveLength(0);
    // AI끼리의 매치는 기본적으로 빠진다(배틀 시작 때 담당이 계산) — 옵션을 켜면 들어온다.
    const aiPair = { ...base, roundMatchups: { ...base.roundMatchups, matches: [{ player1Id: sub, player2Id: bot }] } };
    expect(mA.aiHost.orphanMatches({ ...aiPair, players, battleResults: [] } as any)).toHaveLength(0);
    expect(mA.aiHost.orphanMatches({ ...aiPair, players, battleResults: [] } as any, true)).toHaveLength(1);

    const p = mA.multiplayerService.submitBattleResult(roomId, {
      matchId: 'm', roundNumber: 6, player1Id: B, player2Id: bot, winnerId: bot,
      player1RemainingPokemon: 0, player2RemainingPokemon: 3, lifeLost: 6, battleLog: [], timestamp: Date.now(),
    });
    await flush(500); await p;
    const gs = readServer(`gameStates/${roomId}`) as any;
    const subAfter = gs.players.find((x: any) => x.userId === sub);
    const leftAfter = gs.players.find((x: any) => x.userId === B);
    console.log(`[review 6] 이탈자의 패배 → 대체 AI lives 30→${subAfter.lives}, 전적 ${JSON.stringify(subAfter.battleRecord)} / 나간 자리 lives ${leftAfter.lives}`);
    expect(subAfter.lives).toBe(24);                    // 30 − (기본 3 + 상대 생존 3)
    expect(subAfter.battleRecord.losses).toBe(1);
    expect(leftAfter.lives).toBe(30);                   // 죽은 자리는 건드리지 않는다
    expect(leftAfter.rewardLedger).toBeUndefined();
    // 매치 기록은 원래 id 그대로 — 그래서 '끝난 매치'로 잡힌다.
    expect(mA.aiHost.orphanMatches(gs)).toHaveLength(0);
  }, 120_000);

  it('[3] 끊겨서 자리를 넘겨준 사람 — 다음에 로비에 들어올 때 레이팅이 정산된다(서버에 판이 남아 있을 때)', async () => {
    const flush = fresh();
    const mA = await spawnClient('cA3', makeUser(A, 1000), { latencyMs: 0 });
    const mB = await spawnClient('cB3', makeUser(B, 1000), { latencyMs: 0 });
    const roomId = 'room_r3';
    seedRoom(mA, roomId, [A, B]);
    mA.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 5, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 9000,
      players: [mkP(A, true), mkP(B, true)], rankings: [],
    });
    // B는 게임 화면에 있었다 — 게임 상태 구독이 장부를 남긴다.
    const unsub = mB.multiplayerService.onGameStateUpdateWithPhase(roomId, () => {});
    await flush(200);
    expect(readRatedLedger(B)?.roomId).toBe(roomId);
    unsub(); // 탭이 닫혔다

    let p: Promise<unknown> = mA.multiplayerService.forfeitToAI(roomId, B);
    await flush(1000); await p;

    // B가 돌아왔다: 자리는 이미 넘어갔다(재입장 불가) → 정산만 한다.
    localStorage.setItem('currentRoomId', roomId);
    p = mB.multiplayerService.rejoinRoom(roomId);
    await flush(1000);
    const res: any = await p;
    expect(res.canRejoin).toBe(false);
    expect(mB.multiplayerService.hasUnsettledRatedMatch()).toBe(true);
    p = settle(mB);
    await flush(1000);
    const delta = await p;
    const bEntry = (readServer(`gameStates/${roomId}`) as any).players.find((x: any) => x.userId === B);
    console.log(`[review 3] 돌아온 B: 정산 ${delta}, 레이팅 쓰기 ${JSON.stringify(ratingWrites(B))}, 기록된 변화 ${bEntry.ratingChange}`);
    expect(delta).toBe(-16);
    expect(ratingWrites(B)).toEqual([984]);
    expect(bEntry.ratingChange).toBe(-16);
    // 한 번뿐이다.
    expect(readRatedLedger(B)).toBeNull();
    p = settle(mB);
    await flush(500);
    expect(await p).toBeNull();
    expect(ratingWrites(B)).toEqual([984]);
  }, 120_000);

  it('[3] 판이 서버에서 지워진 뒤에 돌아와도 — 이 기기의 장부로 정산된다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB3b', makeUser(B, 1000), { latencyMs: 0 });
    const roomId = 'room_r3b';
    seedRoom(mB, roomId, [A, B, C]);
    // C는 이미 탈락. B는 그 뒤에 탭을 닫는다 → C에게는 이기고 A에게는 진 것.
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 9, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true, { rating: 1200 }), mkP(B, true, { rating: 1000 }), mkP(C, false, { rating: 1000, placement: 3 })],
      rankings: [C],
    });
    const unsub = mB.multiplayerService.onGameStateUpdateWithPhase(roomId, () => {});
    await flush(200);
    unsub();
    // 판이 끝나고 방이 정리됐다.
    mB.net.seedServer(`gameStates/${roomId}`, null);
    mB.net.seedServer(`rooms/${roomId}`, null);

    const expected = Math.round(32 * (0 - 1 / (1 + Math.pow(10, (1200 - 1000) / 400))))   // A에게 짐
      + Math.round(32 * (1 - 0.5));                                                         // C에게 이김
    const p = settle(mB);
    await flush(1000);
    const delta = await p;
    console.log(`[review 3] 서버에 판 없음 → 장부 정산 ${delta} (기대 ${expected}), 레이팅 쓰기 ${JSON.stringify(ratingWrites(B))}`);
    expect(delta).toBe(expected);
    expect(ratingWrites(B)).toEqual([1000 + expected]);
    expect(readRatedLedger(B)).toBeNull();
  }, 120_000);

  it('[3] 돌아갈 수 있는 판(내 자리가 살아 있다)은 정산하지 않는다 · 정상 종료는 장부를 지운다', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB3c', makeUser(B, 1000), { latencyMs: 0 });
    const roomId = 'room_r3c';
    mB.multiplayerService.initForMultiplayer();   // 게임 화면이 연결을 잡고 있다
    seedRoom(mB, roomId, [A, B]);
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 3, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true), mkP(B, true)], rankings: [],
    });
    const unsub = mB.multiplayerService.onGameStateUpdateWithPhase(roomId, () => {});
    await flush(200);
    let p: Promise<unknown> = settle(mB);
    await flush(500);
    expect(await p).toBeNull();
    expect(ratingWrites(B)).toEqual([]);
    expect(readRatedLedger(B)?.roomId).toBe(roomId);   // 장부는 그대로 — 아직 진행 중인 판이다

    // A가 탈락해 B가 우승 → 결과 창을 닫으면(finalizeGame) 정산되고 장부가 지워진다.
    mB.net.seedServer(`gameStates/${roomId}/players/0`, mkP(A, false, { placement: 2 }));
    mB.net.seedServer(`gameStates/${roomId}/rankings`, [A]);
    await flush(200);
    p = mB.multiplayerService.finalizeGame(roomId);
    await flush(2000); await p;
    console.log(`[review 3] 정상 종료: 레이팅 쓰기 ${JSON.stringify(ratingWrites(B))}, 장부 ${JSON.stringify(readRatedLedger(B))}`);
    expect(ratingWrites(B)).toEqual([1016]);
    expect(readRatedLedger(B)).toBeNull();
    // 그 뒤로 게임 상태가 더 와도 장부가 되살아나지 않는다.
    mB.net.seedServer(`gameStates/${roomId}/currentRound`, 4);
    await flush(200);
    expect(readRatedLedger(B)).toBeNull();
    unsub();
    mB.multiplayerService.stopAutoCleanup();
  }, 120_000);

  it('[4] 사전순 첫 번째 사람이 끊겨도 — 남은 사람이 심판·AI 담당을 맡아 자리를 넘긴다', async () => {
    G.__SIM_DB_CALLS = [];
    localStorage.clear();
    const P = (uid: string, cid: string, board: TowerDetail[]): PlayerSpec => ({
      uid, clientId: cid, board, latencyMs: 20, waveMs: () => 8000, pveLeak: () => 0, goldGain: () => 60,
    });
    const r = await runTwoPlayerMatch({
      players: [P(A, 'cA', boardA), P(B, 'cB', boardB)],
      maxRounds: 12,
      maxVirtualMs: 10 * 60 * 1000,
      events: [{ atMs: 100_000, label: 'A crash', run: ctx => { ctx.clients[A].crash(); } }],
    });
    const players = r.finalState?.players ?? [];
    const a = players.find((p: any) => p.userId === A);
    const sub = players.find((p: any) => p.subOf === A);
    console.log(`[review 4] 종료=${r.endedBy} R${r.rounds} 가상 ${Math.round(r.virtualMs / 1000)}s; A isAlive=${a?.isAlive} leftGame=${a?.leftGame}; 대체 AI=${sub ? `있음(wave ${sub.wave})` : '없음'}`);
    expect(r.endedBy).not.toBe('timeout');
    expect(sub).toBeTruthy();
    expect(a?.isAlive).toBe(false);
    expect(a?.leftGame).toBe(true);
    // 대체 AI는 B가 돌린다 — 넘겨받은 뒤로 웨이브가 나아갔다.
    expect(sub.wave).toBeGreaterThan(3);
  }, 600_000);

  it('[4] 담당 판정 — 끊긴 지 10초가 넘은 사람은 후보에서 빠지고, 돌아오면 다시 맡는다', async () => {
    fresh();
    const mods = await spawnClient('cHost', makeUser(B, 1000), { latencyMs: 0 });
    const host = mods.aiHost;
    host.resetPresenceTracking();
    const players = [mkP(A, true), mkP(B, true), mkP('ai_easy_x', true)];
    const t0 = 1_760_000_000_000;
    expect(host.aiHostOf(players, t0)).toBe(A);
    host.notePresence(players, { [A]: { online: false }, [B]: { online: true } }, t0);
    expect(host.aiHostOf(players, t0 + 5_000)).toBe(A);          // 잠깐 끊긴 것 — 아직 A
    expect(host.aiHostOf(players, t0 + 10_000)).toBe(B);         // 10초 — B가 맡는다
    expect(host.takeForfeits(players, B, t0 + 60_000)).toEqual([]);   // 90초 전에는 넘기지 않는다
    expect(host.takeForfeits(players, B, t0 + 90_000)).toEqual([A]);
    expect(host.takeForfeits(players, B, t0 + 91_000)).toEqual([]);   // 같은 사람을 두 번 넘기지 않는다
    // 돌아오면 기록이 지워지고 A가 다시 맡는다.
    host.notePresence(players, { [A]: { online: false } }, t0 + 100_000);
    host.notePresence(players, { [A]: { online: true } }, t0 + 105_000);
    expect(host.aiHostOf(players, t0 + 200_000)).toBe(A);
    // 전원이 끊겼으면 예전 규칙(사전순 첫 사람)으로 돌아간다.
    host.notePresence(players, { [A]: { online: false }, [B]: { online: false } }, t0 + 300_000);
    expect(host.aiHostOf(players, t0 + 400_000)).toBe(A);
    host.resetPresenceTracking();
  });

  it('[5] 마지막 사람이 AI만 남기고 나가도 — 받아야 할 레이팅을 받고 방이 닫힌다', async () => {
    const flush = fresh();
    const mA = await spawnClient('cA5', makeUser(A, 1000), { latencyMs: 0 });
    const roomId = 'room_r5';
    const sub = 'ai_medium_sub_x';
    seedRoom(mA, roomId, [A], [{ userId: sub, userName: B, isReady: true, isAI: true, aiDifficulty: 'medium', rating: 1000, subOf: B }]);
    mA.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 6, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 9000,
      players: [mkP(A, true), mkP(B, false, { placement: 2, leftGame: true, ratingChange: -16 }), mkP(sub, true, { subOf: B })],
      rankings: [B],
    });
    const p = mA.multiplayerService.leaveRoom(roomId);
    await flush(3000); await p;
    console.log(`[review 5] 마지막 사람 퇴장: 레이팅 쓰기 ${JSON.stringify(ratingWrites(A))}, 방 남음=${readServer(`rooms/${roomId}`) !== null}`);
    expect(ratingWrites(A)).toEqual([1016]);
    expect(readServer(`rooms/${roomId}`)).toBeNull();
    expect(readServer(`gameStates/${roomId}`)).toBeNull();
  }, 120_000);

  it('[7] 판 종료 보상은 방마다 한 번 — 결과 창이 다시 떠도, 새로고침 뒤에도 또 주지 않는다', () => {
    localStorage.clear();
    forgetSessionRewards();
    let computed = 0;
    const compute = () => { computed++; return { coins: 300, starShards: 40 }; };

    const first = claimMatchReward('-RealRoom1', false, compute);
    const again = claimMatchReward('-RealRoom1', false, compute);
    expect(first.fresh).toBe(true);
    expect(again.fresh).toBe(false);
    expect(again.reward).toEqual({ coins: 300, starShards: 40 });   // 받은 액수는 다시 보여 준다
    forgetSessionRewards();                                           // 새로고침
    expect(claimMatchReward('-RealRoom1', false, compute).fresh).toBe(false);
    expect(computed).toBe(1);

    // 다른 방은 따로다.
    expect(claimMatchReward('-RealRoom2', false, compute).fresh).toBe(true);

    // AI 대전: 이 페이지 안에서는 한 번, 새로고침 뒤에는 방 id 가 다시 매겨지므로 기억하지 않는다.
    expect(claimMatchReward('-LOCAL000000001001', true, compute).fresh).toBe(true);
    expect(claimMatchReward('-LOCAL000000001001', true, compute).fresh).toBe(false);
    forgetSessionRewards();
    expect(claimMatchReward('-LOCAL000000001001', true, compute).fresh).toBe(true);
    console.log(`[review 7] 보상 계산 횟수 ${computed} (방 3개 + 새로고침 뒤의 AI 대전 1)`);
    expect(computed).toBe(4);
  });

  it('[8] AI 대전을 접지 않고 다시 시작해도 — 방 id 가 다르고 앞 판의 지각 쓰기가 섞이지 않는다', async () => {
    const flush = fresh();
    const mods = await spawnClient('cSolo', makeUser('u_solo', 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    let p = ms.startLocalMatch('easiest_straight', 'm', ['easy']);
    await flush(4500);
    const id1 = await p;
    // 1판에서 예약만 해 둔 쓰기
    await ms.updatePlayerState(id1, 'u_solo', { money: 777 });
    await ms.updatePlayerState(id1, 'u_solo', { money: 999 });
    // 브라우저 '뒤로': 게임 화면만 내려간다(AI 정지 + teardown) — 판을 접는 호출은 없다
    mods.aiPlayerManager.stopAll();
    ms.teardownMultiplayer();
    p = ms.startLocalMatch('easiest_straight', 'm', ['easy']);
    await flush(500);
    const id2 = await p;
    await flush(4000);
    const me = (readServer(`gameStates/${id2}`) as any).players.find((x: any) => x.userId === 'u_solo');
    console.log(`[review 8] id1=${id1} id2=${id2}; 새 판의 내 골드=${me.money}`);
    expect(id2).not.toBe(id1);
    expect(me.money).toBe(500);
    expect(readServer(`gameStates/${id1}`)).toBeNull();   // 앞 판의 경로에 뒤늦게 생긴 것도 없다
    mods.aiPlayerManager.stopAll();
    ms.clearCurrentRoom();
    expect(ms.isLocalMatch()).toBe(false);
  }, 120_000);

  it('[8] AI 대전 중에는 만료 방 정리 타이머가 돌지 않는다 — 진짜 서버의 고아 회수 큐를 비우지 않는다', async () => {
    const flush = fresh();
    const mods = await spawnClient('cOrph', makeUser('u_orph', 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    mods.net.seedServer('rooms/-RealRoomStillAlive', { id: '-RealRoomStillAlive', hostId: 'x', createdAt: Date.now() });
    localStorage.setItem('ptd-orphan-cleanup-queue', JSON.stringify({ '-RealRoomStillAlive': Date.now() }));
    localStorage.setItem('currentRoomId', '-SomeRealWaitingRoom'); // 재접속 기록이 타이머를 살려 둔다
    ms.initForMultiplayer();   // 유저 대전 대기방 화면
    await flush(100);
    ms.teardownMultiplayer();  // '뒤로' — 방 기록이 있어 연결·타이머가 남는다
    const before = localStorage.getItem('ptd-orphan-cleanup-queue');
    const p = ms.startLocalMatch('easiest_straight', 'm', ['easy']);
    await flush(4500); await p;
    expect(ms.isLocalMatch()).toBe(true);
    await flush(10 * 60 * 1000 + 1000); // 정리 주기 한 번
    const after = localStorage.getItem('ptd-orphan-cleanup-queue');
    console.log(`[review 8] 고아 큐: 전 ${before} / AI 대전 중 정리 주기 뒤 ${after}`);
    expect(JSON.parse(after ?? '{}')).toHaveProperty('-RealRoomStillAlive');
    mods.aiPlayerManager.stopAll();
    ms.clearCurrentRoom();
    ms.stopAutoCleanup();
  }, 120_000);

  it('[9] 이미 탈락한 사람이 나갈 때 — 보드 사본을 만들지 않고 대체 AI도 없다(레이팅은 그 자리에서 정산)', async () => {
    const flush = fresh();
    const mB = await spawnClient('cB9', makeUser(B, 1000), { latencyMs: 0 });
    const roomId = 'room_r9';
    seedRoom(mB, roomId, [A, B, C]);
    mB.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 8, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true), mkP(B, false, { placement: 3 }), mkP(C, true)], rankings: [B],
    });
    mB.net.seedServer(`towerDetails/${roomId}/${B}`, { towers: boardB, updatedAt: Date.now() });
    const writesBefore = mB.net.worldStats().writes;
    const p = mB.multiplayerService.leaveRoom(roomId);
    await flush(3000); await p;
    const gs = readServer(`gameStates/${roomId}`) as any;
    const boards = Object.keys((readServer(`towerDetails/${roomId}`) as any) ?? {});
    console.log(`[review 9] 탈락자 퇴장: 대체 AI=${gs.players.some((x: any) => x.subOf === B)}, 보드 경로 ${JSON.stringify(boards)}, 쓰기 ${mB.net.worldStats().writes - writesBefore}회, 레이팅 ${JSON.stringify(ratingWrites(B))}`);
    expect(gs.players.some((x: any) => x.subOf === B)).toBe(false);
    expect(boards).toEqual([B]);
    expect(ratingWrites(B)).toEqual([968]);   // 두 사람(A·C)에게 진 것
  }, 120_000);

  it('[9] AI 담당을 내려놓으면 — 그 자리의 예약 업로드는 버려진다(새 담당의 값을 덮지 않는다)', async () => {
    const flush = fresh();
    const mA = await spawnClient('cA9', makeUser(A, 1000), { latencyMs: 0 });
    const ms = mA.multiplayerService;
    const roomId = 'room_r9b';
    const bot = 'ai_easy_bot1';
    seedRoom(mA, roomId, [A, B]);
    mA.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 2, currentPhase: 'wave', phaseEndTime: null,
      players: [mkP(A, true), mkP(B, true), mkP(bot, true, { money: 100 })], rankings: [],
    });
    let p: Promise<unknown> = ms.updatePlayerState(roomId, bot, { money: 200 });   // 즉시
    await flush(10); await p;
    p = ms.updatePlayerState(roomId, bot, { money: 300 });                          // 예약(3초 뒤)
    await flush(10); await p;
    p = ms.updatePlayerTowerDetails(roomId, bot, boardA.slice(0, 2));               // 즉시
    await flush(10); await p;
    p = ms.updatePlayerTowerDetails(roomId, bot, boardA.slice(0, 5));               // 예약
    await flush(10); await p;
    // 담당이 넘어갔다 — 새 담당이 그 사이 다른 값을 올렸다.
    ms.dropPendingFor(roomId, bot);
    mA.net.seedServer(`gameStates/${roomId}/players/2/money`, 450);
    await flush(5000);
    const botState = (readServer(`gameStates/${roomId}`) as any).players.find((x: any) => x.userId === bot);
    const botBoard = (readServer(`towerDetails/${roomId}/${bot}`) as any).towers;
    console.log(`[review 9] 담당 교체 뒤 AI money=${botState.money} (옛 예약값 300이 덮지 않음), 보드 ${botBoard.length}마리`);
    expect(botState.money).toBe(450);
    expect(botBoard.length).toBe(2);
  }, 120_000);
});
