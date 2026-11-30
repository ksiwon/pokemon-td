// RTDB 보안 규칙 행위 테스트 — 에뮬레이터에 실제로 붙어서 MultiplayerService가 하는 쓰기를
// 그대로 재현한다. "규칙이 로드된다"가 아니라 "게임 흐름이 규칙을 통과한다"를 확인한다.
// (예전엔 퀴즈 속도전 방 케이스가 대부분이었다 — 퀴즈가 Pokuiz로 이사하며 함께 빠졌다.)
import { initializeApp } from 'firebase/app';
import {
  getDatabase, connectDatabaseEmulator, ref, set, remove, get, onValue, runTransaction,
} from 'firebase/database';

const EMU_HOST = '127.0.0.1';
const EMU_PORT = Number(process.env.RULES_DB_PORT || 9166);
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

console.log('\n' + results.join('\n'));
console.log(`\n결과: ${pass} pass / ${fail} fail`);
process.exit(fail ? 1 : 0);
