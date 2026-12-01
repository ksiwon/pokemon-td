// sim/multi2/pveLocal.sim.ts
// AI 대전(PvE) — 나 1명 + AI N명이 **서버 없이** 한 판을 끝까지 도는가.
// 실행: npm run sim:pve
//
// 여기서 재는 것:
//   ① 완주: 방 생성 → 시작 → 웨이브/배틀 반복 → 한 명 남을 때까지. 유저 대전과 같은 MultiplayerService 가
//      인메모리 저장소 위에서 그대로 돈다(rtdbDriver 의 로컬 모드).
//   ② 서버 접촉 0: 진짜 RTDB 쪽 함수 호출 0, 연결 관리 함수(init/presence/release) 호출 0, Firestore 쓰기 0.
//   ③ 레이팅·멀티 업적과 무관: ratingChange 기록 없음, updateUserRating 호출 없음.
//   ④ 보상은 유저 대전의 절반.
//   ⑤ 판을 나간 뒤에 깨어난 AI 타이머가 진짜 서버로 새지 않는다.
//
// 사람 쪽은 2인 하네스의 HeadlessClient(GameLayout 미러)를 그대로 쓰고, AI는 실코드(AIPlayer)가 돈다.

import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { buildBoard } from '../support/teamBuilder';
import { BOARD_SPECS } from '../pvp/boards';
import { spawnClient, makeUser, ClientModules } from '../net/clientKit';
import { resetWorld, readServer } from '../net/rtdb';
import { HeadlessClient, WaveScript } from './client';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import { matchEndReward, PVE_REWARD_RATE } from '../../src/services/battleRewards';
import type { AIDifficulty, TowerDetail } from '../../src/types/multiplayer';

const ME = 'u_solo';
const G = globalThis as any;
const spec = (name: string) => BOARD_SPECS.find(s => s.name === name)!;

let boardStrong: TowerDetail[] = [];
let boardWeak: TowerDetail[] = [];

interface PveRun {
  roomId: string;
  mods: ClientModules;
  client: HeadlessClient;
  driver: typeof import('../../src/services/rtdb/rtdbDriver');
  roomAtStart: any;
  finalState: any;
  rounds: number;
  endedBy: 'gameover' | 'timeout';
  virtualSec: number;
  flush: (ms: number) => Promise<unknown>;
}

async function runPve(opts: {
  ais: AIDifficulty[]; board: TowerDetail[]; pveLeak?: (round: number) => number; maxVirtualMs?: number;
}): Promise<PveRun> {
  resetWorld();
  localStorage.removeItem('currentRoomId');
  G.__SIM_DB_CALLS = [];
  G.__SIM_FB_CALLS = {};
  vi.useFakeTimers({ now: 1_760_000_000_000 });
  const flush = (ms: number) => vi.advanceTimersByTimeAsync(ms);

  const mods = await spawnClient('cSolo', makeUser(ME, 1000), { latencyMs: 0 });
  // 같은 모듈 그래프의 드라이버 — 이 클라이언트의 MultiplayerService 가 쓰는 바로 그 인스턴스다.
  const driver = await import('../../src/services/rtdb/rtdbDriver');
  driver.resetRtdbDriverStats();

  const ms = mods.multiplayerService;
  const pStart = ms.startLocalMatch('easiest_straight', '직선', opts.ais);
  await flush(4500); // startGame 의 3초 뒤 'playing' 전환까지
  const roomId: string = await pStart;
  const roomAtStart = readServer(`rooms/${roomId}`);

  const script: WaveScript = {
    durationMs: () => 6000,
    pveLeak: opts.pveLeak ?? (() => 0),
    goldGain: () => 60,
    board: () => opts.board,
    arenaMs: 2000,
  };
  const client = new HeadlessClient(mods, roomId, script);
  client.start();

  const t0 = Date.now();
  const maxVirtualMs = opts.maxVirtualMs ?? 60 * 60 * 1000;
  let endedBy: PveRun['endedBy'] = 'timeout';
  let finalState: any = null;
  while (Date.now() - t0 < maxVirtualMs) {
    await flush(500);
    const gs = readServer(`gameStates/${roomId}`) as any;
    if (!gs) { endedBy = 'gameover'; break; }
    finalState = gs;
    const alive = (gs.players ?? []).filter((p: any) => p.isAlive);
    const humanAlive = alive.some((p: any) => !String(p.userId).startsWith('ai_'));
    if (alive.length <= 1 || !humanAlive) { endedBy = 'gameover'; break; }
  }
  await flush(5000); // 결과 화면 닫기(finalizeGame)까지
  finalState = readServer(`gameStates/${roomId}`) ?? finalState;

  return {
    roomId, mods, client, driver, roomAtStart, finalState,
    rounds: finalState?.currentRound ?? 0, endedBy,
    virtualSec: Math.round((Date.now() - t0) / 1000), flush,
  };
}

