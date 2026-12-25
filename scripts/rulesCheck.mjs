// RTDB 보안 규칙 행위 테스트 — 에뮬레이터에 실제로 붙어서 MultiplayerService가 하는 쓰기를
// 그대로 재현한다. "규칙이 로드된다"가 아니라 "게임 흐름이 규칙을 통과한다"를 확인한다.
// (예전엔 퀴즈 속도전 방 케이스가 대부분이었다 — 퀴즈가 Pokuiz로 이사하며 함께 빠졌다.)
import { initializeApp } from 'firebase/app';
import {
  getDatabase, connectDatabaseEmulator, ref, set, update, remove, get, onValue, runTransaction,
} from 'firebase/database';

const EMU_HOST = '127.0.0.1';
// 포트는 firebase.json 의 emulators.database.port 와 같아야 한다(9900).
// 예전 값 9166 은 Windows 의 예약 포트 범위에 들어가는 PC가 있어 에뮬레이터가 뜨지 못했다.
const EMU_PORT = Number(process.env.RULES_DB_PORT || 9900);
// ⚠️ databaseURL은 **운영 형식**이어야 한다. 여기에 에뮬레이터 주소(http://127.0.0.1:port)를
//    바로 넣으면 SDK가 "이미 에뮬레이터"로 보고 connectDatabaseEmulator의 mockUserToken을
//    무시한 채 **인증 없이** 붙는다. RTDB 에뮬레이터는 토큰 없는 연결을 관리자로 취급하므로
//    규칙이 통째로 우회되고, 모든 "차단되어야 함" 케이스가 조용히 통과한다.
const DB_URL = 'https://demo-rulecheck-default-rtdb.firebaseio.com';

const mkDb = (name, uid) => {
  const app = initializeApp({ projectId: 'demo-rulecheck', databaseURL: DB_URL }, name);
  const db = getDatabase(app);
  connectDatabaseEmulator(db, EMU_HOST, EMU_PORT, { mockUserToken: { sub: uid, user_id: uid } });
  return db;
};

const HOST = 'uid_host', P2 = 'uid_p2', P3 = 'uid_p3', MAL = 'uid_mallory';
const hostDb = mkDb('host', HOST);
const p2Db = mkDb('p2', P2);
const p3Db = mkDb('p3', P3);
const malDb = mkDb('mallory', MAL);   // 방에 속하지 않은 로그인 유저
// 토큰 없는 연결 = 에뮬레이터의 관리자. 규칙을 타지 않는다 — **상황을 심는 데만** 쓴다(시험하는 쓰기에는 쓰지 않는다).
const adminDb = (() => {
  const db = getDatabase(initializeApp({ projectId: 'demo-rulecheck', databaseURL: DB_URL }, 'admin'));
  connectDatabaseEmulator(db, EMU_HOST, EMU_PORT, { mockUserToken: 'owner' });
  return db;
})();

let pass = 0, fail = 0;
const results = [];
// '차단'은 **규칙이 거절했을 때만** 통과로 센다. 다른 이유의 실패(오타·커밋 안 된 트랜잭션)를
// "막혔다"로 세면, 규칙이 뚫려 있어도 초록불이 켜진다.
const isDenied = (e) => /permission.denied/i.test(String(e?.message || e)) || /permission.denied/i.test(String(e?.code || ''));
async function expect(label, shouldAllow, fn) {
  let ok, err = '';
  try { await fn(); ok = shouldAllow; if (!shouldAllow) err = '허용되면 안 되는데 통과함'; }
  catch (e) {
    ok = !shouldAllow && isDenied(e);
    err = ok ? '' : `${shouldAllow ? '' : '규칙이 아닌 다른 이유로 실패 — '}${String(e.message || e).slice(0, 120)}`;
  }
  if (ok) { pass++; results.push(`  PASS  ${shouldAllow ? '허용' : '차단'}  ${label}`); }
  else { fail++; results.push(`  FAIL  ${shouldAllow ? '허용되어야' : '차단되어야'}  ${label}  ← ${err}`); }
}
/** 트랜잭션이 실제로 커밋됐는가까지 본다(중단된 트랜잭션은 '허용'이 아니다). */
const committed = async (dbRef, fn) => {
  const res = await runTransaction(dbRef, fn);
  if (!res.committed) throw new Error('트랜잭션이 커밋되지 않음');
};
/** 읽고 → 고쳐서 → 통째로 쓴다. 통째 트랜잭션과 같은 쓰기 모양이고, 거절 사유가 흐려지지 않는다. */
const overwrite = async (db, path, fn) => {
  const cur = (await get(ref(db, path))).val();
  await set(ref(db, path), fn(cur));
};

// ── 자기검증: 규칙이 정말 켜져 있는지 먼저 확인한다 ──────────────────────────
// 이게 없으면 "관리자로 붙어서 전부 통과" 상태를 "전부 안전"으로 오독한다(실제로 한 번 겪음).
try {
  await set(ref(hostDb, 'definitelyNotARule/x'), 1);
  console.error('\n[치명] 규칙이 적용되지 않은 채 붙었다 — 이 실행 결과는 믿을 수 없다.');
  process.exit(2);
} catch { console.log('사전 확인: 규칙 적용됨(정의되지 않은 경로 쓰기 차단)'); }

// ── TD 방 입장: 트랜잭션이 '구독한 적 없는 경로'에서 서버 값을 보는가 ──────────
// 회귀 방지. runTransaction은 콜백을 **로컬 캐시 값으로 먼저** 부르는데, 로비가 방을
// 구독하지 않게 된 뒤로 그 값이 늘 null이었다. joinRoom은 null에서 중단(return undefined)
// 하므로 서버에 물어보지도 못한 채 "Room not found"로 끝났다 — 두 번째 사람이 어떤 방에도
// 못 들어가는 상태로 배포됐다. 구독+get 선행이 빠지면 이 케이스가 즉시 깨진다.
console.log('\n─── TD 방 입장 트랜잭션 ───');
{
  const TR = 'roomTx';
  const tdRoom = {
    id: TR, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host',
    players: [{ userId: HOST, userName: 'Host', isReady: true, isAI: false, rating: 1000 }],
    maxPlayers: 8, status: 'waiting', createdAt: Date.now(), memberIds: { [HOST]: true },
  };
  await set(ref(hostDb, `rooms/${TR}`), tdRoom);

  const roomRef = ref(p2Db, `rooms/${TR}`);
  const stopSync = onValue(roomRef, () => {});
  let sawServerValue = false;
  try {
    await get(roomRef);
    await runTransaction(roomRef, r => {
      if (!r) return;                       // 캐시가 비어 있으면 여기서 끝난다(회귀)
      sawServerValue = true;
      return {
        ...r,
        players: [...r.players, { userId: P2, userName: 'P2', isReady: false, isAI: false, rating: 1000 }],
        memberIds: { ...(r.memberIds ?? {}), [P2]: true },
      };
    });
  } finally { stopSync(); }

  const players = (await get(ref(hostDb, `rooms/${TR}/players`))).val() ?? [];
  await expect('입장 트랜잭션이 서버 값을 본다(로컬 캐시 null로 중단되지 않음)', true,
    async () => { if (!sawServerValue) throw new Error('콜백이 null만 받고 중단됨'); });
  await expect('입장 후 인원이 2명', true,
    async () => { if (players.length !== 2) throw new Error(`인원 ${players.length}`); });
  await remove(ref(hostDb, `rooms/${TR}`)).catch(() => {});
}

