// Firestore 보안 규칙 시험 — 에뮬레이터에 붙어, 게임이 실제로 하는 쓰기가 전부 통과하는지와 모양이 다른 문서를 받지 않는지 본다.
// 실행: npm run rules:firestore
import { initializeApp } from 'firebase/app';
import {
  getFirestore, connectFirestoreEmulator, doc, setDoc, updateDoc, addDoc, deleteDoc, getDocs, collection, query, where, limit, writeBatch,
  serverTimestamp, setLogLevel,
} from 'firebase/firestore';

setLogLevel('silent');
const mk = (name, token) => {
  const db = getFirestore(initializeApp({ projectId: 'demo-rulecheck', apiKey: 'x' }, name));
  connectFirestoreEmulator(db, '127.0.0.1', Number(process.env.RULES_FS_PORT || 8166), { mockUserToken: token });
  return db;
};
const ME = 'uid_me', OLD = 'uid_old', OTHER = 'uid_other';
const me = mk('me', { sub: ME, user_id: ME }), old = mk('old', { sub: OLD, user_id: OLD }), other = mk('other', { sub: OTHER, user_id: OTHER });
const admin = mk('admin', 'owner'); // 규칙을 타지 않는다 — 옛 문서를 심는 데만 쓴다

let pass = 0, fail = 0;
async function expect(label, allow, fn) {
  let ok, why = '';
  try { await fn(); ok = allow; if (!ok) why = '통과함'; }
  catch (e) { ok = !allow && e?.code === 'permission-denied'; if (!ok) why = String(e?.message || e).slice(0, 160); }
  ok ? pass++ : fail++;
  console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${allow ? '허용' : '차단'}  ${label}${why ? `  ← ${why}` : ''}`);
}

const now = Date.now();
const user = uid => ({ uid, email: '', displayName: '트레이너', photoURL: '', rating: 1000, createdAt: now });
const hof = { userId: ME, userName: '트레이너', mapId: 'easy_loop', mapName: '성벽 순환로', wave: 50, pokemonUsed: ['리자몽', '갸라도스', '메가뮤츠X'], clearTime: 1_800_000, timestamp: now };
const board = { userId: ME, userName: '트레이너', mapId: 'easy_loop', highestWave: 50, timestamp: now, clearTime: 1_800_000, rating: 1000 };
const ach = { userId: ME, id: 'gen1_10', name: '1세대', description: '설명', icon: '🏆', condition: 'x', progress: 3, target: 10, unlocked: false, reward: 0, hidden: false, nameKey: 'a.b', descKey: 'a.c', i18nParams: { n: 1 }, i18nRefs: { type: 'types.fire' }, tier: 'gold', pointsPerCompletion: 5, completions: 0, totalPoints: 0 };
const ap = { userId: ME, userName: '트레이너', totalAP: 40, achievementCount: 3, updatedAt: now };
const backup = { userId: ME, wallet: JSON.stringify({ coins: 10, starShards: 1 }), coins: 10, starShards: 1, updatedAt: now };
const long = 'ㄱ'.repeat(5000);

console.log('— 게임이 하는 쓰기');
await expect('프로필: 처음 로그인', true, () => setDoc(doc(me, 'users', ME), { ...user(ME), lastLogin: serverTimestamp() }));
await expect('프로필: 게스트', true, () => setDoc(doc(other, 'users', OTHER), { ...user(OTHER), isGuest: true, lastLogin: serverTimestamp() }));
await expect('프로필: 마지막 접속', true, () => setDoc(doc(me, 'users', ME), { lastLogin: serverTimestamp() }, { merge: true }));
await expect('프로필: 이름', true, () => setDoc(doc(me, 'users', ME), { displayName: '새 이름', lastLogin: serverTimestamp() }, { merge: true }));
await expect('프로필: 레이팅', true, () => updateDoc(doc(me, 'users', ME), { rating: 1016 }));
await expect('전당 등록', true, () => addDoc(collection(me, 'hallOfFame'), hof));
await expect('전당: 포켓몬 0마리', true, () => addDoc(collection(me, 'hallOfFame'), { ...hof, pokemonUsed: [] }));
await expect('순위표: 첫 기록(시간 없음)', true, () => { const { clearTime, ...first } = board; return setDoc(doc(me, 'leaderboards', `${ME}_easy_loop`), { ...first, highestWave: 20 }); });
await expect('순위표: 기록 갱신', true, () => setDoc(doc(me, 'leaderboards', `${ME}_easy_loop`), board));
await expect('업적 + AP 묶음', true, () => {
  const b = writeBatch(me);
  b.set(doc(me, 'achievements', `${ME}_gen1_10`), ach, { merge: true });
  b.set(doc(me, 'apRankings', ME), ap);
  return b.commit();
});
await expect('업적 갱신', true, () => setDoc(doc(me, 'achievements', `${ME}_gen1_10`), { ...ach, progress: 10, unlocked: true }, { merge: true }));
await expect('AP 갱신', true, () => setDoc(doc(me, 'apRankings', ME), { ...ap, totalAP: 45 }));
await expect('지갑 백업', true, () => setDoc(doc(me, 'backups', ME), backup, { merge: true }));
await expect('지갑 백업 갱신', true, () => setDoc(doc(me, 'backups', ME), { ...backup, coins: 20 }, { merge: true }));
await expect('내 업적 목록', true, () => getDocs(query(collection(me, 'achievements'), where('userId', '==', ME), limit(200))));

console.log('— 옛 판이 남긴 필드가 있는 문서');
const legacy = { legacyField: 1, another: { a: 1 } };
await setDoc(doc(admin, 'users', OLD), { ...user(OLD), email: 'a@b.c', ...legacy });
await setDoc(doc(admin, 'leaderboards', `${OLD}_easy_loop`), { ...board, userId: OLD, clearTime: null, ...legacy });
await setDoc(doc(admin, 'achievements', `${OLD}_x`), { ...ach, userId: OLD, id: 'x', ...legacy });
await setDoc(doc(admin, 'backups', OLD), { userId: OLD, cards: '{}', quiz: '{}', updatedAt: 1, ...legacy });
await setDoc(doc(admin, 'apRankings', OLD), { ...ap, userId: OLD, ...legacy });
await expect('프로필: 남은 메일 지우기', true, () => setDoc(doc(old, 'users', OLD), { email: '' }, { merge: true }));
await expect('프로필: 레이팅', true, () => updateDoc(doc(old, 'users', OLD), { rating: 984 }));
await expect('순위표: 옛 필드를 그대로 둔 갱신', true, () => setDoc(doc(old, 'leaderboards', `${OLD}_easy_loop`), { ...board, userId: OLD, ...legacy }));
await expect('업적 갱신', true, () => setDoc(doc(old, 'achievements', `${OLD}_x`), { ...ach, userId: OLD, id: 'x', progress: 9 }, { merge: true }));
await expect('옛 백업 위에 지갑 백업', true, () => setDoc(doc(old, 'backups', OLD), { ...backup, userId: OLD }, { merge: true }));
await expect('AP: 옛 필드를 걷어낸 갱신', true, () => setDoc(doc(old, 'apRankings', OLD), { ...ap, userId: OLD }));

console.log('— 모양이 다른 문서');
await expect('프로필: 모르는 필드', false, () => setDoc(doc(me, 'users', ME), { junk: 1 }, { merge: true }));
await expect('프로필: 긴 이름', false, () => setDoc(doc(me, 'users', ME), { displayName: long }, { merge: true }));
await expect('전당: 모르는 필드', false, () => addDoc(collection(me, 'hallOfFame'), { ...hof, junk: 1 }));
await expect('전당: 긴 포켓몬 이름', false, () => addDoc(collection(me, 'hallOfFame'), { ...hof, pokemonUsed: [long] }));
await expect('순위표: 모르는 필드', false, () => setDoc(doc(me, 'leaderboards', `${ME}_easy_loop`), { ...board, junk: 1 }));
await expect('업적: 모르는 필드', false, () => setDoc(doc(me, 'achievements', `${ME}_y`), { ...ach, junk: 1 }));
await expect('업적: 긴 설명', false, () => setDoc(doc(me, 'achievements', `${ME}_gen1_10`), { description: long }, { merge: true }));
await expect('AP: 모르는 필드', false, () => setDoc(doc(me, 'apRankings', ME), { ...ap, junk: 1 }));
await expect('백업: 모르는 필드', false, () => setDoc(doc(me, 'backups', ME), { ...backup, junk: 1 }, { merge: true }));

console.log('— 남의 문서');
await expect('남의 프로필', false, () => setDoc(doc(other, 'users', ME), { displayName: 'x' }, { merge: true }));
await expect('남의 순위', false, () => setDoc(doc(other, 'leaderboards', `${ME}_easy_loop`), board));
await expect('남의 업적', false, () => setDoc(doc(other, 'achievements', `${ME}_gen1_10`), { progress: 1 }, { merge: true }));
await expect('업적의 주인 바꾸기', false, () => updateDoc(doc(me, 'achievements', `${ME}_gen1_10`), { userId: OTHER }));
await expect('남의 백업', false, () => setDoc(doc(other, 'backups', ME), backup, { merge: true }));
await expect('업적 지우기', false, () => deleteDoc(doc(me, 'achievements', `${ME}_gen1_10`)));

console.log(`\n통과 ${pass} / 실패 ${fail}`);
process.exit(fail ? 1 : 0);