describe('AI 대전(PvE) — 서버 없이 한 판', () => {
  beforeAll(async () => {
    setRngSource(mulberry32(20260711));
    boardStrong = (await buildBoard('water6', '', spec('water6').members)).details;
    boardWeak = (await buildBoard('tank6', '', spec('tank6').members)).details.slice(0, 1);
  }, 120_000);

  afterEach(() => { vi.useRealTimers(); });

  it('사람 1 + AI 3: 방 생성부터 우승까지 완주하고, 서버를 한 번도 건드리지 않는다', async () => {
    const r = await runPve({ ais: ['easy', 'medium', 'easy'], board: boardStrong });
    const ms = r.mods.multiplayerService;

    // ── 방 모양 ──
    expect(r.roomId.startsWith('-LOCAL')).toBe(true);
    expect(r.roomAtStart.mode).toBe('pve');
    expect(r.roomAtStart.players).toHaveLength(4);
    expect(r.roomAtStart.players.filter((p: any) => p.isAI)).toHaveLength(3);
    // 방 id 를 localStorage 에 남기지 않는다(새로고침 뒤 진짜 서버로 재접속을 시도하게 된다).
    expect(localStorage.getItem('currentRoomId')).toBeNull();

    // ── 완주 ──
    console.log(`[pve] 완주: R${r.rounds}, ${r.endedBy}, 가상 ${r.virtualSec}s`);
    expect(r.endedBy).toBe('gameover');
    expect(r.rounds).toBeGreaterThanOrEqual(3); // 최소한 배틀 페이즈(3웨이브마다)를 한 번은 지났다
    expect(r.client.trace.errors).toEqual([]);
    expect(r.client.trace.gameOverSeen).toBe(true);
    const players: any[] = r.finalState.players;
    const me = players.find(p => p.userId === ME);
    const ais = players.filter(p => String(p.userId).startsWith('ai_'));
    // 누가 이기는지는 재지 않는다(AI는 난수로 사고, 사람 쪽 보드는 고정이라 판마다 다르다).
    // 재는 것은 "끝까지 갔고 순위가 매겨졌다"이다.
    console.log(`[pve] 결과: 나 ${me.isAlive ? '우승' : me.placement + '위 탈락'} / AI 생존 ${ais.filter(p => p.isAlive).length}명`);
    if (me.isAlive) {
      expect(me.placement).toBe(1);
      expect(ais.every(p => !p.isAlive && typeof p.placement === 'number')).toBe(true);
    } else {
      expect(me.placement).toBeGreaterThanOrEqual(2);
    }
    // AI들이 실제로 굴렀다: 전부 웨이브를 치렀고, 보드를 사서 올렸다.
    expect(ais.every(p => p.wave >= 1)).toBe(true);
    expect(ais.every(p => p.towers >= 1)).toBe(true);
    // 배틀이 실제로 있었다(사람의 전적이 쌓였다).
    expect((me.battleRecord?.wins ?? 0) + (me.battleRecord?.losses ?? 0)).toBeGreaterThan(0);

    // ── 레이팅과 무관 ──
    expect(players.some(p => p.ratingChange !== undefined)).toBe(false);
    const dbCalls: Array<{ method: string }> = G.__SIM_DB_CALLS;
    expect(dbCalls.filter(c => c.method === 'updateUserRating')).toEqual([]);

    // ── 서버 접촉 0 ──
    const stats = r.driver.rtdbDriverStats();
    console.log(`[pve] 저장소 호출: 로컬 ${stats.localCalls} / 진짜 ${stats.realCalls} / 막은 지각생 ${stats.blockedStale}`);
    expect(stats.realCalls).toBe(0);
    expect(stats.localCalls).toBeGreaterThan(100);
    expect(G.__SIM_FB_CALLS).toEqual({}); // initRtdbListeners·registerPresence·releaseRtdbConnection 전부 0회
    expect(ms.isLocalMatch()).toBe(true);

    // ── 보상은 유저 대전의 절반 ──
    expect(PVE_REWARD_RATE).toBe(0.5);
    for (let place = 1; place <= 8; place++) {
      const pvp = matchEndReward(place, false);
      const pve = matchEndReward(place, true);
      expect(pve.coins).toBe(Math.round(pvp.coins * 0.5));
      expect(pve.starShards).toBe(Math.round(pvp.starShards * 0.5));
    }
    expect(matchEndReward(1, true)).toEqual({ coins: 150, starShards: 20 });

    // ── 나간 뒤 ──
    const pLeave = r.client.leave();
    await r.flush(2000);
    await pLeave;
    expect(ms.isLocalMatch()).toBe(false);
    expect(ms.getCurrentRoomId()).toBeNull();
    // AI의 예약 타이머(구매 대기·웨이브 처리·3초 묶음 업로드)가 깨어날 시간을 충분히 준다.
    await r.flush(90_000);
    const after = r.driver.rtdbDriverStats();
    console.log(`[pve] 나간 뒤 90초: 진짜 ${after.realCalls} / 막은 지각생 ${after.blockedStale}`);
    expect(after.realCalls).toBe(0);
    expect(G.__SIM_FB_CALLS).toEqual({});
  }, 900_000);

  it('내가 먼저 탈락하면 남은 AI끼리 끝까지 가지 않고 바로 결과가 뜬다', async () => {
    // 타워 한 마리 + 웨이브마다 라이프 10씩 새는 사람 — AI보다 먼저 죽는다.
    const r = await runPve({ ais: ['hard', 'hard'], board: boardWeak, pveLeak: () => 10 });
    console.log(`[pve] 선탈락: R${r.rounds}, ${r.endedBy}, 가상 ${r.virtualSec}s`);
    expect(r.endedBy).toBe('gameover');
    expect(r.client.trace.errors).toEqual([]);
    const players: any[] = r.finalState.players;
    const me = players.find(p => p.userId === ME);
    expect(me.isAlive).toBe(false);
    expect(r.client.trace.gameOverSeen).toBe(true);
    // AI는 아직 둘 다(또는 일부) 살아 있다 — 그래도 판은 닫혔다.
    expect(players.filter(p => p.isAlive && String(p.userId).startsWith('ai_')).length).toBeGreaterThanOrEqual(1);
    expect(r.driver.rtdbDriverStats().realCalls).toBe(0);
    expect((G.__SIM_DB_CALLS as Array<{ method: string }>).filter(c => c.method === 'updateUserRating')).toEqual([]);
    await r.client.leave().catch(() => {});
  }, 900_000);

  it('AI는 1~7명 — 0명이면 시작할 수 없고, 8명을 넘겨도 7명까지만 들어간다', async () => {
    resetWorld();
    vi.useFakeTimers({ now: 1_760_000_000_000 });
    const mods = await spawnClient('cSolo2', makeUser(ME, 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    await expect(ms.startLocalMatch('easiest_straight', '직선', [])).rejects.toThrow();
    expect(ms.isLocalMatch()).toBe(false);

    const many: AIDifficulty[] = Array.from({ length: 12 }, () => 'easy');
    const p = ms.startLocalMatch('easiest_straight', '직선', many);
    await vi.advanceTimersByTimeAsync(4500);
    const roomId = await p;
    const room = readServer(`rooms/${roomId}`) as any;
    expect(room.players).toHaveLength(8);
    // 이름이 겹치지 않는다(누가 누군지 구분).
    expect(new Set(room.players.map((x: any) => x.userName)).size).toBe(8);
    await ms.leaveRoom(roomId);
  }, 120_000);

  it('유저 대전 방에는 AI를 넣을 수 없고, 혼자서는 시작할 수 없다', async () => {
    resetWorld();
    vi.useFakeTimers({ now: 1_760_000_000_000 });
    const flush = (ms: number) => vi.advanceTimersByTimeAsync(ms);
    const mods = await spawnClient('cHost', makeUser('u_host', 1000), { latencyMs: 0 });
    const ms = mods.multiplayerService;
    ms.initForMultiplayer();
    await flush(500);
    const pRoom = ms.createRoom('easiest_straight', '직선');
    await flush(500);
    const roomId = await pRoom;
    expect((readServer(`rooms/${roomId}`) as any).mode).toBe('pvp');

    await expect(ms.addAI(roomId, 'easy')).rejects.toThrow('MP_AI_NOT_ALLOWED');
    const pStart = ms.startGame(roomId).catch((e: Error) => e);
    await flush(500);
    const err = await pStart;
    expect(err).toBeInstanceOf(Error);
    expect(readServer(`gameStates/${roomId}`)).toBeNull();
    ms.stopAutoCleanup();
  }, 120_000);
});
