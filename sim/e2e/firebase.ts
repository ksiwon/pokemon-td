// src/config/firebase 대체(에뮬레이터용). 클라이언트마다 앱을 하나씩 만들어 그 사람의 uid 로 붙는다.
// databaseURL 은 가짜 프로젝트(demo-)이고 연결은 127.0.0.1 로만 간다 — 실서비스에 닿을 길이 없다.
import { initializeApp } from 'firebase/app';
import { getDatabase, connectDatabaseEmulator, onValue, onDisconnect, ref, set, serverTimestamp } from 'firebase/database';

const G = globalThis as any;
const uid: string = G.__SIM_AUTH_USER?.uid ?? 'nobody';
const app = initializeApp(
  { projectId: 'demo-rulecheck', databaseURL: 'https://demo-rulecheck-default-rtdb.firebaseio.com' },
  `e2e_${uid}_${(G.__E2E_SEQ = (G.__E2E_SEQ ?? 0) + 1)}`,
);
export const auth: any = undefined, db: any = undefined, googleProvider: any = undefined;
export const rtdb = getDatabase(app);
connectDatabaseEmulator(rtdb, '127.0.0.1', Number(process.env.RULES_DB_PORT || 9900), {
  mockUserToken: uid === 'owner' ? 'owner' : { sub: uid, user_id: uid },
});

export const initRtdbListeners = (): void => {};
export const releaseRtdbConnection = (): void => {};   // 시험하는 동안에는 끊지 않는다
export const isRtdbReleased = () => false;
export const isRtdbConnected = () => true;
export const awaitRtdbConnected = async () => true;
export const onRtdbConnected = (cb: (v: boolean) => void) => { cb(true); return () => {}; };
export const getServerTimeOffset = () => 0;
export const serverNow = () => Date.now();
export function registerPresence(p: string, on: any = { online: true }, off: any = { online: false, lastSeen: serverTimestamp() }): () => void {
  const r = ref(rtdb, p);
  const stop = onValue(ref(rtdb, '.info/connected'), async s => {
    if (s.val() !== true) return;
    await onDisconnect(r).set(off).catch(() => {}); await set(r, on).catch(() => {});
  });
  return () => { stop(); set(r, off).catch(() => {}); onDisconnect(r).cancel().catch(() => {}); };
}