// ── 유저 대전: 게임 중 이탈 → AI 인계 ────────────────────────────────────────
// MultiplayerService.leaveRoom 이 게임 중에 하는 쓰기를 순서대로 재현한다.
// 시뮬(sim:handover)은 인메모리 RTDB 위에서 돌아 **규칙을 검사하지 않는다** — 인계가 실서버에서도
// 통하는지는 여기서만 확인된다. 핵심은 "나간 사람이 방에서 빠진 뒤에도(memberIds 는 남는다)
// 대체 AI(`ai_` 접두)의 자리와 보드를 쓸 수 있는가"와 "방장이 나갈 때도 같은 흐름이 통과하는가".
//
// 방장 쪽이 이 테스트가 생긴 이유다: rooms 의 .validate 는 방이 생긴 뒤 hostId 를 바꾸지 못하게 한다.
// 예전 leaveRoom 은 방장이 나갈 때 hostId 를 다음 사람에게 넘겼고, 그 쓰기는 여기서 permission_denied 였다
// (= 실서버에서 방장은 나가지지 않았다). 지금은 게임 중엔 hostId 를 두고, 대기방이면 방을 닫는다.
console.log('\n─── 유저 대전: 게임 중 이탈 → AI 인계 ───');
{
  const R = 'roomHandover';
  const P = (uid, name) => ({ userId: uid, userName: name, isReady: true, isAI: false, rating: 1000 });
  const G = (uid, name) => ({ userId: uid, userName: name, wave: 2, lives: 40, money: 300, towers: 2, isAlive: true, rating: 1000 });
  await set(ref(hostDb, `rooms/${R}`), {
    id: R, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: [P(HOST, 'Host'), P(P2, 'P2')], maxPlayers: 8, status: 'waiting', createdAt: Date.now(),
    memberIds: { [HOST]: true },
  });
  // 입장(대기방 가입 규칙) → 시작
  await runTransaction(ref(p2Db, `rooms/${R}`), r => r && ({ ...r, memberIds: { ...r.memberIds, [P2]: true } }));
  await set(ref(hostDb, `rooms/${R}/status`), 'playing');
  await set(ref(hostDb, `gameStates/${R}`), {
    roomId: R, currentPhase: 'wave', currentRound: 2, players: [G(HOST, 'Host'), G(P2, 'P2')],
    loadingReady: { [HOST]: true, [P2]: true },
  });
  await set(ref(p2Db, `towerDetails/${R}/${P2}`), { towers: [{ id: 't1', pokemonId: 1 }], updatedAt: 1 });
  await set(ref(hostDb, `towerDetails/${R}/${HOST}`), { towers: [{ id: 't2', pokemonId: 4 }], updatedAt: 1 });

  // 1) 게스트(P2)가 나간다
  const SUB1 = 'ai_medium_sub_p2';
  await expect('게스트 이탈: rooms 에서 자기 자리 제거(memberIds 는 유지)', true, () =>
    committed(ref(p2Db, `rooms/${R}`), r => r && ({ ...r, players: r.players.filter(p => p.userId !== P2) })));
  await expect('게스트 이탈: 대체 AI 보드 복사 (towerDetails/{room}/ai_*)', true, () =>
    set(ref(p2Db, `towerDetails/${R}/${SUB1}`), { towers: [{ id: 't1', pokemonId: 1 }], updatedAt: 2 }));
  await expect('게스트 이탈: gameStates 인계 트랜잭션(나는 탈락 처리 + 대체 AI 추가)', true, () =>
    committed(ref(p2Db, `gameStates/${R}`), s => s && ({
      ...s,
      players: [...s.players.map(p => (p.userId === P2 ? { ...p, isAlive: false, placement: 2, leftGame: true } : p)),
        { ...G(SUB1, 'P2'), subOf: P2 }],
      rankings: [...(s.rankings ?? []), P2],
      loadingReady: { ...s.loadingReady, [SUB1]: true },
    })));
  await expect('게스트 이탈: rooms 에 대체 AI 자리 추가', true, () =>
    committed(ref(p2Db, `rooms/${R}`), r => r && ({
      ...r, players: [...r.players, { userId: SUB1, userName: 'P2', isReady: true, isAI: true, rating: 1000, subOf: P2 }],
    })));
  await expect('게스트 이탈: 내 ratingChange 기록', true, () =>
    committed(ref(p2Db, `gameStates/${R}`), s => s && ({
      ...s, players: s.players.map(p => (p.userId === P2 ? { ...p, ratingChange: -16 } : p)),
    })));
  await expect('나간 사람이 남(방장)의 보드를 덮어쓰는 것은 차단', false, () =>
    set(ref(p2Db, `towerDetails/${R}/${HOST}`), { towers: [], updatedAt: 3 }));

  // 2) 남은 사람(방장)이 대체 AI를 돌린다 — AI 보드·상태 쓰기
  await expect('남은 사람이 대체 AI 보드를 갱신', true, () =>
    set(ref(hostDb, `towerDetails/${R}/${SUB1}`), { towers: [{ id: 't1', pokemonId: 2 }], updatedAt: 4 }));

  // 3) 방장(HOST)이 나간다 — 방에 사람이 남아 있어야 하므로 P3 가 있는 방을 따로 만든다
  const R2 = 'roomHostLeaves';
  await set(ref(hostDb, `rooms/${R2}`), {
    id: R2, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: [P(HOST, 'Host'), P(P2, 'P2')], maxPlayers: 8, status: 'waiting', createdAt: Date.now(),
    memberIds: { [HOST]: true },
  });
  await runTransaction(ref(p2Db, `rooms/${R2}`), r => r && ({ ...r, memberIds: { ...r.memberIds, [P2]: true } }));
  await set(ref(hostDb, `rooms/${R2}/status`), 'playing');
  await set(ref(hostDb, `gameStates/${R2}`), {
    roomId: R2, currentPhase: 'wave', currentRound: 2, players: [G(HOST, 'Host'), G(P2, 'P2')],
    loadingReady: { [HOST]: true, [P2]: true },
  });
  const SUB2 = 'ai_medium_sub_host';
  await expect('hostId 를 바꾸는 쓰기는 차단(대기방 탈취 방지 — 방장 본인이어도)', false, () =>
    committed(ref(hostDb, `rooms/${R2}`), r => r && ({
      ...r, players: r.players.filter(p => p.userId !== HOST), hostId: P2, hostName: 'P2',
    })));
  await expect('방장 이탈(게임 중): rooms 에서 자기 자리 제거 — hostId 는 그대로', true, () =>
    committed(ref(hostDb, `rooms/${R2}`), r => r && ({
      ...r, players: r.players.filter(p => p.userId !== HOST),
    })));
  await expect('방장 이탈: gameStates 인계 트랜잭션', true, () =>
    committed(ref(hostDb, `gameStates/${R2}`), s => s && ({
      ...s,
      players: [...s.players.map(p => (p.userId === HOST ? { ...p, isAlive: false, placement: 2, leftGame: true } : p)),
        { ...G(SUB2, 'Host'), subOf: HOST }],
      rankings: [HOST],
    })));
  await expect('방장 이탈: rooms 에 대체 AI 자리 추가', true, () =>
    committed(ref(hostDb, `rooms/${R2}`), r => r && ({
      ...r, players: [...r.players, { userId: SUB2, userName: 'Host', isReady: true, isAI: true, rating: 1000, subOf: HOST }],
    })));

  // 3-b) 방장이 '끊긴' 경우 — 남은 사람(심판)이 그 자리를 AI로 바꾼다(forfeitToAI). hostId 는 그대로.
  const R2b = 'roomHostDropped';
  await set(ref(hostDb, `rooms/${R2b}`), {
    id: R2b, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: [P(HOST, 'Host'), P(P2, 'P2')], maxPlayers: 8, status: 'waiting', createdAt: Date.now(),
    memberIds: { [HOST]: true },
  });
  await runTransaction(ref(p2Db, `rooms/${R2b}`), r => r && ({ ...r, memberIds: { ...r.memberIds, [P2]: true } }));
  await set(ref(hostDb, `rooms/${R2b}/status`), 'playing');
  await set(ref(hostDb, `gameStates/${R2b}`), {
    roomId: R2b, currentPhase: 'wave', currentRound: 2, players: [G(HOST, 'Host'), G(P2, 'P2')],
    loadingReady: { [HOST]: true, [P2]: true },
  });
  const SUB3 = 'ai_medium_sub_dropped';
  // 남의 자리를 넘기려면 그 사람의 presence 가 60초 넘게 오프라인이어야 한다(규칙). 클라이언트는 90초를 기다린다.
  const forfeitHost = s => s && ({
    ...s,
    players: [...s.players.map(p => (p.userId === HOST ? { ...p, isAlive: false, placement: 2, leftGame: true } : p)),
      { ...G(SUB3, 'Host'), subOf: HOST }],
    rankings: [HOST],
  });
  await set(ref(hostDb, `presence/${R2b}/${HOST}`), { online: true, joinedAt: Date.now() });
  await expect('접속해 있는 방장의 자리를 손님이 넘기는 것은 차단', false, () => overwrite(p2Db, `gameStates/${R2b}`, forfeitHost));
  await set(ref(hostDb, `presence/${R2b}/${HOST}`), { online: false, lastSeen: Date.now() - 30_000 });
  await expect('끊긴 지 30초인 방장의 자리를 넘기는 것은 차단(유예 60초)', false, () => overwrite(p2Db, `gameStates/${R2b}`, forfeitHost));
  await expect('남의 presence 를 "끊김"으로 적는 것은 차단', false, () =>
    set(ref(p2Db, `presence/${R2b}/${HOST}`), { online: false, lastSeen: 0 }));
  await set(ref(hostDb, `presence/${R2b}/${HOST}`), { online: false, lastSeen: Date.now() - 120_000 });
  await expect('심판(손님)이 끊긴 방장의 gameStates 를 인계 처리', true, () =>
    committed(ref(p2Db, `gameStates/${R2b}`), forfeitHost));
  await expect('심판(손님)이 방 명단의 방장 자리를 AI로 바꾼다 — hostId 는 그대로', true, () =>
    committed(ref(p2Db, `rooms/${R2b}`), r => r && ({
      ...r, players: r.players.map(p => (p.userId === HOST
        ? { userId: SUB3, userName: 'Host', isReady: true, isAI: true, rating: 1000, subOf: HOST } : p)),
    })));
  await expect('심판이 방장 자리를 바꾸면서 hostId 까지 가져가는 것은 차단', false, () =>
    committed(ref(p2Db, `rooms/${R2b}`), r => r && ({ ...r, hostId: P2, hostName: 'P2' })));
  // 끊겼던 방장이 나중에 돌아와 자기 레이팅 변화를 적는다(settleAbandonedMatch) — 명단에는 없지만 memberIds 는 남아 있다.
  await expect('돌아온 사람이 자기 ratingChange 를 기록', true, () =>
    committed(ref(hostDb, `gameStates/${R2b}`), s => s && ({
      ...s, players: s.players.map(p => (p.userId === HOST ? { ...p, ratingChange: -16 } : p)),
    })));
  await remove(ref(p2Db, `rooms/${R2b}`)).catch(() => {});
  await remove(ref(p2Db, `gameStates/${R2b}`)).catch(() => {});

  const r2 = (await get(ref(p2Db, `rooms/${R2}`))).val();
  console.log(`  (참고) 방장 이탈 뒤 rooms/${R2}: hostId=${r2?.hostId}, players=${(r2?.players ?? []).map(p => p.userId).join(',')}`);

  // 4) 마지막 사람이 나가며 방을 지운다(방장이 먼저 나간 방) — 방 → 하위 경로 순서
  await expect('마지막 사람(손님)이 방을 삭제', true, () => remove(ref(p2Db, `rooms/${R2}`)));
  await expect('방이 사라진 뒤 gameStates 정리', true, () => remove(ref(p2Db, `gameStates/${R2}`)));

  // 5) 대기방에서 방장이 나간다 → 방을 닫는다(손님이 있어도)
  const R3 = 'roomHostCloses';
  await set(ref(hostDb, `rooms/${R3}`), {
    id: R3, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: [P(HOST, 'Host'), P(P2, 'P2')], maxPlayers: 8, status: 'waiting', createdAt: Date.now(),
    memberIds: { [HOST]: true },
  });
  await runTransaction(ref(p2Db, `rooms/${R3}`), r => r && ({ ...r, memberIds: { ...r.memberIds, [P2]: true } }));
  await set(ref(p2Db, `presence/${R3}/${P2}`), { online: true });
  await expect('대기방 방장 이탈: 방 삭제', true, () => remove(ref(hostDb, `rooms/${R3}`)));
  await expect('대기방 방장 이탈: 남은 presence 정리', true, () => remove(ref(hostDb, `presence/${R3}`)));

  await remove(ref(hostDb, `rooms/${R}`)).catch(() => {});
}

