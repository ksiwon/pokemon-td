// sim/multi2/handover.sim.ts
// 유저 대전에서 누가 중간에 나갔을 때 — 그 자리를 AI가 이어받는가.
// 실행: npm run sim:handover
//
// 여기서 재는 것:
//   ① 인수: 나간 사람은 그 순간 패배로 확정되고(isAlive=false, 순위 기록), 새 AI 자리가
//      돈·라이프·웨이브·보드를 그대로 물려받아 **살아 있는 채로** 들어온다.
//   ② 판이 계속된다: 남은 사람이 AI를 돌려(aiHost) 웨이브·배틀이 끝까지 이어진다.
//      방장이 나간 경우에도 같다(AI 담당만 넘어간다 — hostId 는 실서버 규칙상 바꿀 수 없어 그대로 둔다).
//   ③ 레이팅: 나간 사람은 나가는 순간 자기 레이팅을 깎아 쓴다(예전엔 결과 화면을 닫을 때만 써서
//      중간에 나가면 안 깎였다). 남은 사람은 끝났을 때 오른다. AI의 성적은 누구의 레이팅에도 안 들어간다.
//   ④ 탈락 순서로 ELO 를 가른다: 인수 때문에 placement 숫자가 겹쳐도 서로에게 진 것으로 계산되지 않는다.
//
// 두 사람은 2인 하네스(match.ts)로 돌리고, AI는 실코드(AIPlayer)가 돈다.

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { buildBoard } from '../support/teamBuilder';
import { BOARD_SPECS } from '../pvp/boards';
import type { MultiplayerGameState, PlayerGameState, TowerDetail } from '../../src/types/multiplayer';
import { runTwoPlayerMatch, checkInvariants, readServer, PlayerSpec } from './match';
import { teamFingerprint } from './client';
import { spawnClient, makeUser } from '../net/clientKit';
import { setRngSource, mulberry32 } from '../../src/utils/rng';

const A = 'u_alice'; // 방을 만든 사람(방장)
const B = 'u_bob';
const G = globalThis as any;
const spec = (name: string) => BOARD_SPECS.find(s => s.name === name)!;

let boardStrong: TowerDetail[] = [];
let boardTank: TowerDetail[] = [];

const P = (uid: string, clientId: string, board: TowerDetail[]): PlayerSpec => ({
  uid, clientId, board, latencyMs: 20,
  waveMs: () => 6000, pveLeak: () => 0, goldGain: () => 60,
});

interface Snap { gs: any; room: any; towers: any }
const snapshot = (roomId: string): Snap => ({
  gs: readServer(`gameStates/${roomId}`),
  room: readServer(`rooms/${roomId}`),
  towers: readServer(`towerDetails/${roomId}`),
});

const ratingWrites = (uid: string): number[] =>
  (G.__SIM_DB_CALLS as Array<{ method: string; args: unknown[] }>)
    .filter(c => c.method === 'updateUserRating' && c.args[0] === uid)
    .map(c => c.args[1] as number);

