// sim/e2e/match.e2e.ts — 새 규칙 아래에서 유저 대전이 처음부터 끝까지 도는가(실제 SDK + 에뮬레이터).
// 실행: npm run rules:e2e
//
// 준비 시간(10초·60초)은 관리자 연결로 phaseEndTime 을 당겨 건너뛴다. 그 밖의 쓰기는 전부
// MultiplayerService 가 자기 유저의 권한으로 한다. 쓰기가 규칙에 걸리면 여기서 드러난다.
import { describe, it, expect, vi, beforeAll } from 'vitest';
import { getApps, initializeApp } from 'firebase/app';
import { getDatabase, connectDatabaseEmulator, ref, set, get } from 'firebase/database';

const G = globalThis as any;
const A = 'uid_alice', B = 'uid_bob', C = 'uid_carol';
let admin: ReturnType<typeof getDatabase>;
const read = async (p: string): Promise<any> => (await get(ref(admin, p))).val();
const seed = (p: string, v: unknown) => set(ref(admin, p), v);

async function client(uid: string): Promise<any> {
  vi.resetModules();
  G.__SIM_AUTH_USER = { uid, email: '', displayName: uid, photoURL: '', rating: 1000, createdAt: 1 };
  try { return (await import('../../src/services/MultiplayerService') as any).multiplayerService; }
  finally { delete G.__SIM_AUTH_USER; }
}
const ratings = (uid: string) => (G.__SIM_DB_CALLS as any[]).filter(c => c.method === 'updateUserRating' && c.args[0] === uid).map(c => c.args[1]);
const warns: string[] = [];

async function lobby(ids: string[]) {
  G.__SIM_DB_CALLS = []; localStorage.clear(); warns.length = 0;
  const ms: Record<string, any> = {};
  for (const id of ids) ms[id] = await client(id);
  const host = ids[0];
  const R: string = await ms[host].createRoom('easiest_straight', '직선');
  for (const id of ids.slice(1)) { await ms[id].joinRoom(R); await ms[id].toggleReady(R); }
  await ms[host].startGame(R);
  // 준비가 끝난 뒤에도 구독을 열어 둔다 — 실제 화면과 같고, 트랜잭션이 서버 값에서 출발한다.
  for (const id of ids) ms[id].onGameStateUpdateWithPhase(R, () => {});
  for (const id of ids) await ms[id].markPlayerLoaded(R, id);
  await vi.waitFor(async () => expect((await read(`rooms/${R}`)).status).toBe('playing'), { timeout: 6000, interval: 100 });   // 시작 3초 뒤
  expect((await read(`gameStates/${R}`)).currentPhase).toBe('waiting_wave');
  return { R, ms };
}
const elapse = async (R: string) => { await seed(`gameStates/${R}/phaseEndTime`, Date.now() - 50); await new Promise(r => setTimeout(r, 60)); };
/** 웨이브 하나를 치른다. 살아 있는 자리 전부가 끝냈다고 적는다(AI 자리는 심판이). */
async function wave(R: string, ms: Record<string, any>, judge: string) {
  await elapse(R);
  await Promise.all(Object.values(ms).map(m => m.startSynchronizedWave(R)));     // 모두가 동시에 부른다
  const gs = await read(`gameStates/${R}`);
  expect(gs.currentPhase).toBe('wave');
  for (const p of gs.players.filter((x: any) => x.isAlive)) await (ms[p.userId] ?? ms[judge]).markWaveCompleted(R, p.userId);
  return read(`gameStates/${R}`);
}
async function battle(R: string, ms: Record<string, any>, judge: string, winners: (p1: string, p2: string) => string) {
  await elapse(R);
  await Promise.all(Object.values(ms).map(m => m.startBattlePhase(R)));
  let gs = await read(`gameStates/${R}`);
  expect(gs.currentPhase).toBe('battle');
  for (const m of gs.roundMatchups.matches) {
    const winnerId = winners(m.player1Id, m.player2Id);
    const result = {
      matchId: `m_${gs.currentRound}_${m.player1Id}`, roundNumber: gs.currentRound, player1Id: m.player1Id, player2Id: m.player2Id, winnerId,
      player1RemainingPokemon: winnerId === m.player1Id ? 4 : 0, player2RemainingPokemon: winnerId === m.player1Id ? 0 : 4,
      lifeLost: 7, battleLog: [], timestamp: Date.now(),
    };
    // 두 사람이 같은 결과를 각자 올린다.
    await Promise.all([m.player1Id, m.player2Id].map(id => (ms[id] ?? ms[judge]).submitBattleResult(R, result)));
  }
  gs = await read(`gameStates/${R}`);
  await Promise.all(Object.values(ms).map(m => m.startWaitingWavePhase(R)));
  return gs;
}
const seat = (gs: any, id: string) => gs.players.find((p: any) => p.userId === id);

beforeAll(() => {
  const app = getApps().find(a => a.name === 'admin') ?? initializeApp({ projectId: 'demo-rulecheck', databaseURL: 'https://demo-rulecheck-default-rtdb.firebaseio.com' }, 'admin');
  admin = getDatabase(app);
  connectDatabaseEmulator(admin, '127.0.0.1', Number(process.env.RULES_DB_PORT || 9900), { mockUserToken: 'owner' });
  const w = console.warn.bind(console);
  console.warn = (...a: any[]) => { const s = a.map(x => x?.message ?? String(x)).join(' '); if (/permission/i.test(s) && !s.startsWith('[20')) warns.push(s); w(...a); };
});