// ── [F4] 대기방: 비멤버가 할 수 있는 쓰기는 "자기 한 명을 명단 끝에 붙이기"뿐 ─────────────
// 감사 3번: 예전 규칙은 "결과 데이터의 memberIds 에 내가 있으면" 대기방 쓰기를 통째로 허용했다 —
// 비멤버가 자기 uid 를 끼워 넣으면서 방 전체(명단·방 이름·남의 준비 상태)를 덮어쓸 수 있었다.
// 같은 케이스가 sim/multi2/rules.sim.ts 에 있다(에뮬레이터 없이 규칙 평가기로 도는 판).
console.log('\n─── [F4] 대기방 — 비멤버 쓰기 ───');
{
  const R = 'roomLobby';
  const seat = (uid, extra = {}) => ({ userId: uid, userName: uid, isReady: false, isAI: false, rating: 1000, ...extra });
  const fresh = () => set(ref(hostDb, `rooms/${R}`), {
    id: R, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: [seat(HOST, { isReady: true })], maxPlayers: 8, status: 'waiting', createdAt: Date.now(),
    memberIds: { [HOST]: true },
  });
  const join = (uid, extra = () => ({})) => r => ({
    ...r, players: [...r.players, seat(uid)], memberIds: { ...r.memberIds, [uid]: true }, ...extra(r),
  });
  await remove(ref(hostDb, `rooms/${R}`)).catch(() => {});
  await fresh();

  await expect('비멤버: 방을 통째로 덮어쓰기(명단을 자기 혼자로)', false, () =>
    overwrite(malDb, `rooms/${R}`, r => ({ ...r, name: 'mallory의 방', players: [seat(MAL)], memberIds: { [MAL]: true } })));
  await expect('비멤버: 입장하면서 방 이름을 바꿈', false, () => overwrite(malDb, `rooms/${R}`, join(MAL, () => ({ name: '탈취' }))));
  await expect('비멤버: 입장하면서 방장 자리의 준비 상태를 바꿈', false, () =>
    overwrite(malDb, `rooms/${R}`, r => ({ ...join(MAL)(r), players: [{ ...r.players[0], isReady: false }, seat(MAL)] })));
  await expect('비멤버: 입장하면서 방장을 멤버십에서 지움', false, () =>
    overwrite(malDb, `rooms/${R}`, join(MAL, () => ({ memberIds: { [MAL]: true } }))));
  await expect('비멤버: 입장하면서 다른 사람까지 멤버로 끼움', false, () =>
    overwrite(malDb, `rooms/${R}`, join(MAL, r => ({ memberIds: { ...r.memberIds, [MAL]: true, uid_friend: true } }))));
  await expect('비멤버: 자리 없이 멤버십만 얻음', false, () => set(ref(malDb, `rooms/${R}/memberIds/${MAL}`), true));
  await expect('비멤버: 남의 이름으로 자리를 만듦', false, () =>
    overwrite(malDb, `rooms/${R}`, r => ({ ...r, players: [...r.players, seat('uid_victim')], memberIds: { ...r.memberIds, [MAL]: true } })));
  await expect('비멤버: 입장하면서 상태를 playing 으로', false, () => overwrite(malDb, `rooms/${R}`, join(MAL, () => ({ status: 'playing' }))));
  await expect('비멤버: 만료되지 않은 방 삭제', false, () => remove(ref(malDb, `rooms/${R}`)));
  await expect('비멤버: 가입 없이 필드만 직접 씀', false, () => set(ref(malDb, `rooms/${R}/name`), 'x'));

  await expect('정상 입장(P2): 자기 자리 + 멤버십', true, () => overwrite(p2Db, `rooms/${R}`, join(P2)));
  await expect('멤버(P2): 준비 토글', true, () =>
    committed(ref(p2Db, `rooms/${R}`), r => r && ({ ...r, players: r.players.map(p => (p.userId === P2 ? { ...p, isReady: true } : p)) })));
  await expect('멤버(P2)가 대기방을 출발시키는 것은 차단(방장만)', false, () => set(ref(p2Db, `rooms/${R}/status`), 'playing'));
  await expect('멤버(P2)가 강퇴 목록을 적는 것은 차단(방장만)', false, () => set(ref(p2Db, `rooms/${R}/kickedUserIds`), [HOST]));
  await expect('방장이 다른 사람을 멤버로 적어 주는 것은 차단(멤버십은 본인만 새로 넣는다)', false, () =>
    set(ref(hostDb, `rooms/${R}/memberIds/uid_friend`), true));
  await expect('멤버라도 모르는 필드는 못 쓴다', false, () => set(ref(hostDb, `rooms/${R}/junk`), 'x'));
  await expect('멤버라도 9번째 자리는 못 만든다', false, () => set(ref(hostDb, `rooms/${R}/players/8`), seat('uid_ninth')));
  await expect('긴 방 이름(101자) 차단', false, () => set(ref(hostDb, `rooms/${R}/name`), 'x'.repeat(101)));

  // 강퇴 → 재입장 차단
  await expect('정상 입장(MAL)', true, () => overwrite(malDb, `rooms/${R}`, join(MAL)));
  await expect('방장: 강퇴(명단·멤버십에서 빼고 강퇴 목록에 적는다)', true, () =>
    committed(ref(hostDb, `rooms/${R}`), r => {
      if (!r) return r;
      const memberIds = { ...r.memberIds }; delete memberIds[MAL];
      return { ...r, players: r.players.filter(p => p.userId !== MAL), kickedUserIds: [...(r.kickedUserIds ?? []), MAL], memberIds };
    }));
  await expect('강퇴된 사람의 재입장 차단', false, () => overwrite(malDb, `rooms/${R}`, join(MAL)));
  await expect('강퇴 목록을 지우면서 재입장하는 것도 차단', false, () =>
    overwrite(malDb, `rooms/${R}`, r => { const n = join(MAL)(r); delete n.kickedUserIds; return n; }));
  await expect('강퇴되지 않은 사람(P3)은 들어온다', true, () => overwrite(p3Db, `rooms/${R}`, join(P3)));
  await expect('방장: 시작(waiting → starting)', true, () => set(ref(hostDb, `rooms/${R}/status`), 'starting'));
  await expect('시작한 방에 비멤버 입장 차단', false, () => overwrite(malDb, `rooms/${R}`, join(MAL)));
  await remove(ref(hostDb, `rooms/${R}`)).catch(() => {});
}

