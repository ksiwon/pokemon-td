// sim/multi2/rules.sim.ts
// database.rules.json 을 **에뮬레이터 없이** 검사한다 — 규칙 평가기(sim/net/rulesEngine.ts)로.
// 실행: npx vitest run --config vitest.sim.config.ts sim/multi2/rules.sim.ts   (npm run sim:2p 에도 포함)
//
// 세 부분이다.
//   1. 평가기 자체: 캐스케이드·.validate·와일드카드·타입 오류를 작은 규칙으로 못 박는다.
//   2. 실제 규칙 × 고정 데이터: 감사가 지적한 공격 쓰기는 거절되고, MultiplayerService 가 하는 모양은 통과한다.
//   3. 실제 규칙 × 실 MultiplayerService: 인메모리 RTDB 에 규칙을 물린 채 방을 만들고 게임을 시작한 뒤,
//      비멤버·멤버가 남의 것을 고치려 하면 서버 값이 그대로인지 본다.
//
// ⚠ 여기서 통과했다는 것은 "이 평가기의 해석으로는"이다. Firebase 가 같은 식을 같게 평가하는지는
//   에뮬레이터로 확인한다(npm run rules:check — scripts/rulesCheck.mjs 에 같은 케이스가 있다).
//
// 규칙이 **막지 못하는 것**(서버가 없어서 — 테스트로도 '허용'임을 적어 둔다):
//   · 남의 wave·waveCompleted·battleRecord·placement 를 바꾸는 것(남의 웨이브를 끝난 것으로 적어 준비 시간마다 넘길 수 있다)
//   · 자기 자리의 lives·money·rating 조작, AI 자리 전부
//   · 배틀마다 한 번, 대진표에 있는 매치의 승자를 거짓으로 적는 것(라이프 최대 −9) · 대진표를 자기에게 유리하게 짜는 것
//   · 대기방에 들어온 뒤(멤버가 된 뒤) 명단을 고치는 것 — 비멤버 쓰기만 조였다

import { describe, it, expect, afterEach, vi } from 'vitest';
import {
  RulesEngine, toStorageForm, rulesDenials, clearRulesDenials, setRulesQuiet, rulesActive,
  type Json, type Denial,
} from '../net/rulesEngine';
import databaseRules from '../../database.rules.json';
import { resetWorld, readServer, simDisconnect } from '../net/rtdb';
import { spawnClient, makeUser, ClientModules } from '../net/clientKit';
import { calcBattleRewards } from '../../src/services/battleRewards';
import { FORFEIT_MS } from '../../src/utils/aiSeat';
import type { PlayerGameState } from '../../src/types/multiplayer';
import { buildLeaderboardWrite, MIN_CLEAR_TIME_MS } from '../../src/services/leaderboardEntry';
import * as fs from 'fs';
import { execFileSync } from 'child_process';
import * as path from 'path';

const NOW = 1_760_000_000_000;

// ─── 1. 평가기 ──────────────────────────────────────────────────────────────

describe('규칙 평가기 — 언어 의미', () => {
  const mini = new RulesEngine({
    rules: {
      open: {
        '.write': 'auth != null',
        '$k': { '.validate': 'newData.isNumber() && newData.val() < 10' },
        name: { '.validate': 'newData.isString() && newData.val().length <= 5' },
        deep: { '.write': 'false', leaf: { '.validate': "newData.val().matches(/^(ab|cd)[0-9]+$/)" } },
      },
      closed: {
        child: { '.write': "auth.uid === 'owner'" },
      },
      typed: {
        '.write': 'true',
        lt: { '.validate': 'data.val() < 5 || true' },
        guarded: { '.validate': '!data.isNumber() || data.val() < 5' },
        obj: { '.validate': 'newData.val() === data.val()' },
        pair: { '.validate': "newData.child('p').val() === newData.child('q').val()" },
        up: { '.validate': "newData.val() === newData.parent().child('guarded').val() + 1" },
        fresh: { '.validate': "newData.hasChildren(['at']) && newData.child('at').val() <= now" },
        who: { '$uid': { '.validate': "$uid === auth.uid && $uid.beginsWith('u_')" } },
      },
    },
  });
  const run = (uid: string | null, root: Json, writes: Array<[string, Json]>): Denial | null =>
    mini.checkWrite({ auth: uid === null ? null : { uid }, now: NOW, root: toStorageForm(root), writes: writes.map(([path, value]) => ({ path, value })) });

  it('.write 는 조상에서 내려오고, 자손의 .write 는 위쪽 쓰기를 열어 주지 않는다', () => {
    expect(run('u1', null, [['open/x', 1]])).toBeNull();
    expect(run(null, null, [['open/x', 1]])?.kind).toBe('.write');
    // 조상이 허용했으면 더 깊은 곳의 false 가 취소하지 못한다.
    expect(run('u1', null, [['open/deep/leaf', 'ab12']])).toBeNull();
    // closed 에는 .write 가 없다 — child 의 .write 가 true 여도 closed 통째 쓰기는 안 된다.
    expect(run('owner', null, [['closed/child', 1]])).toBeNull();
    expect(run('owner', null, [['closed', { child: 1 }]])?.kind).toBe('.write');
    // 규칙이 없는 경로
    expect(run('u1', null, [['nowhere/x', 1]])?.kind).toBe('.write');
  });

  it('.validate 는 쓰는 경로·조상·새 값의 모든 자손에서 평가되고, 삭제에는 평가되지 않는다', () => {
    expect(run('u1', null, [['open/x', 11]])?.kind).toBe('.validate');
    expect(run('u1', null, [['open', { a: 1, b: 50 }]])?.rulePath).toBe('open/b');
    expect(run('u1', { open: { x: 3 } }, [['open/x', null]])).toBeNull();
    // 빈 객체는 '없음'이다(가지치기) — 삭제와 같다.
    expect(run('u1', { open: { x: 3 } }, [['open/x', {}]])).toBeNull();
    // 조상의 .validate: fresh/at 만 지우면 fresh 의 hasChildren 이 깨진다.
    expect(run('u1', { typed: { fresh: { at: 1, z: 1 } } }, [['typed/fresh/at', null]])?.rulePath).toBe('typed/fresh');
    expect(run('u1', { typed: { fresh: { at: 1 } } }, [['typed/fresh/at', NOW + 1]])?.rulePath).toBe('typed/fresh');
  });

  it('리터럴 자식이 와일드카드보다 먼저다', () => {
    expect(run('u1', null, [['open/name', 'abc']])).toBeNull();
    expect(run('u1', null, [['open/name', 3]])?.rulePath).toBe('open/name');
    expect(run('u1', null, [['open/name', 'abcdef']])?.kind).toBe('.validate');
  });

  it('타입 오류는 그 규칙 전체를 false 로 만든다 — 뒤의 || true 도 구하지 못한다', () => {
    expect(run('u1', null, [['typed/lt', 1]])?.detail).toMatch(/타입 오류/);
    expect(run('u1', { typed: { lt: 3 } }, [['typed/lt', 1]])).toBeNull();
    // 먼저 타입을 가르면 오류가 나지 않는다(규칙을 이렇게 쓴다).
    expect(run('u1', null, [['typed/guarded', 1]])).toBeNull();
    expect(run('u1', { typed: { guarded: 9 } }, [['typed/guarded', 1]])?.kind).toBe('.validate');
    // auth 가 null 인데 auth.uid 를 읽으면 거절
    expect(run(null, null, [['closed/child', 1]])?.detail).toMatch(/타입 오류/);
  });

  it('자식이 있는 노드의 val() 은 어떤 값과도 같지 않다', () => {
    expect(run('u1', { typed: { obj: { a: 1 } } }, [['typed/obj', { a: 1 }]])?.kind).toBe('.validate');
    expect(run('u1', { typed: { obj: 7 } }, [['typed/obj', 7]])).toBeNull();
  });

  it('update() 다중 경로: 경로마다 검사하되 newData 는 전체 결과다', () => {
    expect(run('u1', null, [['typed/pair/p', 1], ['typed/pair/q', 1]])).toBeNull();
    expect(run('u1', { typed: { pair: { p: 2, q: 2 } } }, [['typed/pair/p', 1]])?.rulePath).toBe('typed/pair');
  });

  it('parent()·산술·정규식·$변수', () => {
    expect(run('u1', { typed: { guarded: 3 } }, [['typed/up', 4]])).toBeNull();
    expect(run('u1', { typed: { guarded: 3 } }, [['typed/up', 5]])?.kind).toBe('.validate');
    expect(run('u1', null, [['open/deep/leaf', 'cd7']])).toBeNull();
    expect(run('u1', null, [['open/deep/leaf', 'xy7']])?.kind).toBe('.validate');
    expect(run('u_me', null, [['typed/who/u_me', 1]])).toBeNull();
    expect(run('u_me', null, [['typed/who/u_you', 1]])?.kind).toBe('.validate');
  });

  it('모르는 문법은 조용히 넘기지 않고 던진다', () => {
    expect(() => new RulesEngine({ rules: { x: { '.write': 'auth =!= null' } } })).toThrow();
    expect(() => new RulesEngine({ rules: { x: { '.write': "'unterminated" } } })).toThrow();
    expect(() => new RulesEngine({ rules: { x: { '.frobnicate': 'true' } } })).toThrow();
  });
});

