// RTDB 보안 규칙 행위 테스트 — 에뮬레이터에 실제로 붙어서 MultiplayerService가 하는 쓰기를
// 그대로 재현한다. "규칙이 로드된다"가 아니라 "게임 흐름이 규칙을 통과한다"를 확인한다.
// (예전엔 퀴즈 속도전 방 케이스가 대부분이었다 — 퀴즈가 Pokuiz로 이사하며 함께 빠졌다.)
import { initializeApp } from 'firebase/app';
import {
  getDatabase, connectDatabaseEmulator, ref, set, remove, get, onValue, runTransaction,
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

const HOST = 'uid_host', P2 = 'uid_p2';
const hostDb = mkDb('host', HOST);
const p2Db = mkDb('p2', P2);

let pass = 0, fail = 0;
const results = [];
async function expect(label, shouldAllow, fn) {
  let ok, err = '';
  try { await fn(); ok = shouldAllow; if (!shouldAllow) err = '허용되면 안 되는데 통과함'; }
  catch (e) { ok = !shouldAllow; err = ok ? '' : String(e.message || e).slice(0, 120); }
  if (ok) { pass++; results.push(`  PASS  ${shouldAllow ? '허용' : '차단'}  ${label}`); }
  else { fail++; results.push(`  FAIL  ${shouldAllow ? '허용되어야' : '차단되어야'}  ${label}  ← ${err}`); }
}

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

  const committed = async (dbRef, fn) => {
    const res = await runTransaction(dbRef, fn);
    if (!res.committed) throw new Error('트랜잭션이 커밋되지 않음');
  };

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
  await expect('심판(손님)이 끊긴 방장의 gameStates 를 인계 처리', true, () =>
    committed(ref(p2Db, `gameStates/${R2b}`), s => s && ({
      ...s,
      players: [...s.players.map(p => (p.userId === HOST ? { ...p, isAlive: false, placement: 2, leftGame: true } : p)),
        { ...G(SUB3, 'Host'), subOf: HOST }],
      rankings: [HOST],
    })));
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

console.log('\n' + results.join('\n'));
console.log(`\n결과: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