// ── [F4] 게임 상태: 자리별 권한 ──────────────────────────────────────────────
// 예전 규칙은 "방의 멤버면 gameStates 전체를 쓸 수 있다"였다 — 남의 라이프·돈·순위까지.
// 데이터 모양은 그대로 두고(클라이언트 변경 없음) 자리마다 .validate 로 data ↔ newData 를 비교한다.
console.log('\n─── [F4] 게임 상태 — 자리별 권한 ───');
{
  const R = 'roomGame';
  const P = (uid) => ({ userId: uid, userName: uid, isReady: true, isAI: false, rating: 1000 });
  const G = (uid, extra = {}) => ({
    userId: uid, userName: uid, wave: 3, lives: 40, money: 300, towers: 2, isAlive: true, rating: 1000, waveCompleted: false,
    battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
  });
  const seatOf = (s, uid, patch) => ({ ...s, players: s.players.map(p => (p.userId === uid ? { ...p, ...patch } : p)) });
  const initial = {
    roomId: R, startTime: Date.now(), currentRound: 3, currentPhase: 'battle',
    players: [G(HOST), G(P2), G(P3)], loadingReady: { [HOST]: true, [P2]: true, [P3]: true },
    battleStartTime: Date.now() - 40_000,
  };
  const draw = { roundNumber: 3, timestamp: Date.now(), skipPlayerId: P3, matches: [{ player1Id: HOST, player2Id: P2 }] };
  // 앞 실행이 남긴 것 치우기: 방을 먼저 지워야 하위 경로를 지울 수 있다.
  await remove(ref(hostDb, `rooms/${R}`)).catch(() => {});
  for (const p of ['gameStates', 'presence', 'towerDetails']) await remove(ref(hostDb, `${p}/${R}`)).catch(() => {});
  // 준비: 방장이 방을 만들고 → 두 사람이 정식으로 가입하고 → 방장이 시작한다.
  await set(ref(hostDb, `rooms/${R}`), {
    id: R, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: [P(HOST)], maxPlayers: 8, status: 'waiting', createdAt: Date.now(), memberIds: { [HOST]: true },
  });
  for (const [db, uid] of [[p2Db, P2], [p3Db, P3]]) {
    await overwrite(db, `rooms/${R}`, r => ({ ...r, players: [...r.players, P(uid)], memberIds: { ...r.memberIds, [uid]: true } }));
  }
  await set(ref(hostDb, `rooms/${R}/status`), 'playing');
  for (const [db, uid] of [[hostDb, HOST], [p2Db, P2], [p3Db, P3]]) {
    await set(ref(db, `presence/${R}/${uid}`), { online: true, joinedAt: Date.now() });
  }

  await expect('게임 상태 생성: 방장이 아닌 멤버는 차단', false, () => set(ref(p2Db, `gameStates/${R}`), initial));
  await expect('게임 상태 생성: 비멤버 차단', false, () => set(ref(malDb, `gameStates/${R}`), initial));
  await expect('게임 상태 생성: 방장', true, () => set(ref(hostDb, `gameStates/${R}`), initial));
  await set(ref(adminDb, `gameStates/${R}/roundMatchups`), draw);   // 대진표는 배틀에 들어갈 때 적힌다 — 여기서는 심는다

  // ★ 찬 캐시 트랜잭션 — 이 규칙 설계의 전제. MultiplayerService 의 트랜잭션은 `if (!gs) return gs` 꼴이라
  //   캐시가 비어 있으면 첫 시도가 null 을 쓰려 한다. 서버가 **값 대조(해시)를 규칙보다 먼저** 해서
  //   그 시도를 datastale 로 돌려보내야 재시도가 서버 값으로 돈다. 규칙을 먼저 보는 서버라면 여기서
  //   permission_denied 가 나고, 그 경우 이 규칙은 배포하면 안 된다(게임 중 쓰기가 무작위로 실패한다).
  {
    const coldDb = mkDb('p3cold', P3);   // 구독도 읽기도 한 적 없는 새 연결
    await expect('★ 찬 캐시에서 나간 통째 트랜잭션이 재시도로 커밋된다(값 대조가 규칙보다 먼저)', true, () =>
      committed(ref(coldDb, `gameStates/${R}`), s => s && seatOf(s, P3, { money: 310 })));
  }

  // 정상 쓰기 — MultiplayerService 가 하는 모양 그대로
  await expect('내 상태 업로드(flushPlayerState): 돈·라이프·타워·반영 마커', true, () =>
    committed(ref(p2Db, `gameStates/${R}`), s => s && seatOf(s, P2, { money: 120, lives: 33, towers: 4, appliedReward: { gold: 0, lives: 0 } })));
  await expect('배틀 결과(submitBattleResult): 제출자가 상대 자리의 원장·전적을 쓴다', true, () =>
    committed(ref(hostDb, `gameStates/${R}`), s => s && ({
      ...seatOf(seatOf(s, HOST, {
        rewardLedger: { gold: 60, lives: 0, round: 3 }, battleRecord: { wins: 1, losses: 0, currentWinStreak: 1, currentLoseStreak: 0 },
      }), P2, {
        rewardLedger: { gold: 0, lives: -7, round: 3 }, battleRecord: { wins: 0, losses: 1, currentWinStreak: 0, currentLoseStreak: 1 },
      }),
      encounterRecord: { [HOST]: { [P2]: 1 }, [P2]: { [HOST]: 1 } },
      battleResults: [{
        matchId: `r3_${HOST}_${P2}`, roundNumber: 3, player1Id: HOST, player2Id: P2, winnerId: HOST,
        player1RemainingPokemon: 4, player2RemainingPokemon: 0, lifeLost: 7, timestamp: Date.now(),
        rewardP1: { gold: 60, lives: 0 }, rewardP2: { gold: 0, lives: -7 },
        battleLog: [{ turn: 1, attackerId: 'a', targetId: 'b', action: 'attack', damage: 12, isCrit: false, isMiss: false, isFainted: false, moveName: 'Attack', timestamp: 1 }],
      }],
    })));
  await expect('배틀 종료(startWaitingWavePhase): battleResults 를 잘라내고 페이즈 전환', true, () =>
    committed(ref(p3Db, `gameStates/${R}`), s => s && ({ ...s, battleResults: null, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 10000 })));
  await set(ref(adminDb, `gameStates/${R}/phaseEndTime`), Date.now() - 100);   // 준비 시간 10초가 지났다
  await expect('웨이브 시작(startSynchronizedWave): 한 사람이 모든 자리의 wave·waveCompleted 를 쓴다', true, () =>
    committed(ref(p3Db, `gameStates/${R}`), s => s && ({
      ...s, currentRound: s.currentRound + 1, currentPhase: 'wave', phaseEndTime: null,
      players: s.players.map(p => ({ ...p, wave: s.currentRound + 1, waveCompleted: false })),
    })));
  await expect('웨이브 중에 페이즈·타이머만 넘기는 것은 차단', false, () =>
    update(ref(p2Db, `gameStates/${R}`), { currentPhase: 'waiting_battle', phaseEndTime: Date.now() + 10000 }));

  // 공격 쓰기 — 통째로도, 자식 경로로 직접 찔러도 막혀야 한다
  await expect('남의 라이프를 1로(통째 쓰기)', false, () => overwrite(p2Db, `gameStates/${R}`, s => seatOf(s, HOST, { lives: 1 })));
  await expect('남의 돈을 0으로(통째 쓰기)', false, () => overwrite(p2Db, `gameStates/${R}`, s => seatOf(s, HOST, { money: 0 })));
  await expect('남의 라이프를 자식 경로로 직접', false, () => set(ref(p2Db, `gameStates/${R}/players/0/lives`), 1));
  await expect('남의 돈을 자식 경로로 직접', false, () => set(ref(p2Db, `gameStates/${R}/players/0/money`), 99999));
  await expect('남의 자리를 통째로 갈아끼움', false, () => set(ref(p2Db, `gameStates/${R}/players/0`), G(HOST, { lives: 1 })));
  await expect('남의 반영 마커(appliedReward)를 고침', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => seatOf(s, HOST, { appliedReward: { gold: 9999, lives: 0 } })));
  await expect('자기 레이팅(게임 시작 시점 값)을 고침', false, () => overwrite(p2Db, `gameStates/${R}`, s => seatOf(s, P2, { rating: 3000 })));
  await expect('살아 있고 접속해 있는 사람을 탈락시킴', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...seatOf(s, HOST, { isAlive: false, placement: 3 }), rankings: [HOST] })));
  await expect('살아 있는 사람을 탈락 순서(rankings)에 적음', false, () => set(ref(p2Db, `gameStates/${R}/rankings`), [HOST]));
  await expect('같은 라운드에 남의 원장을 한 번 더 깎음', false, () =>
    overwrite(p3Db, `gameStates/${R}`, s => seatOf(s, P2, { rewardLedger: { gold: 0, lives: -14, round: 3 } })));
  await expect('남의 원장을 지움', false, () => remove(ref(p3Db, `gameStates/${R}/players/1/rewardLedger`)));
  await expect('원장을 한 판 범위 밖으로(−40 라이프)', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => seatOf(s, P3, { rewardLedger: { gold: 0, lives: -40, round: 4 } })));
  await expect('아직 오지 않은 라운드의 원장', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => seatOf(s, P3, { rewardLedger: { gold: 0, lives: -9, round: 99 } })));
  await expect('사람 자리를 새로 끼워 넣음', false, () => overwrite(p2Db, `gameStates/${R}`, s => ({ ...s, players: [...s.players, G('uid_sock')] })));
  await expect('자리를 지움', false, () => remove(ref(p2Db, `gameStates/${R}/players/2`)));
  await expect('라운드를 건너뜀', false, () => set(ref(p2Db, `gameStates/${R}/currentRound`), 100));
  await expect('모르는 필드 주입', false, () => set(ref(p2Db, `gameStates/${R}/junk`), { a: 'x'.repeat(1000) }));
  await expect('방이 살아 있는데 게임 상태 삭제', false, () => remove(ref(p2Db, `gameStates/${R}`)));
  await expect('비멤버의 게임 상태 쓰기', false, () => set(ref(malDb, `gameStates/${R}/currentPhase`), 'wave'));
  await expect('남의 보드(towerDetails) 덮어쓰기', false, () => set(ref(p2Db, `towerDetails/${R}/${HOST}`), { towers: [], updatedAt: 1 }));
  await expect('최상위 battleResults 경로 쓰기(쓰는 코드 없음)', false, () => set(ref(p2Db, `battleResults/${R}`), { x: 1 }));

  // 본인 탈락 → 부활 불가, 탈락 순서는 추가만
  await expect('본인 탈락(playerDefeated): 자기 자리 + rankings 에 자기 추가', true, () =>
    committed(ref(p3Db, `gameStates/${R}`), s => s && ({ ...seatOf(s, P3, { isAlive: false, placement: 3 }), rankings: [...(s.rankings ?? []), P3] })));
  await expect('탈락한 자리를 되살림', false, () => set(ref(p3Db, `gameStates/${R}/players/2/isAlive`), true));
  await expect('적힌 탈락 순서를 바꿈', false, () => set(ref(p2Db, `gameStates/${R}/rankings/0`), HOST));
  await expect('적힌 탈락 순서를 지움', false, () => remove(ref(p2Db, `gameStates/${R}/rankings`)));
  await expect('결과 정리: 우승자 placement 와 모두의 ratingChange 를 한 사람이 적는다', true, () =>
    committed(ref(p2Db, `gameStates/${R}`), s => s && seatOf(seatOf(s, HOST, { placement: 1, ratingChange: 16 }), P2, { ratingChange: -16 })));
  await expect('적힌 ratingChange 를 바꿈', false, () => set(ref(p2Db, `gameStates/${R}/players/0/ratingChange`), -999));

  // 정리
  await remove(ref(hostDb, `rooms/${R}`)).catch(() => {});
  for (const p of ['gameStates', 'presence', 'towerDetails']) await remove(ref(hostDb, `${p}/${R}`)).catch(() => {});
}