describe('유저 대전 — 이탈 자리 AI 인수', () => {
  beforeAll(async () => {
    setRngSource(mulberry32(20260711));
    boardStrong = (await buildBoard('water6', '', spec('water6').members)).details;
    boardTank = (await buildBoard('tank6', '', spec('tank6').members)).details;
  }, 120_000);

  afterEach(() => { vi.useRealTimers(); });

  it('H1 참가자가 나간다 — 자리를 AI가 물려받고, 남은 사람이 AI를 돌려 판이 끝까지 간다', async () => {
    G.__SIM_DB_CALLS = [];
    let before: Snap | null = null;
    let after: Snap | null = null;
    const r = await runTwoPlayerMatch({
      players: [P(A, 'cA', boardStrong), P(B, 'cB', boardTank)],
      maxRounds: 80,
      maxVirtualMs: 60 * 60 * 1000,
      events: [{
        // 배틀을 한 번 치른 뒤(R4 준비 시간) — 전적·원장이 쌓인 상태에서 넘겨야 승계를 제대로 잰다.
        when: gs => gs.currentRound === 4 && gs.currentPhase === 'wave',
        label: 'B leaveRoom',
        run: async ctx => {
          before = snapshot(ctx.roomId);
          await ctx.clients[B].leave();
          after = snapshot(ctx.roomId);
        },
      }],
    });
    expect(r.eventErrors).toEqual([]);
    expect(checkInvariants(r, [A, B])).toEqual([]);
    expect(before && after).toBeTruthy();

    // ── ① 인수 직후 ──
    const bBefore: PlayerGameState = before!.gs.players.find((p: any) => p.userId === B);
    const bAfter: PlayerGameState = after!.gs.players.find((p: any) => p.userId === B);
    const sub: PlayerGameState = after!.gs.players.find((p: any) => p.subOf === B);
    expect(bBefore.isAlive).toBe(true);
    expect(bAfter.isAlive).toBe(false);
    expect(bAfter.leftGame).toBe(true);
    expect(bAfter.placement).toBe(2);
    expect(after!.gs.rankings).toContain(B);
    expect(sub).toBeTruthy();
    expect(sub.userId.startsWith('ai_')).toBe(true);
    expect(sub.isAlive).toBe(true);
    expect(sub.userName).toBe(bBefore.userName);
    // 돈·라이프·웨이브·전적을 그대로(아직 반영 못 한 배틀 보상까지 더해서) 물려받는다.
    const ledger = bBefore.rewardLedger ?? { gold: 0, lives: 0, round: 0 };
    const applied = bBefore.appliedReward ?? { gold: 0, lives: 0 };
    expect(sub.lives).toBe(bBefore.lives + (ledger.lives - applied.lives));
    expect(sub.money).toBe(bBefore.money + (ledger.gold - applied.gold));
    expect(sub.wave).toBe(bBefore.wave);
    expect(sub.battleRecord).toEqual(bBefore.battleRecord);
    console.log(`[handover] H1 인수: lives ${bBefore.lives}→${sub.lives}, money ${bBefore.money}→${sub.money}, 전적 ${JSON.stringify(sub.battleRecord)}`);
    // 보드도 그대로 복사됐다.
    expect(teamFingerprint(after!.towers[sub.userId].towers)).toBe(teamFingerprint(before!.towers[B].towers));
    // 방 명단: 사람은 빠지고 AI가 올라왔다. 방장은 그대로 A.
    expect(after!.room.players.some((p: any) => p.userId === B)).toBe(false);
    expect(after!.room.players.find((p: any) => p.userId === sub.userId)).toMatchObject({ isAI: true, subOf: B });
    expect(after!.room.hostId).toBe(A);

    // ── ③ 나간 사람의 레이팅은 나가는 순간 깎인다 ──
    expect(bAfter.ratingChange).toBe(-16);         // 같은 레이팅끼리: 32 × (0 − 0.5)
    expect(ratingWrites(B)).toEqual([1000 - 16]);

    // ── ② 판이 끝까지 간다 ──
    console.log(`[handover] H1 종료: R${r.rounds}, ${r.endedBy}, 가상 ${Math.round(r.virtualMs / 1000)}s`);
    expect(r.endedBy).toBe('gameover');
    expect(r.rounds).toBeGreaterThan(4);
    const final: PlayerGameState[] = r.finalState.players;
    const subFinal = final.find(p => p.subOf === B)!;
    // AI가 실제로 굴렀다(웨이브가 올라갔다).
    expect(subFinal.wave).toBeGreaterThan(sub.wave);
    expect(r.traces[A].gameOverSeen).toBe(true);

    // ── ③ 남은 사람 · AI ──
    const aFinal = final.find(p => p.userId === A)!;
    // A는 B(사람)를 이겼다 — 그 뒤 AI에게 지든 이기든 레이팅은 +16 이다(AI 성적은 무영향).
    expect(aFinal.ratingChange).toBe(16);
    expect(ratingWrites(A).every(v => v === 1016)).toBe(true);
    expect(ratingWrites(A).length).toBeGreaterThanOrEqual(1);
    expect(subFinal.ratingChange).toBeUndefined();
    console.log(`[handover] H1 결과: A ${aFinal.isAlive ? '생존' : '탈락'}, 대체 AI ${subFinal.isAlive ? '생존' : '탈락'} → A 레이팅 +${aFinal.ratingChange}`);
  }, 900_000);

  it('H2 방장이 나간다 — AI 담당이 남은 사람에게 넘어가고 판이 이어진다 (hostId 는 그대로)', async () => {
    G.__SIM_DB_CALLS = [];
    let after: Snap | null = null;
    let subWaveAtLeave = -1;
    const r = await runTwoPlayerMatch({
      players: [P(A, 'cA', boardTank), P(B, 'cB', boardStrong)],
      maxRounds: 80,
      maxVirtualMs: 60 * 60 * 1000,
      events: [{
        when: gs => gs.currentRound === 2 && gs.currentPhase === 'waiting_wave',
        label: 'A(방장) leaveRoom',
        run: async ctx => {
          await ctx.clients[A].leave();
          after = snapshot(ctx.roomId);
          subWaveAtLeave = after.gs.players.find((p: any) => p.subOf === A)?.wave ?? -1;
        },
      }],
    });
    expect(r.eventErrors).toEqual([]);
    expect(checkInvariants(r, [A, B])).toEqual([]);

    const sub = after!.gs.players.find((p: any) => p.subOf === A);
    expect(sub?.isAlive).toBe(true);
    // hostId 는 바꾸지 않는다 — 실서버 규칙이 막는다(바꾸려 들면 퇴장 자체가 거절된다).
    // 게임 중에는 hostId 를 읽는 곳이 없고, AI 담당은 uid 순으로 정해져 B에게 넘어간다.
    expect(after!.room.hostId).toBe(A);
    expect(after!.room.players.some((p: any) => p.userId === A)).toBe(false);

    // B가 AI를 이어 돌린다 — 나간 뒤로 AI의 웨이브가 계속 올라갔다.
    const final: PlayerGameState[] = r.finalState.players;
    const subFinal = final.find(p => p.subOf === A)!;
    console.log(`[handover] H2 종료: R${r.rounds}, ${r.endedBy} · 대체 AI 웨이브 ${subWaveAtLeave}→${subFinal.wave}`);
    expect(subFinal.wave).toBeGreaterThan(subWaveAtLeave);
    expect(r.endedBy).toBe('gameover');

    // 레이팅: 나간 방장은 패배, 남은 사람은 승리.
    expect(final.find(p => p.userId === A)!.ratingChange).toBe(-16);
    expect(final.find(p => p.userId === B)!.ratingChange).toBe(16);
    expect(ratingWrites(A)).toEqual([984]);
    expect(ratingWrites(B).every(v => v === 1016)).toBe(true);
    expect(subFinal.ratingChange).toBeUndefined();
  }, 900_000);

  it('H3 이미 탈락한 사람이 나가면 AI가 들어오지 않는다(넘길 자리가 없다) — 레이팅만 정산된다', async () => {
    G.__SIM_DB_CALLS = [];
    vi.useFakeTimers({ now: 1_760_000_000_000 });
    const mods = await spawnClient('cX', makeUser(B, 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    const roomId = 'room_h3';
    const mkP = (userId: string, isAlive: boolean, extra: Partial<PlayerGameState> = {}): PlayerGameState => ({
      userId, userName: userId, wave: 5, lives: isAlive ? 30 : 0, money: 100, towers: 3,
      isAlive, rating: 1000, waveCompleted: false,
      battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
    });
    mods.net.seedServer(`rooms/${roomId}`, {
      id: roomId, name: 'r', mapId: 'easiest_straight', mapName: 'm', hostId: A, hostName: A,
      players: [
        { userId: A, userName: A, isReady: true, isAI: false, rating: 1000 },
        { userId: B, userName: B, isReady: true, isAI: false, rating: 1000 },
        { userId: 'u_carol', userName: 'u_carol', isReady: true, isAI: false, rating: 1000 },
      ],
      maxPlayers: 8, status: 'playing', createdAt: Date.now(),
      memberIds: { [A]: true, [B]: true, u_carol: true }, mode: 'pvp',
    });
    mods.net.seedServer(`gameStates/${roomId}`, {
      roomId, startTime: Date.now(), currentRound: 5, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 10000,
      players: [mkP(A, true), mkP(B, false, { placement: 3 }), mkP('u_carol', true)],
      rankings: [B],
    });
    const pLeave = ms.leaveRoom(roomId);
    await vi.advanceTimersByTimeAsync(2000);
    await pLeave;
    const gs = readServer(`gameStates/${roomId}`) as any;
    expect(gs.players).toHaveLength(3);                       // AI가 추가되지 않았다
    expect(gs.players.some((p: any) => p.subOf)).toBe(false);
    expect(gs.players.find((p: any) => p.userId === B).ratingChange).toBe(-32); // 살아 있는 두 사람 모두에게 패배
    expect(ratingWrites(B)).toEqual([968]);
    const room = readServer(`rooms/${roomId}`) as any;
    expect(room.players.map((p: any) => p.userId)).toEqual([A, 'u_carol']);
  }, 60_000);

  it('H4 ELO 는 탈락 순서로 가른다 — 인수 때문에 순위 숫자가 겹쳐도 서로에게 지지 않는다', async () => {
    const mods = await spawnClient('cElo', makeUser('u_elo', 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    const mk = (userId: string, isAlive: boolean, placement?: number, extra: Partial<PlayerGameState> = {}): PlayerGameState => ({
      userId, userName: userId, wave: 9, lives: isAlive ? 20 : 0, money: 0, towers: 0, isAlive, rating: 1000,
      ...(placement !== undefined ? { placement } : {}), ...extra,
    });
    // H1 이 3명 살아 있을 때 나갔고(3위 기록), 그 자리를 AI가 이어받았다. 그래서 다음에 떨어진
    // H2 도 "살아 있는 3명 중 탈락" = 3위가 찍혔다. H3 는 끝까지 남았다.
    const gs = {
      roomId: 'x', startTime: 0, currentRound: 9, currentPhase: 'waiting_wave', encounterRecord: {}, battleResults: [],
      players: [
        mk('h1', false, 3, { leftGame: true }),
        mk('ai_medium_sub_1', false, 2, { subOf: 'h1' }),
        mk('h2', false, 3),
        mk('h3', true, 1),
      ],
      rankings: ['h1', 'h2', 'ai_medium_sub_1'],
    } as unknown as MultiplayerGameState;
    const ch: Map<string, number> = ms.computeRatingChanges(gs);
    // h1: 둘 다에게 짐(−32) / h2: h1 에게 이기고 h3 에게 짐(0) / h3: 둘 다 이김(+32). 합 0.
    expect(ch.get('h1')).toBe(-32);
    expect(ch.get('h2')).toBe(0);
    expect(ch.get('h3')).toBe(32);
    expect(ch.has('ai_medium_sub_1')).toBe(false);
    expect([...ch.values()].reduce((a, b) => a + b, 0)).toBe(0);

    // 결과 창에 보여 줄 값 — 서버에 적힌 것이 있으면 그것, 없으면 계산값. 창을 아직 안 닫은 사람의 칸이 비지 않는다.
    //   (h1 은 나갈 때 −32 가 적혔고, h2·h3 는 아직 아무도 창을 닫지 않아 비어 있는 상태)
    const atModal = gs.players.map(p => (p.userId === 'h1' ? { ...p, ratingChange: -32 } : p));
    const shown: Map<string, number> = ms.ratingChangesForDisplay(atModal, gs.rankings);
    expect(shown.get('h1')).toBe(-32);
    expect(shown.get('h2')).toBe(0);
    expect(shown.get('h3')).toBe(32);
    expect(shown.has('ai_medium_sub_1')).toBe(false);
    // 적힌 값이 계산값과 다르면(이론상 없지만) 적힌 값이 이긴다 — 화면이 서버 기록과 어긋나지 않게.
    const recorded = gs.players.map(p => (p.userId === 'h3' ? { ...p, ratingChange: 30 } : p));
    expect(ms.ratingChangesForDisplay(recorded, gs.rankings).get('h3')).toBe(30);

    // 사람이 한 명뿐이면(상대가 전부 AI) 레이팅이 움직이지 않는다.
    const solo = { ...gs, players: [mk('h3', true, 1), mk('ai_easy_1', false, 2)], rankings: ['ai_easy_1'] } as unknown as MultiplayerGameState;
    expect(ms.computeRatingChanges(solo).size).toBe(0);
    expect(ms.ratingChangesForDisplay(solo.players, solo.rankings).size).toBe(0);
  }, 60_000);
});
