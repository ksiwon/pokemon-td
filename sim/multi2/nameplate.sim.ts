// sim/multi2/nameplate.sim.ts
// 꾸미기(칭호·이름표 테두리)가 멀티 방과 게임 상태까지 따라가는가.
// 실행: npm run sim:nameplate
//
// 고정하는 계약:
//   1) 끼우고 들어간 사람의 title/frame 이 방(rooms)과 게임 상태(gameStates)에 실린다
//   2) 꾸미지 않은 사람은 키 자체가 없다 — 쓰기 크기가 예전과 같고, RTDB가 undefined 로 거절하지 않는다
//   3) AI 자리는 꾸미기를 달지 않는다(AI 대전 = 로컬 방에서 확인. 유저 대전 방에는 AI를 못 넣는다)
//   4) 남이 방에 적어 넣은 엉터리 값은 그릴 때 기본으로 떨어진다(sanitizeLook)

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { resetWorld, readServer } from '../net/rtdb';
import { spawnClient, makeUser, ClientModules } from '../net/clientKit';
import { COSMETICS_STORAGE_KEY, sanitizeLook } from '../../src/services/CosmeticsService';
import { DEFAULT_FRAME } from '../../src/data/cosmetics';

const flush = (ms = 500) => vi.advanceTimersByTimeAsync(ms);
const enterLobby = (c: ClientModules) => c.multiplayerService.onRoomsUpdate(() => {});

describe('이름표가 멀티까지 따라간다', () => {
  let A: ClientModules;
  let B: ClientModules;

  beforeEach(async () => {
    resetWorld();
    localStorage.removeItem('currentRoomId');
    vi.useFakeTimers({ now: 1_760_000_000_000 });
    // 클라이언트마다 모듈 그래프가 따로 뜨고, CosmeticsService 는 뜰 때 저장소를 읽는다.
    // → 띄우기 직전의 저장소 내용이 그 클라이언트의 꾸미기가 된다.
    localStorage.setItem(COSMETICS_STORAGE_KEY, JSON.stringify({
      version: 1, titles: ['champion'], frames: ['plain', 'gold'], title: 'champion', frame: 'gold',
    }));
    A = await spawnClient('cA', makeUser('u_alice', 1000), { latencyMs: 20 });
    localStorage.removeItem(COSMETICS_STORAGE_KEY);
    B = await spawnClient('cB', makeUser('u_bob', 1000), { latencyMs: 20 });
    A.multiplayerService.initForMultiplayer();
    B.multiplayerService.initForMultiplayer();
    await flush(50);
  });

  afterEach(() => {
    try { A?.multiplayerService.stopAutoCleanup(); } catch { /* ignore */ }
    try { B?.multiplayerService.stopAutoCleanup(); } catch { /* ignore */ }
    localStorage.removeItem(COSMETICS_STORAGE_KEY);
    vi.useRealTimers();
  });

  it('유저 대전: 방과 게임 상태에 실리고, 꾸미지 않은 사람은 키가 없다', async () => {
    const pCreate = A.multiplayerService.createRoom('easiest_straight', '직선');
    await flush(); const roomId = await pCreate;
    const unsubB = enterLobby(B);
    await flush();
    const pJoin = B.multiplayerService.joinRoom(roomId);
    await flush(); await pJoin;

    const room = readServer(`rooms/${roomId}`) as any;
    const by = (list: any[], id: string) => list.find(p => p.userId === id);
    expect(by(room.players, 'u_alice')).toMatchObject({ title: 'champion', frame: 'gold' });
    expect('title' in by(room.players, 'u_bob')).toBe(false);
    expect('frame' in by(room.players, 'u_bob')).toBe(false);

    const pReady = B.multiplayerService.toggleReady(roomId);
    await flush(); await pReady;
    const pStart = A.multiplayerService.startGame(roomId);
    await flush(4000); await pStart;

    const gs = readServer(`gameStates/${roomId}`) as any;
    expect(by(gs.players, 'u_alice')).toMatchObject({ title: 'champion', frame: 'gold' });
    expect('title' in by(gs.players, 'u_bob')).toBe(false);
    expect(sanitizeLook(by(gs.players, 'u_alice'))).toEqual({ title: 'champion', frame: 'gold' });
    expect(sanitizeLook(by(gs.players, 'u_bob'))).toEqual({ title: null, frame: DEFAULT_FRAME });
    unsubB();
  });

  it('AI 대전: 내 이름표는 실리고 AI 자리에는 없다', async () => {
    const ms = A.multiplayerService;
    const pStart = ms.startLocalMatch('easiest_straight', '직선', ['easy', 'hard']);
    await flush(4500);
    const roomId: string = await pStart;
    const room = readServer(`rooms/${roomId}`) as any;
    const gs = readServer(`gameStates/${roomId}`) as any;
    for (const list of [room.players, gs.players]) {
      const me = list.find((p: any) => p.userId === 'u_alice');
      expect(me).toMatchObject({ title: 'champion', frame: 'gold' });
      const ais = list.filter((p: any) => p.userId !== 'u_alice');
      expect(ais).toHaveLength(2);
      for (const ai of ais) {
        expect('title' in ai).toBe(false);
        expect('frame' in ai).toBe(false);
      }
    }
    const pLeave = ms.leaveRoom(roomId);
    await flush(); await pLeave;
  });

  it('방에 적힌 엉터리 꾸미기 값은 기본으로 떨어진다', () => {
    expect(sanitizeLook({ title: '<img src=x onerror=1>', frame: 'rainbow' })).toEqual({ title: null, frame: DEFAULT_FRAME });
    expect(sanitizeLook({ title: 42, frame: { a: 1 } })).toEqual({ title: null, frame: DEFAULT_FRAME });
    expect(sanitizeLook({ title: '__proto__', frame: 'constructor' })).toEqual({ title: null, frame: DEFAULT_FRAME });
    expect(sanitizeLook(null)).toEqual({ title: null, frame: DEFAULT_FRAME });
  });
});