// ─── 2. 실제 규칙 × 고정 데이터 ─────────────────────────────────────────────

const H = 'u_host', P2 = 'u_p2', P3 = 'u_p3', X = 'u_mallory', SUB = 'ai_medium_sub_abc_1';
const R = 'roomA';

const rseat = (uid: string, extra: Record<string, Json> = {}) =>
  ({ userId: uid, userName: uid, isReady: true, isAI: false, rating: 1000, ...extra });
const mkRoom = (extra: Record<string, Json> = {}): Record<string, Json> => ({
  id: R, name: 'host의 방', mapId: 'easiest_straight', mapName: '직선', hostId: H, hostName: 'host',
  players: [rseat(H), rseat(P2, { isReady: false })], maxPlayers: 8, status: 'waiting', createdAt: NOW - 60_000,
  memberIds: { [H]: true, [P2]: true }, mode: 'pvp', ...extra,
});
const gseat = (uid: string, extra: Record<string, Json> = {}): Record<string, Json> => ({
  userId: uid, userName: uid, wave: 3, lives: 40, money: 300, towers: 2, isAlive: true, rating: 1000,
  waveCompleted: false, battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
});
const mkGs = (extra: Record<string, Json> = {}): Record<string, Json> => ({
  roomId: R, players: [gseat(H), gseat(P2), gseat(P3)], startTime: NOW - 300_000, currentRound: 3, currentPhase: 'battle',
  loadingReady: { [H]: true, [P2]: true, [P3]: true },
  battleStartTime: NOW - 40_000,
  roundMatchups: { roundNumber: 3, timestamp: NOW - 40_000, skipPlayerId: P3, matches: [{ player1Id: H, player2Id: P2 }] },
  ...extra,
});
const mkResult = (round: number, p1: string, p2: string, winner: string): Record<string, Json> => ({
  matchId: `r${round}_${p1}_${p2}`, roundNumber: round, player1Id: p1, player2Id: p2, winnerId: winner,
  player1RemainingPokemon: 4, player2RemainingPokemon: 0, lifeLost: 7, timestamp: NOW,
});
const playing = (): Record<string, Json> => mkRoom({
  status: 'playing', players: [rseat(H), rseat(P2), rseat(P3)], memberIds: { [H]: true, [P2]: true, [P3]: true },
});
const inGame = (gs: Record<string, Json> = mkGs(), extra: Record<string, Json> = {}): Json =>
  ({ rooms: { [R]: playing() }, gameStates: { [R]: gs }, ...extra });
/** 자리 하나만 바꾼 게임 상태. */
const withSeat = (gs: Record<string, Json>, i: number, patch: Record<string, Json>): Record<string, Json> => ({
  ...gs, players: (gs.players as Json[]).map((p, k) => (k === i ? { ...(p as object), ...patch } : p)),
});