// ── [B01] 진행 중인 방을 지우는 길 ───────────────────────────────────────────
// 감사(2026-12-25) B01: 예전 규칙은 "멤버면 방에 무엇이든 쓴다"여서 삭제도 통과했다. 삭제에는 .validate 가
// 돌지 않으므로 .write 에서 막아야 하고, 방을 못 지워도 "마지막 사람인 척"·"끝난 판인 척" 꾸민 뒤 지우는
// 길이 남으면 소용이 없다. 그래서 꾸미는 쓰기도 함께 본다.
console.log('\n─── [B01] 방 삭제 ───');
const SEAT = (uid, extra = {}) => ({ userId: uid, userName: uid, isReady: true, isAI: false, rating: 1000, ...extra });
const GSEAT = (uid, extra = {}) => ({
  userId: uid, userName: uid, wave: 3, lives: 50, money: 300, towers: 2, isAlive: true, rating: 1000, waveCompleted: false,
  battleRecord: { wins: 0, losses: 0, currentWinStreak: 0, currentLoseStreak: 0 }, ...extra,
});
const patchSeat = (s, uid, patch) => ({ ...s, players: s.players.map(p => (p.userId === uid ? { ...p, ...patch } : p)) });
/** 관리자 연결로 상황을 통째로 심는다(규칙을 타지 않는다). 시험 대상은 그 뒤의 쓰기다. */
const seed = async (R, { room = {}, gs = {}, noGs = false, presence } = {}) => {
  const uids = [HOST, P2, P3];
  await set(ref(adminDb, `rooms/${R}`), {
    id: R, name: 'Host의 방', mapId: 'map1', mapName: 'Map', hostId: HOST, hostName: 'Host', mode: 'pvp',
    players: uids.map(u => SEAT(u)), maxPlayers: 8, status: 'playing', createdAt: Date.now() - 600_000,
    memberIds: Object.fromEntries(uids.map(u => [u, true])), ...room,
  });
  await set(ref(adminDb, `gameStates/${R}`), noGs ? null : {
    roomId: R, startTime: Date.now() - 600_000, currentRound: 3, currentPhase: 'wave',
    players: uids.map(u => GSEAT(u)), loadingReady: Object.fromEntries(uids.map(u => [u, true])), ...gs,
  });
  await set(ref(adminDb, `presence/${R}`), presence ?? Object.fromEntries(uids.map(u => [u, { online: true, joinedAt: 1 }])));
};
const wipe = async (R) => { for (const p of ['rooms', 'gameStates', 'presence', 'towerDetails']) await set(ref(adminDb, `${p}/${R}`), null); };
{
  const R = 'roomB01';
  await seed(R);
  await expect('참가자가 진행 중인 방을 지운다', false, () => remove(ref(p2Db, `rooms/${R}`)));
  await expect('방장이 진행 중인 방을 지운다(남이 살아 있다)', false, () => remove(ref(hostDb, `rooms/${R}`)));
  await seed(R);
  await expect('참가자가 게임 상태를 지운다', false, () => remove(ref(p2Db, `gameStates/${R}`)));
  await expect('참가자가 방 상태를 finished 로 바꾼다(셋 다 살아 있다)', false, () =>
    update(ref(p2Db, `rooms/${R}`), { status: 'finished', finishedAt: 1 }));
  await seed(R);
  await expect('참가자가 방 상태 칸을 지운다', false, () => remove(ref(p2Db, `rooms/${R}/status`)));
  await seed(R);
  await expect('참가자가 명단에서 남을 모두 지운다(마지막 사람인 척)', false, () =>
    overwrite(p2Db, `rooms/${R}`, r => ({ ...r, players: [SEAT(P2)] })));
  await seed(R);
  await expect('참가자가 명단의 한 칸을 지운다', false, () => remove(ref(p2Db, `rooms/${R}/players/0`)));
  await seed(R);
  await expect('참가자가 남을 AI로 표시한다', false, () => set(ref(p2Db, `rooms/${R}/players/0/isAI`), true));
  await seed(R);
  await expect('참가자가 방장의 멤버십을 지운다(쓰기 권한을 뺏는다)', false, () => remove(ref(p2Db, `rooms/${R}/memberIds/${HOST}`)));
  await seed(R);
  await expect('참가자가 멤버십 칸을 통째로 지운다', false, () => remove(ref(p2Db, `rooms/${R}/memberIds`)));
  await seed(R);
  await expect('참가자가 만든 시각을 3시간 전으로 바꾼다', false, () => set(ref(p2Db, `rooms/${R}/createdAt`), 1));
  await seed(R, { gs: { players: [GSEAT(HOST), GSEAT(P2, { isAlive: false, lives: 0, placement: 3 }), GSEAT(P3)], rankings: [P2] } });
  await expect('먼저 탈락한 참가자가 남은 판을 지운다', false, () => remove(ref(p2Db, `rooms/${R}`)));
  await seed(R, { gs: {
    players: [GSEAT(HOST), GSEAT(P2, { isAlive: false, lives: 0, placement: 3 }), GSEAT(P3, { isAlive: false, leftGame: true, placement: 3 }), GSEAT('ai_medium_sub_x', { subOf: P3 })],
    rankings: [P2, P3] } });
  await expect('사람 하나가 AI와 겨루는 판을 탈락한 참가자가 지운다', false, () => remove(ref(p2Db, `rooms/${R}`)));
  await expect('… finished 로 바꾸는 것도 차단', false, () => update(ref(p2Db, `rooms/${R}`), { status: 'finished', finishedAt: 1 }));
  await expect('그 사람 본인이 나가며 지우는 것은 허용', true, () => remove(ref(hostDb, `rooms/${R}`)));

  // 대기방
  const waiting = { room: { status: 'waiting' }, noGs: true };
  await seed(R, waiting);
  await expect('대기방을 손님이 지운다', false, () => remove(ref(p2Db, `rooms/${R}`)));
  await seed(R, waiting);
  await expect('대기방에서 손님이 다른 손님을 명단에서 뺀다', false, () =>
    overwrite(p2Db, `rooms/${R}`, r => ({ ...r, players: r.players.filter(p => p.userId !== P3) })));
  await seed(R, waiting);
  await expect('대기방에서 손님이 다른 손님의 멤버십을 지운다', false, () => remove(ref(p2Db, `rooms/${R}/memberIds/${P3}`)));
  await seed(R, waiting);
  await expect('대기방에서 손님이 스스로 나간다', true, () =>
    overwrite(p2Db, `rooms/${R}`, r => ({ ...r, players: r.players.filter(p => p.userId !== P2) })));
  await expect('대기방을 방장이 닫는다', true, () => remove(ref(hostDb, `rooms/${R}`)));

  // 정당한 삭제
  const over = { players: [GSEAT(HOST), GSEAT(P2, { isAlive: false, lives: 0, placement: 2 }), GSEAT(P3, { isAlive: false, lives: 0, placement: 3 })], rankings: [P3, P2] };
  await seed(R, { gs: over });
  await expect('끝난 판: 진 사람이 결과 창을 닫으며 finished 로 적는다', true, () =>
    update(ref(p2Db, `rooms/${R}`), { status: 'finished', finishedAt: Date.now() }));
  await expect('finished 를 다시 playing 으로 되돌리는 것은 차단', false, () => set(ref(p2Db, `rooms/${R}/status`), 'playing'));
  await expect('끝난 방: 멤버가 정리한다', true, () => remove(ref(p2Db, `rooms/${R}`)));
  await seed(R, { gs: over });
  await expect('마지막 사람(우승자)이 나가며 지운다', true, () => remove(ref(hostDb, `rooms/${R}`)));
  await seed(R, { gs: { players: over.players.map(p => ({ ...p, isAlive: false })), rankings: [P3, P2, HOST] } });
  await expect('모두 탈락한 판: 마지막에 나가는 사람이 지운다', true, () => remove(ref(p3Db, `rooms/${R}`)));
  await seed(R, { noGs: true });
  await expect('게임 상태가 없는 유령 방: 돌아온 멤버가 지운다(rejoinRoom)', true, () => remove(ref(p2Db, `rooms/${R}`)));
  await seed(R, { room: { createdAt: Date.now() - 3 * 3600_000 - 60_000 } });
  await expect('3시간 지난 방: 누구나 정리한다', true, () => remove(ref(malDb, `rooms/${R}`)));
  await seed(R);
  await expect('비멤버가 3시간 안 된 방을 지운다', false, () => remove(ref(malDb, `rooms/${R}`)));
  await seed(R, { presence: { [HOST]: { online: false, lastSeen: Date.now() - 120_000 }, [P2]: { online: true }, [P3]: { online: true } } });
  await expect('90초 넘게 끊긴 사람을 명단에서 AI로 바꾼다(forfeitToAI)', true, () =>
    overwrite(p2Db, `rooms/${R}`, r => ({ ...r, players: r.players.map(p => (p.userId === HOST ? SEAT('ai_medium_sub_y', { isAI: true, aiDifficulty: 'medium', subOf: HOST }) : p)) })));
  await wipe(R);
}