describe('유저 대전 — 규칙 아래에서 처음부터 끝까지', () => {
  it('세 사람: 만들기 → 참가 → 시작 → 여섯 라운드(배틀 두 번) → 탈락 → 끝 → 정리', async () => {
    const { R, ms } = await lobby([A, B, C]);
    for (let r = 1; r <= 6; r++) {
      const gs = await wave(R, ms, A);
      expect(gs.currentRound).toBe(r);
      expect(gs.currentPhase).toBe(r % 3 === 0 ? 'waiting_battle' : 'waiting_wave');
      if (r % 3 === 0) {
        const after = await battle(R, ms, A, p1 => p1);
        const { player1Id: win, player2Id: lose } = after.roundMatchups.matches[0];
        expect(seat(after, win).rewardLedger.round).toBe(r);
        expect(seat(after, win).rewardLedger.gold).toBeGreaterThan(0);
        expect(seat(after, lose).rewardLedger.lives).toBeLessThan(0);
        expect((await read(`gameStates/${R}`)).currentPhase).toBe('waiting_wave');
      }
    }
    await ms[C].playerDefeated(R, C);
    await ms[B].playerDefeated(R, B);
    let gs = await read(`gameStates/${R}`);
    expect(gs.rankings).toEqual([C, B]);
    for (const id of [A, B, C]) await ms[id].finalizeGame(R);
    expect(seat(await read(`gameStates/${R}`), A).placement).toBe(1);
    expect((await read(`rooms/${R}`)).status).toBe('finished');
    expect(ratings(A)[0]).toBeGreaterThan(1000);
    expect(ratings(C)[0]).toBeLessThan(1000);
    for (const id of [B, A, C]) await ms[id].leaveRoom(R);
    expect(await read(`rooms/${R}`)).toBeNull();
    expect(await read(`gameStates/${R}`)).toBeNull();
    expect(await read(`towerDetails/${R}`)).toBeNull();
    expect(warns).toEqual([]);
  });

  it('방장이 배틀 중에 나가도 판이 이어지고, AI가 자리를 받아 다음 배틀까지 간다', async () => {
    const { R, ms } = await lobby([A, B, C]);
    for (let r = 1; r <= 3; r++) await wave(R, ms, A);
    await elapse(R);
    await ms[B].startBattlePhase(R);
    const draw = (await read(`gameStates/${R}`)).roundMatchups.matches[0];
    await ms[A].leaveRoom(R);                       // 방장 이탈(대진에 들어 있을 수도, 부전승일 수도 있다)
    delete ms[A];
    const judge = B;
    await ms[judge].submitBattleResult(R, {
      matchId: 'm', roundNumber: 3, ...draw, winnerId: draw.player2Id, player1RemainingPokemon: 0, player2RemainingPokemon: 5, lifeLost: 8, battleLog: [], timestamp: Date.now(),
    });
    await ms[judge].startWaitingWavePhase(R);
    let gs = await read(`gameStates/${R}`);
    const sub = gs.players.find((p: any) => p.subOf === A);
    expect(sub).toMatchObject({ isAlive: true });
    expect(gs.players.some((p: any) => p.rewardLedger?.lives < 0)).toBe(true);
    for (let r = 4; r <= 6; r++) gs = await wave(R, ms, judge);
    expect(gs.currentPhase).toBe('waiting_battle');
    await battle(R, ms, judge, (p1) => p1);
    expect((await read(`gameStates/${R}`)).currentPhase).toBe('waiting_wave');
    await ms[B].leaveRoom(R);
    expect(await read(`rooms/${R}`)).not.toBeNull();   // 아직 C 가 남아 있다
    await ms[C].leaveRoom(R);
    expect(await read(`rooms/${R}`)).toBeNull();
    expect(ratings(A)[0]).toBeLessThan(1000);
    expect(ratings(C)[0]).toBeGreaterThan(1000);
    expect(warns).toEqual([]);
  });

  it('끊긴 사람은 90초 뒤 AI에게 넘어가고, 그 자리를 심판이 맡아 진행한다', async () => {
    const { R, ms } = await lobby([A, B]);
    await wave(R, ms, A);
    await seed(`presence/${R}/${B}`, { online: false, lastSeen: Date.now() - 95_000 });
    delete ms[B];
    await ms[A].forfeitToAI(R, B);
    const room = await read(`rooms/${R}`);
    expect(room.players.map((p: any) => p.isAI)).toEqual([false, true]);
    for (let r = 2; r <= 3; r++) await wave(R, ms, A);
    await battle(R, ms, A, () => A);
    await ms[A].leaveRoom(R);
    expect(await read(`rooms/${R}`)).toBeNull();
    expect(ratings(A)[0]).toBeGreaterThan(1000);
    expect(warns).toEqual([]);
  });

  it('두 사람이 동시에 나가도 방이 남지 않는다', async () => {
    const { R, ms } = await lobby([A, B]);
    await Promise.all([ms[A].leaveRoom(R), ms[B].leaveRoom(R)]);
    expect(await read(`rooms/${R}`)).toBeNull();
    expect(await read(`gameStates/${R}`)).toBeNull();
  });

  it('대기방: 참가자 이탈·강퇴·방장 이탈', async () => {
    G.__SIM_DB_CALLS = []; localStorage.clear();
    const a = await client(A), b = await client(B), c = await client(C);
    const R = await a.createRoom('easiest_straight', '직선');
    await b.joinRoom(R); await c.joinRoom(R);
    await b.leaveRoom(R);
    await a.kickPlayer(R, C);
    expect((await read(`rooms/${R}`)).players.map((p: any) => p.userId)).toEqual([A]);
    await a.leaveRoom(R);
    expect(await read(`rooms/${R}`)).toBeNull();
  });
});