describe('database.rules.json — 고정 데이터로 본 허용/거절', () => {
  const engine = new RulesEngine(databaseRules as { rules: Record<string, unknown> });
  const check = (uid: string | null, root: Json, writes: Array<[string, Json]>, now = NOW): Denial | null =>
    engine.checkWrite({ auth: uid === null ? null : { uid }, now, root: toStorageForm(root), writes: writes.map(([path, value]) => ({ path, value })) });
  const allow = (uid: string | null, root: Json, path: string, value: Json, now = NOW) => {
    const d = check(uid, root, [[path, value]], now);
    expect(d, d ? `거절됨: ${d.kind}@${d.rulePath} :: ${d.detail}` : '').toBeNull();
  };
  const deny = (uid: string | null, root: Json, path: string, value: Json, now = NOW) => {
    const d = check(uid, root, [[path, value]], now);
    expect(d, `통과하면 안 된다: ${path}`).not.toBeNull();
    // RULES_TRACE=1 이면 어느 규칙이 막았는지 찍는다(엉뚱한 이유로 막힌 것을 '차단됨'으로 세지 않으려고).
    if (process.env.RULES_TRACE && d) console.log(`  거절 uid=${uid} ${path} ← ${d.kind}@${d.rulePath}`);
  };

  // ── 대기방 ──
  describe('rooms — 비멤버는 "자기 한 명을 명단 끝에 붙이는 것"만', () => {
    const waiting = (): Json => ({ rooms: { [R]: mkRoom() } });
    const joined = (extra: Record<string, Json> = {}, seat: Record<string, Json> = rseat(X, { isReady: false })): Record<string, Json> => {
      const r = mkRoom();
      return { ...r, players: [...(r.players as Json[]), seat], memberIds: { ...(r.memberIds as object), [X]: true }, ...extra };
    };

    it('정상 흐름은 통과한다: 생성·입장·준비·나가기·시작·정리', () => {
      allow(H, null, `rooms/${R}`, mkRoom({ players: [rseat(H)], memberIds: { [H]: true } }));
      allow(X, waiting(), `rooms/${R}`, joined());
      // 꾸미기를 단 입장
      allow(X, waiting(), `rooms/${R}`, joined({}, rseat(X, { isReady: false, title: 'champion', frame: 'gold' })));
      // 멤버: 준비 토글, 자기 자리 제거(배열이 한 칸 줄어든다)
      allow(P2, waiting(), `rooms/${R}`, mkRoom({ players: [rseat(H), rseat(P2)] }));
      allow(P2, waiting(), `rooms/${R}`, mkRoom({ players: [rseat(H)] }));
      // 방장: 강퇴(명단·멤버십에서 빼고 강퇴 목록에 적는다), 시작
      allow(H, waiting(), `rooms/${R}`, mkRoom({ players: [rseat(H)], memberIds: { [H]: true }, kickedUserIds: [P2] }));
      allow(H, waiting(), `rooms/${R}/status`, 'starting');
      // 게임 중: 대체 AI 자리 추가 / 끊긴 사람 자리를 AI로 교체 / finished 표시
      const pl = inGame() as Record<string, Json>;
      allow(P2, pl, `rooms/${R}`, { ...playing(), players: [rseat(H), rseat(P3), rseat(SUB, { isAI: true, aiDifficulty: 'medium', subOf: P2 })] });
      allow(P2, { ...pl, presence: { [R]: { [H]: { online: false, lastSeen: NOW - 90_000 } } } }, `rooms/${R}`,
        { ...playing(), players: [rseat(SUB, { isAI: true, aiDifficulty: 'medium', subOf: H }), rseat(P2), rseat(P3)] });
      const over = inGame({ ...mkGs({ players: [gseat(H), gseat(P2, { isAlive: false }), gseat(P3, { isAlive: false })] }), rankings: [P2, P3] });
      expect(check(P3, over, [[`rooms/${R}/status`, 'finished'], [`rooms/${R}/finishedAt`, NOW]])).toBeNull();
      // 삭제: 대기방은 방장, 게임 중에는 마지막 사람, 비멤버는 3시간 지난 방만
      allow(H, waiting(), `rooms/${R}`, null);
      allow(H, over, `rooms/${R}`, null);
      allow(X, { rooms: { [R]: mkRoom({ createdAt: NOW - 4 * 3600_000 }) } }, `rooms/${R}`, null);
    });

    it('[감사 3] 비멤버가 memberIds 에 자기를 넣으면서 방을 통째로 덮어쓰는 것은 거절된다', () => {
      const w = waiting();
      // 명단을 자기 혼자로
      deny(X, w, `rooms/${R}`, mkRoom({ players: [rseat(X)], memberIds: { [H]: true, [P2]: true, [X]: true } }));
      // 자리는 붙였지만 다른 필드를 바꿈
      for (const extra of [{ name: '탈취' }, { hostName: 'mallory' }, { mapId: 'other' }, { mapName: 'x' }, { maxPlayers: 2 },
        { mode: 'pve' }, { status: 'playing' }, { finishedAt: NOW }, { hostId: X }, { createdAt: 1 }] as Array<Record<string, Json>>) {
        deny(X, w, `rooms/${R}`, joined(extra));
      }
      // 기존 자리를 건드림(준비 해제 · 레이팅 · 이름 · AI로 바꿈 · 필드 삭제)
      const r = mkRoom();
      const tamper = (seat0: Json) => ({ ...joined(), players: [seat0, (r.players as Json[])[1], rseat(X, { isReady: false })] });
      deny(X, w, `rooms/${R}`, tamper(rseat(H, { isReady: false })));
      deny(X, w, `rooms/${R}`, tamper(rseat(H, { rating: 1 })));
      deny(X, w, `rooms/${R}`, tamper(rseat(H, { userName: 'pwned' })));
      deny(X, w, `rooms/${R}`, tamper(rseat(H, { isAI: true })));
      deny(X, w, `rooms/${R}`, tamper({ userId: H, userName: H, isReady: true, isAI: false }));
      // 기존 자리를 밀어내고 그 자리에 앉음 / 한 칸 건너뛰어 앉음 / 두 자리
      deny(X, w, `rooms/${R}`, { ...joined(), players: [rseat(H), rseat(X)] });
      deny(X, w, `rooms/${R}`, { ...joined(), players: { 0: rseat(H), 1: rseat(P2), 3: rseat(X) } });
      deny(X, w, `rooms/${R}`, { ...joined(), players: [rseat(H), rseat(P2), rseat(X), rseat(X)] });
      // 남의 이름으로 / AI 자리로 앉음
      deny(X, w, `rooms/${R}`, { ...joined(), players: [rseat(H), rseat(P2), rseat('u_victim')] });
      deny(X, w, `rooms/${R}`, { ...joined(), players: [rseat(H), rseat(P2), rseat(X, { isAI: true })] });
      // 멤버십만 얻고 자리는 없음 / 남의 멤버십을 지움 / 남을 멤버로 끼움
      deny(X, w, `rooms/${R}`, mkRoom({ memberIds: { [H]: true, [P2]: true, [X]: true } }));
      deny(X, w, `rooms/${R}/memberIds/${X}`, true);
      deny(X, w, `rooms/${R}`, joined({ memberIds: { [P2]: true, [X]: true } }));
      deny(X, w, `rooms/${R}`, joined({ memberIds: { [H]: true, [P2]: true, [X]: true, u_friend: true } }));
      // 가입 없이 필드만
      deny(X, w, `rooms/${R}/name`, 'x');
      deny(X, w, `rooms/${R}/players/0/isReady`, false);
      deny(X, w, `rooms/${R}`, null);
      deny(null, w, `rooms/${R}`, joined());
    });

    it('[감사 12-25 B01] 살아 있는 사람이 남은 방은 누구도 지우지 못하고, 끝난 판인 척 꾸미지도 못한다', () => {
      const pl = inGame();
      for (const uid of [H, P2]) deny(uid, pl, `rooms/${R}`, null);
      deny(P2, waiting(), `rooms/${R}`, null);
      deny(P2, pl, `rooms/${R}/status`, 'finished');
      deny(P2, pl, `rooms/${R}/status`, null);
      deny(P2, pl, `rooms/${R}/players/0`, null);
      deny(P2, pl, `rooms/${R}/players/0/isAI`, true);
      deny(P2, pl, `rooms/${R}/memberIds/${H}`, null);
      deny(P2, pl, `rooms/${R}/memberIds`, null);
      deny(P2, pl, `rooms/${R}`, { ...playing(), players: [rseat(P2)] });
      // 탈락한 사람은 남은 판을 지우지 못한다 — 남은 사람이 AI와만 겨루고 있어도.
      const vsAi = inGame(mkGs({ players: [gseat(H), gseat(P2, { isAlive: false }), gseat(P3, { isAlive: false }), gseat(SUB, { subOf: P3 })] }));
      deny(P2, vsAi, `rooms/${R}`, null);
      deny(P2, vsAi, `rooms/${R}/status`, 'finished');
      allow(H, vsAi, `rooms/${R}`, null);
      // 한 명 이하 세기: 자리 여덟 중 어느 둘이 살아 있어도 '끝'이 아니다.
      const uids = ['u_0', 'u_1', 'u_2', 'u_3', 'u_4', 'u_5', 'u_6', 'u_7'];
      const full = (alive: number[]): Json => ({
        rooms: { [R]: mkRoom({ status: 'playing', hostId: 'u_0', players: uids.map(u => rseat(u)), memberIds: Object.fromEntries(uids.map(u => [u, true])) }) },
        gameStates: { [R]: mkGs({ players: uids.map((u, i) => gseat(u, { isAlive: alive.includes(i) })) }) },
      });
      for (let a = 0; a < 8; a++) {
        allow('u_3', full([a]), `rooms/${R}/status`, 'finished');
        for (let b = a + 1; b < 8; b++) deny('u_3', full([a, b]), `rooms/${R}/status`, 'finished');
      }
      allow('u_3', full([]), `rooms/${R}/status`, 'finished');
    });

    it('강퇴된 사람은 다시 못 들어오고, 강퇴 목록을 지우면서 들어오는 것도 안 된다', () => {
      const w = { rooms: { [R]: mkRoom({ kickedUserIds: ['u_old', X] }) } };
      const base = mkRoom({ kickedUserIds: ['u_old', X] });
      const j = (extra: Record<string, Json>) => ({
        ...base, players: [...(base.players as Json[]), rseat(X, { isReady: false })],
        memberIds: { ...(base.memberIds as object), [X]: true }, ...extra,
      });
      deny(X, w, `rooms/${R}`, j({}));
      deny(X, w, `rooms/${R}`, j({ kickedUserIds: ['u_old'] }));
      deny(X, w, `rooms/${R}`, j({ kickedUserIds: null }));
      // 강퇴되지 않은 사람은 같은 방에 들어온다 — 단 목록은 그대로 둬야 한다.
      const y = 'u_newcomer';
      const jy = (extra: Record<string, Json>) => ({
        ...base, players: [...(base.players as Json[]), rseat(y, { isReady: false })],
        memberIds: { ...(base.memberIds as object), [y]: true }, ...extra,
      });
      allow(y, w, `rooms/${R}`, jy({}));
      deny(y, w, `rooms/${R}`, jy({ kickedUserIds: ['u_old'] }));
      deny(y, w, `rooms/${R}`, jy({ kickedUserIds: ['u_old', X, H] }));
    });

    it('이미 시작한 방에는 비멤버가 쓸 수 없다', () => {
      const pl = { rooms: { [R]: playing() } };
      const r = playing();
      deny(X, pl, `rooms/${R}`, { ...r, players: [...(r.players as Json[]), rseat(X)], memberIds: { ...(r.memberIds as object), [X]: true } });
    });

    it('화이트리스트·길이·자리 수: 멤버라도 모르는 필드·긴 문자열·9번째 자리는 못 쓴다', () => {
      const w = { rooms: { [R]: mkRoom() } };
      deny(H, w, `rooms/${R}/junk`, 'x'.repeat(10));
      deny(H, w, `rooms/${R}/name`, 'x'.repeat(101));
      deny(H, w, `rooms/${R}/mapName`, 'x'.repeat(101));
      deny(H, w, `rooms/${R}/players/0/blob`, 'x');
      deny(H, w, `rooms/${R}/players/0/userName`, 'x'.repeat(201));
      deny(H, w, `rooms/${R}/players/0/title`, '<img src=x>');
      deny(H, w, `rooms/${R}/players/8`, rseat('u_ninth'));
      deny(H, w, `rooms/${R}/maxPlayers`, 99);
      deny(H, w, `rooms/${R}/status`, 'hacked');
      deny(H, w, `rooms/${R}/hostId`, P2);
    });

    it('방장만 대기방을 출발시키고, 강퇴 목록은 방장만 적으며, 멤버십은 본인 것만 새로 넣는다', () => {
      const w = { rooms: { [R]: mkRoom() } };
      deny(P2, w, `rooms/${R}/status`, 'playing');
      allow(H, w, `rooms/${R}/status`, 'starting');
      deny(P2, w, `rooms/${R}/kickedUserIds`, [H]);
      deny(P2, w, `rooms/${R}/memberIds/u_friend`, true);
      // 끝난 방을 대기방으로 되돌리지 못한다
      deny(P2, { rooms: { [R]: mkRoom({ status: 'finished' }) } }, `rooms/${R}/status`, 'waiting');
    });
  });

  // ── 게임 상태 ──
  describe('gameStates — 자리별 권한', () => {
    it('정상 흐름은 통과한다(MultiplayerService 의 통째 트랜잭션 모양 그대로)', () => {
      const gs = mkGs();
      const root = inGame(gs);
      // 생성: 방장
      allow(H, { rooms: { [R]: playing() } }, `gameStates/${R}`, mkGs({ currentRound: 0, currentPhase: 'loading', roundMatchups: null, battleStartTime: null }));
      // 내 상태 업로드(flushPlayerState)
      allow(P2, root, `gameStates/${R}`, withSeat(gs, 1, { money: 120, lives: 33, towers: 4, wave: 4, appliedReward: { gold: 40, lives: 0 } }));
      // 웨이브 시작(startSynchronizedWave): 모든 자리의 wave·waveCompleted 를 한 사람이 쓴다
      const waitingWave = mkGs({ currentPhase: 'waiting_wave', phaseEndTime: NOW - 100 });
      allow(P3, inGame(waitingWave), `gameStates/${R}`, {
        ...waitingWave, currentRound: 4, currentPhase: 'wave', phaseEndTime: null,
        players: (waitingWave.players as Json[]).map(p => ({ ...(p as object), wave: 4, waveCompleted: false })),
      });
      // 배틀 결과(submitBattleResult): 제출자가 **상대 자리**의 원장·전적을 쓴다
      const afterBattle = {
        ...withSeat(withSeat(gs, 0, {
          rewardLedger: { gold: 60, lives: 0, round: 3 },
          battleRecord: { wins: 1, losses: 0, currentWinStreak: 1, currentLoseStreak: 0 },
        }), 1, {
          rewardLedger: { gold: 0, lives: -7, round: 3 },
          battleRecord: { wins: 0, losses: 1, currentWinStreak: 0, currentLoseStreak: 1 },
        }),
        encounterRecord: { [H]: { [P2]: 1 }, [P2]: { [H]: 1 } },
        battleResults: [{
          matchId: `r3_${H}_${P2}`, roundNumber: 3, player1Id: H, player2Id: P2, winnerId: H,
          player1RemainingPokemon: 4, player2RemainingPokemon: 0, lifeLost: 7, timestamp: NOW,
          rewardP1: { gold: 60, lives: 0 }, rewardP2: { gold: 0, lives: -7 },
          battleLog: [{ turn: 1, attackerId: 'a', targetId: 'b', action: 'attack', damage: 12, isCrit: false, isMiss: false, isFainted: false, moveName: 'Attack', timestamp: 1 }],
        }],
      };
      allow(H, root, `gameStates/${R}`, afterBattle);
      // 배틀 종료(startWaitingWavePhase): 오래된 battleResults 를 잘라낸다(배열이 줄어든다)
      allow(P3, inGame(afterBattle as Record<string, Json>), `gameStates/${R}`,
        { ...afterBattle, battleResults: null, currentPhase: 'waiting_wave', phaseEndTime: NOW + 10_000 });
      // 탈락(playerDefeated): 본인
      allow(P2, root, `gameStates/${R}`, { ...withSeat(gs, 1, { isAlive: false, placement: 3 }), rankings: [P2] });
      // 나가기(handOverToAI): 본인 자리를 닫고 대체 AI 자리를 붙인다
      allow(P2, root, `gameStates/${R}`, {
        ...withSeat(gs, 1, { isAlive: false, placement: 3, leftGame: true }),
        players: [...(withSeat(gs, 1, { isAlive: false, placement: 3, leftGame: true }).players as Json[]), gseat(SUB, { subOf: P2 })],
        rankings: [P2], loadingReady: { ...(gs.loadingReady as object), [SUB]: true },
      });
      // 결과 정리: 우승자 placement, 모두의 ratingChange 를 한 사람이 적는다
      allow(P2, root, `gameStates/${R}`, withSeat(withSeat(gs, 0, { placement: 1, ratingChange: 16 }), 1, { ratingChange: -16 }));
      // 배틀 종료의 update() 모양
      expect(check(P2, root, [[`gameStates/${R}/currentPhase`, 'waiting_wave'], [`gameStates/${R}/phaseEndTime`, NOW + 10_000]])).toBeNull();
      // AI 자리는 멤버 누구나(담당이 돌린다)
      const withAi = mkGs({ players: [gseat(H), gseat(P2), gseat(SUB, { subOf: P3 })] });
      allow(P2, inGame(withAi), `gameStates/${R}`, {
        ...withSeat(withAi, 2, { money: 999, lives: 0, isAlive: false, placement: 3 }), rankings: [SUB],
      });
    });

    it('[감사 3] 멤버가 남의 라이프·돈·타워·반영 마커를 고치는 것은 거절된다', () => {
      const gs = withSeat(mkGs(), 0, { appliedReward: { gold: 40, lives: 0 } });
      const root = inGame(gs);
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 0, { lives: 1 }));
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 0, { money: 0 }));
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 0, { towers: 0 }));
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 0, { appliedReward: { gold: 9999, lives: 0 } }));
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 0, { appliedReward: null }));
      // 자식 경로로 직접 찔러도 같다
      deny(P2, root, `gameStates/${R}/players/0/lives`, 1);
      deny(P2, root, `gameStates/${R}/players/0/money`, 99999);
      deny(P2, root, `gameStates/${R}/players/0`, gseat(H, { lives: 1 }));
      // 정체성 필드는 본인도 못 바꾼다
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 1, { rating: 3000 }));
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 1, { userId: 'u_other' }));
      deny(P2, root, `gameStates/${R}`, withSeat(gs, 0, { userName: 'loser' }));
      // 게임 상태 통째 삭제·자리 삭제
      deny(P2, root, `gameStates/${R}`, null);
      deny(P2, root, `gameStates/${R}`, { ...gs, players: [gseat(H, { appliedReward: { gold: 40, lives: 0 } }), gseat(P2)] });
      deny(P2, root, `gameStates/${R}/players/2`, null);
      deny(P2, root, `gameStates/${R}/players`, null);
      // 비멤버·비로그인
      deny(X, root, `gameStates/${R}`, withSeat(gs, 0, { waveCompleted: true }));
      deny(null, root, `gameStates/${R}/currentPhase`, 'wave');
    });

    it('남을 탈락시키는 것은 그 사람이 60초 넘게 끊겨 있을 때만(몰수), 부활은 누구도 못 한다', () => {
      const gs = mkGs();
      const killed = { ...withSeat(gs, 0, { isAlive: false, placement: 3, leftGame: true }), rankings: [H] };
      const pres = (v: Json) => ({ presence: { [R]: { [H]: v } } });
      deny(P2, inGame(gs), `gameStates/${R}`, killed);                                                   // presence 없음
      deny(P2, inGame(gs, pres({ online: true, joinedAt: NOW - 500_000 })), `gameStates/${R}`, killed); // 접속 중
      deny(P2, inGame(gs, pres({ online: false, lastSeen: NOW - 30_000 })), `gameStates/${R}`, killed); // 30초
      allow(P2, inGame(gs, pres({ online: false, lastSeen: NOW - 61_000 })), `gameStates/${R}`, killed);
      // 몰수 조건이 맞아도 그 사람의 돈·라이프까지 바꾸지는 못한다
      deny(P2, inGame(gs, pres({ online: false, lastSeen: NOW - 61_000 })), `gameStates/${R}`,
        { ...withSeat(gs, 0, { isAlive: false, placement: 3, leftGame: true, money: 0 }), rankings: [H] });
      // leftGame 만 찍는 것도 같은 조건
      deny(P2, inGame(gs), `gameStates/${R}`, withSeat(gs, 0, { leftGame: true }));
      // 부활: 죽은 자기 자리 · 죽은 AI 자리
      const dead = { ...withSeat(gs, 1, { isAlive: false, placement: 3 }), rankings: [P2] };
      deny(P2, inGame(dead), `gameStates/${R}`, withSeat(dead, 1, { isAlive: true }));
      deny(P2, inGame(dead), `gameStates/${R}/players/1/isAlive`, true);
      // 클라이언트의 유예(FORFEIT_MS)는 규칙의 60초보다 넉넉히 길어야 한다 — 짧아지면 정상 몰수가 거절된다.
      expect(FORFEIT_MS).toBeGreaterThanOrEqual(60_000 + 20_000);
    });

    it('순위(rankings)는 추가만 — 살아 있는 사람을 탈락 순서에 끼워 넣을 수 없다', () => {
      const gs = { ...withSeat(mkGs(), 2, { isAlive: false, placement: 3 }), rankings: [P3] };
      const root = inGame(gs);
      deny(P2, root, `gameStates/${R}`, { ...gs, rankings: [P3, H] });          // H 는 살아 있다
      deny(P2, root, `gameStates/${R}/rankings/1`, H);
      deny(P2, root, `gameStates/${R}`, { ...gs, rankings: [H] });              // 이미 적힌 칸 바꾸기
      deny(P2, root, `gameStates/${R}`, { ...gs, rankings: null });             // 지우기
      deny(P2, root, `gameStates/${R}/rankings/0`, null);
      deny(P2, root, `gameStates/${R}`, { ...gs, rankings: [P3, 'u_ghost'] });  // 자리에 없는 id
      // 자기 탈락과 함께 자기를 적는 것은 된다
      allow(P2, root, `gameStates/${R}`, { ...withSeat(gs, 1, { isAlive: false, placement: 2 }), rankings: [P3, P2] });
    });

    it('보상 원장: 배틀 중에, 대진표에 있는 매치의 결과와 함께, 한 배틀에 한 번', () => {
      const gs = mkGs();
      const root = inGame(gs);
      const led = (v: Json, results: Json = [mkResult(3, H, P2, P2)], base = gs) => ({ ...withSeat(base, 0, { rewardLedger: v }), battleResults: results });
      allow(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 3 }));
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 3 }, null));                        // 결과 없음
      deny(P2, root, `gameStates/${R}/players/0/rewardLedger`, { gold: 0, lives: -9, round: 3 });
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 3 }, [mkResult(3, H, P2, H)]));     // 이긴 사람을 깎음
      deny(P2, root, `gameStates/${R}`, led({ gold: 60, lives: 0, round: 3 }));                              // 진 사람에게 이긴 몫
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 3 }, [mkResult(3, H, P3, P3)]));    // 대진표에 없는 매치
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 3 }, [mkResult(0, H, P2, P2)]));    // 다른 라운드
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -10, round: 3 }));       // 범위 밖
      deny(P2, root, `gameStates/${R}`, led({ gold: 99_999, lives: -9, round: 3 }));
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: 5, round: 3 }));         // 라이프를 올림
      deny(P2, root, `gameStates/${R}`, led({ gold: -100, lives: -9, round: 3 }));     // 골드를 깎음
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 4 }));        // 아직 오지 않은 라운드
      deny(P2, root, `gameStates/${R}`, led({ gold: 0, lives: -9, round: 0 }));
      // 배틀이 아닌 때
      const wave = mkGs({ currentPhase: 'wave' });
      deny(P2, inGame(wave), `gameStates/${R}`, led({ gold: 0, lives: -9, round: 3 }, [mkResult(3, H, P2, P2)], wave));
      // 같은 배틀에 두 번
      const once = led({ gold: 0, lives: -9, round: 3 });
      deny(P2, inGame(once), `gameStates/${R}`, withSeat(once, 0, { rewardLedger: { gold: 0, lives: -18, round: 3 } }));
      deny(P2, inGame(once), `gameStates/${R}/players/0/rewardLedger/lives`, -18);
      deny(P2, inGame(once), `gameStates/${R}/battleResults/0/winnerId`, H);           // 적힌 승자 뒤집기
      // 다음 배틀 라운드에는 다시 한 번
      const later = { ...once, currentRound: 6, roundMatchups: { roundNumber: 6, timestamp: NOW, matches: [{ player1Id: H, player2Id: P2 }] } };
      const both = [mkResult(3, H, P2, P2), mkResult(6, H, P2, H)];
      allow(P2, inGame(later), `gameStates/${R}`, led({ gold: 60, lives: -9, round: 6 }, both, later));
      deny(P2, inGame(later), `gameStates/${R}`, led({ gold: 60, lives: -9, round: 2 }, both, later)); // 라운드 역행
      // 적힌 원장을 지우는 것(지우고 0에서 다시 적기)도 안 된다
      const once6 = led({ gold: 60, lives: -9, round: 6 }, both, later);
      deny(P2, inGame(once6), `gameStates/${R}`, { ...once6, players: (once6.players as Json[]).map((p, k) => (k === 0 ? gseat(H) : p)) });
      deny(P2, inGame(once6), `gameStates/${R}/players/0/rewardLedger`, null);
    });

    it('[감사 12-25 B02] 라운드는 준비 시간이 끝난 뒤 웨이브를 시작할 때만 오른다', () => {
      const wave = mkGs({ currentPhase: 'wave' });
      for (const ph of ['wave', 'battle', 'waiting_battle', 'loading']) deny(P2, inGame(mkGs({ currentPhase: ph })), `gameStates/${R}/currentRound`, 4);
      const step = (gs: Record<string, Json>, patch: Record<string, Json>) => check(P2, inGame(gs), Object.entries(patch).map(([k, v]) => [`gameStates/${R}/${k}`, v] as [string, Json]));
      const ready = (t: number) => mkGs({ currentPhase: 'waiting_wave', phaseEndTime: t });
      expect(step(ready(NOW), { currentRound: 4, currentPhase: 'wave', phaseEndTime: null })).toBeNull();
      expect(step(ready(NOW + 5000), { currentRound: 4, currentPhase: 'wave', phaseEndTime: null })).not.toBeNull();
      expect(step(ready(NOW), { currentPhase: 'wave', phaseEndTime: null })).not.toBeNull();
      expect(step(ready(NOW + 5000), { phaseEndTime: 1 })).not.toBeNull();
      expect(step(ready(NOW + 5000), { phaseEndTime: null })).not.toBeNull();
      // 웨이브는 살아 있는 전원이 끝내야 넘어간다
      expect(step(wave, { currentPhase: 'waiting_battle', phaseEndTime: NOW + 10_000 })).not.toBeNull();
      const done = mkGs({ currentPhase: 'wave', players: [gseat(H, { waveCompleted: true }), gseat(P2), gseat(P3, { isAlive: false })] });
      expect(step(done, { 'players/1/waveCompleted': true, currentPhase: 'waiting_battle', phaseEndTime: NOW + 10_000 })).toBeNull();
      expect(step(done, { 'players/1/waveCompleted': true, currentPhase: 'waiting_wave', phaseEndTime: NOW + 10_000 })).not.toBeNull(); // 3라운드는 배틀
      expect(step(done, { 'players/1/waveCompleted': true, currentPhase: 'waiting_battle', phaseEndTime: NOW })).not.toBeNull();
      expect(step(done, { 'players/1/waveCompleted': true, currentPhase: 'waiting_battle', phaseEndTime: NOW + 60_000 })).not.toBeNull();
    });

    it('battleRewards 의 최댓값이 규칙의 원장 범위(골드 0~500, 라이프 −9~0) 안이다', () => {
      // 이 테스트가 깨지면 보상 공식을 올린 것이다 — database.rules.json 의 rewardLedger 범위도 같이 올려야
      // 실서버에서 배틀 결과 제출이 permission_denied 로 막히지 않는다.
      let maxGold = 0, minLives = 0;
      for (let streak = 0; streak <= 12; streak++) for (let rem = 0; rem <= 6; rem++) for (const lives of [1, 10, 20, 50]) {
        const p = { lives, battleRecord: { wins: 0, losses: 0, currentWinStreak: streak, currentLoseStreak: streak } } as PlayerGameState;
        for (const win of [true, false]) {
          const r = calcBattleRewards(p, win, rem, rem);
          expect(r.goldDelta).toBeGreaterThanOrEqual(0);
          expect(r.livesDelta).toBeLessThanOrEqual(0);
          maxGold = Math.max(maxGold, r.goldDelta); minLives = Math.min(minLives, r.livesDelta);
        }
      }
      expect(maxGold).toBeLessThanOrEqual(500);
      expect(minLives).toBeGreaterThanOrEqual(-9);
      const src = JSON.stringify(databaseRules);
      expect(src).toContain('<= 500');
      expect(src).toContain('>= -9');
    });

    it('생성은 방장만, 새 자리는 대체 AI만, 모르는 필드·건너뛴 라운드·바뀐 변화량은 거절', () => {
      const gs = mkGs();
      const root = inGame(gs);
      deny(P2, { rooms: { [R]: playing() } }, `gameStates/${R}`, mkGs({ currentRound: 0, currentPhase: 'loading' }));
      deny(X, { rooms: { [R]: playing() } }, `gameStates/${R}`, mkGs());
      deny(P2, root, `gameStates/${R}`, { ...gs, players: [...(gs.players as Json[]), gseat('u_sock')] });      // 사람 자리 추가
      deny(P2, root, `gameStates/${R}`, { ...gs, players: [...(gs.players as Json[]), gseat('ai_fake_1')] });   // subOf 없는 AI
      deny(P2, root, `gameStates/${R}/players/30`, gseat(SUB, { subOf: P2 }));                                   // 자리 번호 상한
      deny(P2, root, `gameStates/${R}/junk`, { a: 1 });
      deny(P2, root, `gameStates/${R}/players/1/blob`, 'x'.repeat(1000));
      deny(P2, root, `gameStates/${R}/currentRound`, 99);
      deny(P2, root, `gameStates/${R}/currentRound`, 2);
      deny(P2, root, `gameStates/${R}/currentPhase`, 'hacked');
      deny(P2, root, `gameStates/${R}/roomId`, 'other');
      const rated = withSeat(gs, 0, { ratingChange: 16 });
      deny(P2, inGame(rated), `gameStates/${R}`, withSeat(rated, 0, { ratingChange: -999 }));
    });

    it('막지 못하는 것 — 서버가 없어서 남는 한계(바뀌면 이 테스트가 알린다)', () => {
      const gs = mkGs();
      const root = inGame(gs);
      // 배틀을 결과 없이 끝내기 / 대진표에 있는 매치의 승자를 자기로 적기(한 배틀에 한 번, 최대 −9)
      expect(check(P2, root, [[`gameStates/${R}/currentPhase`, 'waiting_wave'], [`gameStates/${R}/phaseEndTime`, NOW + 10_000]])).toBeNull();
      allow(P2, root, `gameStates/${R}`, { ...withSeat(gs, 0, { rewardLedger: { gold: 0, lives: -9, round: 3 } }), battleResults: [mkResult(3, H, P2, P2)] });
      allow(P2, root, `gameStates/${R}`, withSeat(gs, 0, { waveCompleted: true }));                    // 남의 웨이브 완료 표시
      allow(P2, root, `gameStates/${R}`, withSeat(gs, 1, { lives: 50, money: 999_999 }));              // 자기 값
      allow(P2, root, `gameStates/${R}`, withSeat(gs, 0, { battleRecord: { wins: 0, losses: 9, currentWinStreak: 0, currentLoseStreak: 9 } }));
    });
  });

  describe('그 밖의 경로', () => {
    it('towerDetails·presence 는 본인·AI 자리만, 최상위 battleResults 는 방이 사라진 뒤 삭제만', () => {
      const root = inGame();
      allow(P2, root, `towerDetails/${R}/${P2}`, { towers: [{ pokemonId: 1 }], updatedAt: NOW });
      allow(P2, root, `towerDetails/${R}/${SUB}`, { towers: [{ pokemonId: 1 }], updatedAt: NOW });
      deny(P2, root, `towerDetails/${R}/${H}`, { towers: [], updatedAt: NOW });
      deny(P2, root, `presence/${R}/${H}`, { online: false, lastSeen: 0 });   // 남을 '끊긴 사람'으로 만들 수 없다
      allow(P2, root, `presence/${R}/${P2}`, { online: true, joinedAt: NOW });
      deny(P2, root, `battleResults/${R}`, { anything: 1 });
      deny(P2, root, `battleResults/${R}`, null);
      allow(P2, { gameStates: { [R]: mkGs() } }, `battleResults/${R}`, null);
      allow(X, { gameStates: { [R]: mkGs() } }, `gameStates/${R}`, null);     // 방이 없어진 뒤의 정리
      deny(P2, root, 'somewhere/else', 1);
    });
  });

  it('긴 식은 생성기(scripts/genDbRules.mjs)가 만든 그대로이고, 준비 시간 상수가 클라이언트와 맞는다', () => {
    execFileSync(process.execPath, [path.resolve(__dirname, '../../scripts/genDbRules.mjs'), '--check']);
    const gen = fs.readFileSync(path.resolve(__dirname, '../../scripts/genDbRules.mjs'), 'utf8');
    const ms = fs.readFileSync(path.resolve(__dirname, '../../src/services/MultiplayerService.ts'), 'utf8');
    const num = (src: string, name: string) => Number(new RegExp(`const ${name} = (\\d+);`).exec(src)?.[1]);
    const wait = num(ms, 'PHASE_COUNTDOWN_SECONDS') * 1000, prep = num(ms, 'FIRST_WAVE_PREP_SECONDS') * 1000;
    expect(wait).toBeGreaterThanOrEqual(num(gen, 'WAIT_MIN_MS') + 3000);
    expect(wait).toBeLessThanOrEqual(num(gen, 'WAIT_MAX_MS') - 5000);
    expect(prep).toBeLessThanOrEqual(num(gen, 'PREP_MAX_MS') - 5000);
    expect(num(ms, 'BATTLE_WAVE_INTERVAL')).toBe(3);
  });

  it('규칙 파일의 꼴: 삼항 없음, 자리 열거가 번호 상한과 맞는다', () => {
    const src = JSON.stringify(databaseRules);
    // 평가기와 Firebase 가 같은 문법으로 읽도록 식은 && || ! 와 비교만 쓴다.
    expect(src).not.toMatch(/ \? /);
    const rules = (databaseRules as any).rules;
    const roomWrite: string = rules.rooms.$roomId['.write'];
    for (let i = 0; i < 8; i++) expect(roomWrite).toContain(`players/${i}/userId`);
    for (let k = 0; k < 16; k++) expect(roomWrite).toContain(`'kickedUserIds/${k}'`);
    expect(rules.rooms.$roomId.players.$i['.validate']).toContain('/^[0-7]$/');
    const gsValidate: string = rules.gameStates.$roomId['.validate'];
    const rank: string = rules.gameStates.$roomId.rankings.$k['.validate'];
    for (let i = 0; i < 24; i++) {
      expect(gsValidate).toContain(`'players/${i}'`);
      expect(gsValidate).toContain(`'rankings/${i}'`);
      expect(rank).toContain(`players/${i}/isAlive`);
    }
    expect(rules.gameStates.$roomId.players.$i['.validate']).toContain('/^([0-9]|1[0-9]|2[0-3])$/');
  });
});