// ── [B02] 라운드를 넘기며 남의 라이프를 깎는 길 ──────────────────────────────
// 감사 B02: currentRound +1 과 남의 rewardLedger −15 를 번갈아 쓰면 네 번에 탈락이었다. 이제 라운드는
// 준비 시간이 끝난 waiting_wave → wave 에서만 오르고, 원장은 배틀 중에 대진표에 있는 매치의 결과와 함께만 움직인다.
console.log('\n─── [B02] 라운드·보상 원장 ───');
{
  const R = 'roomB02';
  const wins = { wins: 1, losses: 0, currentWinStreak: 1, currentLoseStreak: 0 };
  const loses = { wins: 0, losses: 1, currentWinStreak: 0, currentLoseStreak: 1 };
  const matchups = (round, pairs = [[HOST, P2]], skip = P3) => ({
    roundNumber: round, timestamp: Date.now(), ...(skip ? { skipPlayerId: skip } : {}),
    matches: pairs.map(([a, b]) => ({ player1Id: a, player2Id: b })),
  });
  const result = (round, a, b, winner, extra = {}) => ({
    matchId: `r${round}_${a}_${b}`, roundNumber: round, player1Id: a, player2Id: b, winnerId: winner,
    player1RemainingPokemon: winner === a ? 4 : 0, player2RemainingPokemon: winner === b ? 4 : 0, lifeLost: 7, timestamp: Date.now(), ...extra,
  });
  const battle = { currentRound: 3, currentPhase: 'battle', battleStartTime: Date.now() - 40_000, roundMatchups: matchups(3) };

  // 감사에서 재현한 그대로
  await seed(R);
  let hits = 0;
  for (let k = 0; k < 5; k++) {
    try {
      const cur = (await get(ref(adminDb, `gameStates/${R}`))).val();
      const led = cur.players[0].rewardLedger ?? { gold: 0, lives: 0, round: 0 };
      await update(ref(p2Db, `gameStates/${R}`), {
        currentRound: cur.currentRound + 1,
        'players/0/rewardLedger': { gold: led.gold, lives: led.lives - 15, round: cur.currentRound + 1 },
      });
      hits++;
    } catch { /* 거절 */ }
  }
  await expect('[감사 재현] currentRound +1 과 남의 원장 −15 를 다섯 번 되풀이', false, async () => {
    if (hits === 0) throw new Error('permission_denied');
  });
  hits = 0;
  for (let k = 0; k < 5; k++) {
    try {
      const cur = (await get(ref(adminDb, `gameStates/${R}`))).val();
      const led = cur.players[0].rewardLedger ?? { gold: 0, lives: 0, round: 0 };
      await set(ref(p2Db, `gameStates/${R}/currentRound`), cur.currentRound + 1);
      await set(ref(p2Db, `gameStates/${R}/players/0/rewardLedger`), { gold: led.gold, lives: led.lives - 15, round: cur.currentRound + 1 });
      hits++;
    } catch { /* 거절 */ }
  }
  await expect('[감사 재현] 같은 것을 두 번에 나눠 쓰기', false, async () => { if (hits === 0) throw new Error('permission_denied'); });

  // 라운드와 페이즈
  await seed(R, { gs: { currentPhase: 'waiting_wave', phaseEndTime: Date.now() - 1000 } });
  await expect('페이즈는 두고 라운드만 올린다', false, () => set(ref(p2Db, `gameStates/${R}/currentRound`), 4));
  await expect('라운드는 두고 페이즈만 wave 로', false, () => set(ref(p2Db, `gameStates/${R}/currentPhase`), 'wave'));
  await seed(R, { gs: { currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 8000 } });
  const startWave = s => s && ({ ...s, currentRound: s.currentRound + 1, currentPhase: 'wave', phaseEndTime: null, players: s.players.map(p => ({ ...p, wave: s.currentRound + 1, waveCompleted: false })) });
  await expect('준비 시간이 8초 남았는데 웨이브를 시작한다', false, () => overwrite(p2Db, `gameStates/${R}`, startWave));
  await expect('준비 시간이 끝나는 시각을 당긴다', false, () => set(ref(p2Db, `gameStates/${R}/phaseEndTime`), 1));
  await expect('준비 시간이 끝나는 시각을 미룬다', false, () => set(ref(p2Db, `gameStates/${R}/phaseEndTime`), Date.now() + 9e9));
  await expect('준비 시간이 끝나는 시각을 지운다', false, () => remove(ref(p2Db, `gameStates/${R}/phaseEndTime`)));
  await seed(R, { gs: { currentPhase: 'waiting_wave', phaseEndTime: Date.now() - 100 } });
  await expect('준비 시간이 끝난 뒤 웨이브를 시작한다', true, () => overwrite(p2Db, `gameStates/${R}`, startWave));
  await expect('아무도 웨이브를 끝내지 않았는데 다음으로 넘긴다', false, () =>
    update(ref(p2Db, `gameStates/${R}`), { currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 10_000 }));
  await expect('웨이브에서 바로 배틀로', false, () =>
    update(ref(p2Db, `gameStates/${R}`), { currentPhase: 'battle', battleStartTime: Date.now(), roundMatchups: matchups(4) }));
  const done = s => ({ ...s, players: s.players.map(p => ({ ...p, waveCompleted: true })) });
  await expect('모두 끝낸 4라운드: 배틀 대기로 넘긴다(배틀은 3의 배수에만)', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...done(s), currentPhase: 'waiting_battle', phaseEndTime: Date.now() + 10_000 })));
  await expect('모두 끝냈지만 준비 시간을 0초로 적는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...done(s), currentPhase: 'waiting_wave', phaseEndTime: Date.now() })));
  await expect('모두 끝냈지만 준비 시간을 하루로 적는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...done(s), currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 86_400_000 })));
  await expect('모두 끝낸 4라운드: 웨이브 대기로(markWaveCompleted)', true, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...done(s), currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 10_000 })));

  // 3라운드 → 배틀
  await seed(R);
  await expect('모두 끝낸 3라운드: 배틀 대기로', true, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...done(s), currentPhase: 'waiting_battle', phaseEndTime: Date.now() + 10_000 })));
  const startBattle = s => ({ ...s, currentPhase: 'battle', phaseEndTime: null, battleStartTime: Date.now(), roundMatchups: matchups(3) });
  await expect('대기 시간이 남았는데 배틀을 시작한다', false, () => overwrite(p2Db, `gameStates/${R}`, startBattle));
  await set(ref(adminDb, `gameStates/${R}/phaseEndTime`), Date.now() - 100);
  await expect('배틀 시작(startBattlePhase)', true, () => overwrite(p2Db, `gameStates/${R}`, startBattle));

  // 원장
  const award = (s, a, b, winner, lives, extra = {}) => ({
    ...patchSeat(patchSeat(s, winner, { rewardLedger: { gold: 60, lives: 0, round: s.currentRound }, battleRecord: wins }),
      winner === a ? b : a, { rewardLedger: { gold: 0, lives, round: s.currentRound }, battleRecord: loses }),
    battleResults: [...(s.battleResults ?? []), result(s.currentRound, a, b, winner)], ...extra,
  });
  await seed(R, { gs: battle });
  await expect('결과 없이 남의 원장만 깎는다', false, () =>
    set(ref(p2Db, `gameStates/${R}/players/0/rewardLedger`), { gold: 0, lives: -9, round: 3 }));
  await expect('부전승인 사람의 원장을 깎는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...patchSeat(s, P3, { rewardLedger: { gold: 0, lives: -9, round: 3 } }), battleResults: [result(3, HOST, P2, P2)] })));
  await expect('대진표에 없는 매치의 결과를 적고 깎는다', false, () => overwrite(p2Db, `gameStates/${R}`, s => award(s, P2, P3, P2, -9)));
  await expect('이긴 사람의 라이프를 깎는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...patchSeat(s, HOST, { rewardLedger: { gold: 0, lives: -9, round: 3 } }), battleResults: [result(3, HOST, P2, HOST)] })));
  await expect('한 판에 15를 깎는다(실제 최대는 9)', false, () => overwrite(p2Db, `gameStates/${R}`, s => award(s, HOST, P2, P2, -15)));
  await expect('다른 라운드의 결과를 근거로 깎는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...patchSeat(s, HOST, { rewardLedger: { gold: 0, lives: -9, round: 3 } }), battleResults: [result(2, HOST, P2, P2)] })));
  await expect('배틀 중에 대진표를 바꾼다', false, () => set(ref(p2Db, `gameStates/${R}/roundMatchups/matches/0/player2Id`), P3));
  await expect('배틀 중에 대진표를 지운다', false, () => remove(ref(p2Db, `gameStates/${R}/roundMatchups`)));
  await expect('배틀 결과(submitBattleResult)', true, () => overwrite(p2Db, `gameStates/${R}`, s => award(s, HOST, P2, P2, -7)));
  await expect('같은 배틀에서 한 번 더 깎는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => patchSeat(s, HOST, { rewardLedger: { gold: 0, lives: -14, round: 3 } })));
  await expect('적힌 승자를 뒤집는다', false, () => set(ref(p2Db, `gameStates/${R}/battleResults/0/winnerId`), HOST));
  await expect('배틀 종료(startWaitingWavePhase)', true, () =>
    overwrite(p3Db, `gameStates/${R}`, s => ({ ...s, currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 10_000 })));
  await expect('배틀이 끝난 뒤 결과를 더 적는다', false, () =>
    overwrite(p2Db, `gameStates/${R}`, s => ({ ...s, battleResults: [...s.battleResults, result(3, HOST, P2, P2)] })));

  // 지난 배틀의 결과가 남은 채로 다음 배틀을 치르고, 끝날 때 앞의 것을 잘라낸다(배열 칸이 앞으로 당겨진다)
  await seed(R, { gs: { ...battle, currentRound: 6, roundMatchups: matchups(6, [[HOST, P3]], P2), battleResults: [result(3, HOST, P2, P2)] } });
  await expect('6라운드 결과를 3라운드 결과 뒤에 붙인다', true, () => overwrite(hostDb, `gameStates/${R}`, s => award(s, HOST, P3, P3, -5)));
  await expect('끝나면서 3라운드 결과를 잘라낸다', true, () =>
    overwrite(hostDb, `gameStates/${R}`, s => ({ ...s, battleResults: s.battleResults.filter(r => r.roundNumber >= 4), currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 10_000 })));

  // 배틀 도중 이탈 — 결과는 원래 id 로 적고 보상은 이어받은 AI에게 붙는다
  const SUB = 'ai_medium_sub_z';
  await seed(R, { gs: { ...battle,
    players: [GSEAT(HOST), GSEAT(P2, { isAlive: false, leftGame: true, placement: 3 }), GSEAT(P3), GSEAT(SUB, { subOf: P2 })], rankings: [P2] } });
  await expect('이탈자의 매치 결과: 이긴 사람과 이어받은 AI의 원장', true, () =>
    overwrite(hostDb, `gameStates/${R}`, s => ({
      ...patchSeat(patchSeat(s, HOST, { rewardLedger: { gold: 60, lives: 0, round: 3 }, battleRecord: wins }), SUB, { lives: 43, rewardLedger: { gold: 0, lives: -7, round: 3 }, battleRecord: loses }),
      battleResults: [result(3, HOST, P2, HOST)],
    })));

  // 로딩 → 준비
  await seed(R, { gs: { currentPhase: 'loading', currentRound: 0 } });
  await expect('로딩에서 바로 웨이브로', false, () => update(ref(p2Db, `gameStates/${R}`), { currentPhase: 'wave', currentRound: 1 }));
  await expect('전원 로딩 완료: 준비 60초', true, () => update(ref(p2Db, `gameStates/${R}`), { currentPhase: 'waiting_wave', phaseEndTime: Date.now() + 60_000 }));

  // 방장이 시작할 때 한쪽만 약하게 만든다
  const first = (players) => ({ roomId: R, startTime: Date.now(), currentRound: 0, currentPhase: 'loading', players, loadingReady: { [HOST]: false } });
  await seed(R, { room: { status: 'waiting' }, noGs: true });
  await expect('방장이 남의 시작 라이프를 1로 만든다', false, () => set(ref(hostDb, `gameStates/${R}`), first([GSEAT(HOST), GSEAT(P2, { lives: 1 }), GSEAT(P3)])));
  await expect('방장이 남을 탈락한 채로 시작한다', false, () => set(ref(hostDb, `gameStates/${R}`), first([GSEAT(HOST), GSEAT(P2, { isAlive: false }), GSEAT(P3)])));
  await expect('방장이 똑같은 조건으로 시작한다', true, () => set(ref(hostDb, `gameStates/${R}`), first([GSEAT(HOST), GSEAT(P2), GSEAT(P3)])));
  await wipe(R);
}


console.log('\n' + results.join('\n'));
console.log(`\n결과: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