// ─── 2-b. firestore.rules — 평가기가 없다. 숫자가 어긋나지 않는지만 묶어 둔다 ──────────
// Firestore 규칙은 오프라인으로 평가할 수 없다(이 저장소에 그런 도구가 없다). 아래는 규칙을 '검증'하는 것이
// 아니라, 규칙의 leaderboards 조건을 손으로 옮긴 술어에 buildLeaderboardWrite 의 출력을 대 보는 것이다.
// 규칙 파일의 숫자를 바꾸면서 클라이언트 상수를 안 바꾸는(또는 그 반대) 실수를 잡는 용도.
describe('firestore.rules ↔ 리더보드 쓰기(손으로 옮긴 술어)', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');
  /** firestore.rules 의 match /leaderboards 의 create·update 조건을 그대로 옮긴 것(uid·문서 id 조건 포함). */
  const leaderboardRule = (uid: string, docId: string, d: Record<string, unknown>): boolean =>
    d.userId === uid && docId.startsWith(`${uid}_`)
    && (!('highestWave' in d) || (typeof d.highestWave === 'number' && d.highestWave >= 0 && d.highestWave <= 100))
    && (!('rating' in d) || (typeof d.rating === 'number' && d.rating >= 0 && d.rating <= 5000))
    && (!('clearTime' in d) || (typeof d.clearTime === 'number' && d.clearTime >= 180000))
    && (!('userName' in d) || (typeof d.userName === 'string' && d.userName.length <= 100))
    && (!('mapId' in d) || (typeof d.mapId === 'string' && d.mapId.length <= 64));

  it('규칙의 하한과 클라이언트 상수가 같은 숫자다', () => {
    expect(MIN_CLEAR_TIME_MS).toBe(180000);
    expect(rulesText).toContain('request.resource.data.clearTime >= 180000');
    expect(rulesText).toContain('d.clearTime >= 180000');
  });

  it('buildLeaderboardWrite 가 내보내는 문서는 전부 그 조건을 만족한다 — 무효한 저장값을 걷어내는 쓰기 포함', () => {
    const uid = 'u1', mapId = 'easiest_straight', docId = `${uid}_${mapId}`;
    const input = (clearTime: number | undefined, highestWave: number) =>
      ({ userId: uid, userName: '플레이어', mapId, clearTime, highestWave, rating: 1016, now: NOW });
    const base = { userId: uid, userName: '옛이름', mapId, highestWave: 30, timestamp: 1, rating: 1000 };
    const existings: Array<Record<string, unknown> | null> = [
      null, base, { ...base, clearTime: 900_000 },
      { ...base, clearTime: 0 }, { ...base, clearTime: null }, { ...base, clearTime: 1000 }, { ...base, clearTime: 'x' },
    ];
    let written = 0;
    for (const ex of existings) for (const ct of [undefined, 0, 1000, NaN, 179_999, 180_000, 600_000, 1_800_000]) for (const w of [1, 30, 50]) {
      const out = buildLeaderboardWrite(ex, input(ct, w));
      if (out === null) continue;
      written++;
      expect(Object.values(out).includes(undefined)).toBe(false);
      expect(leaderboardRule(uid, docId, out), JSON.stringify({ ex, ct, w, out })).toBe(true);
    }
    expect(written).toBeGreaterThan(50);
    // 저장돼 있던 clearTime 0 은 웨이브가 그대로여도 한 번 걷어낸다 — 그 쓰기에는 clearTime 필드가 없다.
    const cleanup = buildLeaderboardWrite({ ...base, clearTime: 0 }, input(undefined, 30))!;
    expect(cleanup).not.toBeNull();
    expect('clearTime' in cleanup).toBe(false);
    expect(leaderboardRule(uid, docId, cleanup)).toBe(true);
    // 반대로, 규칙이 막아야 하는 것
    expect(leaderboardRule(uid, docId, { ...base, clearTime: 0 })).toBe(false);
    expect(leaderboardRule(uid, docId, { ...base, clearTime: 179_999 })).toBe(false);
    expect(leaderboardRule(uid, `other_${mapId}`, base)).toBe(false);
  });
});

// ─── 3. 실제 규칙 × 실 MultiplayerService ───────────────────────────────────

describe.skipIf(process.env.SIM_RULES === 'off')('규칙을 물린 인메모리 RTDB — 실 MultiplayerService 로', () => {
  const flush = (ms = 500) => vi.advanceTimersByTimeAsync(ms);
  const settled = (p: Promise<unknown>): Promise<string> => p.then(() => 'ok', e => String((e as Error)?.message ?? e));
  /** 그 클라이언트의 SDK 로 직접 쓴다(수정된 클라이언트가 하는 일). */
  const raw = (c: ClientModules) => {
    const db = c.net.getDatabase();
    return {
      set: (path: string, v: unknown) => c.net.set(c.net.ref(db, path), v),
      txn: (path: string, fn: (cur: any) => any) => c.net.runTransaction(c.net.ref(db, path), fn),
      remove: (path: string) => c.net.remove(c.net.ref(db, path)),
    };
  };

  afterEach(() => { setRulesQuiet(false); vi.useRealTimers(); });

  it('대기방 탈취·남의 상태 조작은 서버에 닿지 않고, 정상 흐름은 거절 없이 지나간다', async () => {
    resetWorld();
    localStorage.removeItem('currentRoomId');
    vi.useFakeTimers({ now: NOW });
    const A = await spawnClient('cA', makeUser('u_alice', 1000), { latencyMs: 20 });
    const B = await spawnClient('cB', makeUser('u_bob', 1000), { latencyMs: 20 });
    const M = await spawnClient('cM', makeUser('u_mallory', 1000), { latencyMs: 20 });
    expect(rulesActive()).toBe(true);
    clearRulesDenials();
    for (const c of [A, B, M]) c.multiplayerService.initForMultiplayer();
    await flush(50);

    let p: Promise<any> = A.multiplayerService.createRoom('easiest_straight', '직선');
    await flush(); const roomId: string = await p;
    const before = JSON.stringify(readServer(`rooms/${roomId}`));

    // ── 비멤버(M)의 대기방 통째 덮어쓰기 — 감사 3번의 그 쓰기 ──
    setRulesQuiet(true);
    let r = settled(raw(M).txn(`rooms/${roomId}`, (room: any) => room && ({
      ...room, name: 'mallory의 방', hostName: 'mallory',
      players: [{ userId: 'u_mallory', userName: 'mallory', isReady: true, isAI: false, rating: 9999 }],
      memberIds: { u_mallory: true },
    })));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    r = settled(raw(M).set(`rooms/${roomId}/memberIds/u_mallory`, true));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    r = settled(raw(M).remove(`rooms/${roomId}`));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    expect(JSON.stringify(readServer(`rooms/${roomId}`))).toBe(before);
    expect(rulesDenials()).toHaveLength(3);
    setRulesQuiet(false);
    clearRulesDenials();

    // ── 정상: B 입장(실 joinRoom) → 준비 → 시작 → 둘 다 로딩 완료 ──
    const unsubB = B.multiplayerService.onRoomsUpdate(() => {});
    await flush();
    p = B.multiplayerService.joinRoom(roomId); await flush(); await p;
    p = B.multiplayerService.toggleReady(roomId); await flush(); await p;
    p = A.multiplayerService.startGame(roomId); await flush(4000); await p;
    p = A.multiplayerService.markPlayerLoaded(roomId, 'u_alice'); await flush(); await p;
    p = B.multiplayerService.markPlayerLoaded(roomId, 'u_bob'); await flush(); await p;
    p = B.multiplayerService.updatePlayerState(roomId, 'u_bob', { money: 450, towers: 1 }); await flush(); await p;
    // 위 B 의 markPlayerLoaded 는 **찬 캐시**에서 나간 트랜잭션이다(B 는 게임 상태를 구독한 적이 없다):
    // 첫 시도는 null 을 보고 null 을 돌려주지만 값 대조에서 걸러져 규칙까지 가지 않고, 서버 값으로 다시 돈
    // 시도가 통과했다. 아래는 바뀌는 것이 없는 되쓰기(이미 waiting_wave) — 이것도 거절되면 안 된다.
    p = B.multiplayerService.forceStartFromLoading(roomId); await flush(); await p;
    const gs0 = readServer(`gameStates/${roomId}`) as any;
    expect(gs0.currentPhase).toBe('waiting_wave');
    expect(gs0.players.find((x: any) => x.userId === 'u_bob').money).toBe(450);
    expect(rulesDenials(), JSON.stringify(rulesDenials())).toHaveLength(0);

    // ── 멤버(B)가 남(A)의 상태를 고치려 한다 ──
    setRulesQuiet(true);
    const aBefore = JSON.stringify(gs0.players.find((x: any) => x.userId === 'u_alice'));
    // (1) SDK 로 직접
    r = settled(raw(B).txn(`gameStates/${roomId}`, (gs: any) => gs && ({
      ...gs, players: gs.players.map((x: any) => (x.userId === 'u_alice' ? { ...x, lives: 1, money: 0 } : x)),
    })));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    // (2) 실 서비스 메서드에 남의 uid 를 넣어서
    r = settled(B.multiplayerService.updatePlayerState(roomId, 'u_alice', { lives: 1, money: 0 }));
    await flush(4000); expect(await r).toMatch(/PERMISSION_DENIED/);
    // (3) 살아 있고 접속해 있는 A 를 탈락 순서에 적기 / 탈락시키기
    r = settled(raw(B).set(`gameStates/${roomId}/rankings`, ['u_alice']));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    r = settled(B.multiplayerService.forfeitToAI(roomId, 'u_alice'));
    await flush(1000); expect(await r).toMatch(/PERMISSION_DENIED/);
    // (4) 게임 상태 삭제 · 남의 보드 · 남의 presence
    r = settled(raw(B).remove(`gameStates/${roomId}`));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    r = settled(raw(B).set(`towerDetails/${roomId}/u_alice`, { towers: [], updatedAt: 1 }));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    r = settled(raw(B).set(`presence/${roomId}/u_alice`, { online: false, lastSeen: 0 }));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);
    // (5) 비멤버 M 은 게임 상태에 아무것도 못 쓴다
    r = settled(raw(M).set(`gameStates/${roomId}/currentPhase`, 'wave'));
    await flush(); expect(await r).toMatch(/PERMISSION_DENIED/);

    const gs1 = readServer(`gameStates/${roomId}`) as any;
    expect(JSON.stringify(gs1.players.find((x: any) => x.userId === 'u_alice'))).toBe(aBefore);
    expect(gs1.rankings).toBeUndefined();
    expect(gs1.players.every((x: any) => x.isAlive)).toBe(true);
    expect(rulesDenials()).toHaveLength(8);

    // ── 몰수: A 가 끊기면 — 60초 전에는 거절, 지난 뒤에는 실 forfeitToAI 가 통과한다 ──
    // (인메모리 RTDB 는 lastSeen 을 '끊긴 시각'이 아니라 onDisconnect 를 건 시각으로 채운다. 그래서 여기서는
    //  방을 만든 지 60초가 되기 전/후로 가른다. 끊긴 시각 기준의 판정은 위 고정 데이터 테스트가 본다.)
    clearRulesDenials();
    simDisconnect('cA');
    await flush(100);
    expect((readServer(`presence/${roomId}/u_alice`) as any).online).toBe(false);
    r = settled(B.multiplayerService.forfeitToAI(roomId, 'u_alice'));
    await flush(1000); expect(await r).toMatch(/PERMISSION_DENIED/);
    expect((readServer(`gameStates/${roomId}`) as any).players.find((x: any) => x.userId === 'u_alice').isAlive).toBe(true);
    setRulesQuiet(false);
    clearRulesDenials();

    await flush(61_000);
    r = settled(B.multiplayerService.forfeitToAI(roomId, 'u_alice'));
    await flush(1000); expect(await r).toBe('ok');
    const gs2 = readServer(`gameStates/${roomId}`) as any;
    const a2 = gs2.players.find((x: any) => x.userId === 'u_alice');
    expect(a2.isAlive).toBe(false);
    expect(a2.leftGame).toBe(true);
    expect(gs2.rankings).toEqual(['u_alice']);
    expect(gs2.players.some((x: any) => x.subOf === 'u_alice' && x.isAlive)).toBe(true);
    expect(rulesDenials(), JSON.stringify(rulesDenials())).toHaveLength(0);

    unsubB();
    for (const c of [A, B, M]) c.multiplayerService.stopAutoCleanup();
  }, 120_000);
});
