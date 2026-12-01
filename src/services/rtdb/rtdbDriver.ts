// src/services/rtdb/rtdbDriver.ts
// ──────────────────────────────────────────────────────────────────
// Realtime Database 함수의 **갈아 끼우는 자리**.
//
// 왜 있나: 멀티플레이가 둘로 갈렸다.
//   · 유저 대전(PvP) — 지금까지처럼 Firebase RTDB 로 사람끼리 붙는다.
//   · AI 대전(PvE)   — 나 혼자 + AI 봇. 서버가 필요 없다.
// AI 대전을 위해 MultiplayerService(방·페이즈·트랜잭션 1,700줄)를 한 벌 더 만들면 두 벌이
// 반드시 어긋난다. 그래서 서비스는 그대로 두고 **그 밑의 저장소만** 바꾼다:
// 로컬 모드에서는 같은 함수 호출이 브라우저 안 인메모리 RTDB(memoryRtdb.ts)로 간다.
// 그 구현은 2인 프로토콜 시뮬이 실코드를 돌릴 때 쓰는 바로 그 파일이다.
//
// 결과: AI 대전은 Firebase 연결 0 · 읽기 0 · 쓰기 0 이고, 오프라인 모드에서도 된다.
// 무료 플랜의 동시 연결 100개는 전부 사람끼리 하는 판에 남는다.
//
// 규칙: `firebase/database` 를 직접 import 하는 곳은 config/firebase.ts(연결 관리)와 이 파일뿐이다.
//       서비스 코드는 여기서 가져온다 — 직접 import 하면 로컬 모드에서도 진짜 서버로 나간다.

import * as real from 'firebase/database';

type Backend = typeof real;

let local: Backend | null = null;
let localActive = false;

/** 계측 — "AI 대전이 진짜 서버를 한 번도 안 건드렸다"를 시뮬·브라우저 점검이 수치로 확인한다. */
const stats = { realCalls: 0, localCalls: 0, blockedStale: 0 };
export function rtdbDriverStats(): { realCalls: number; localCalls: number; blockedStale: number } { return { ...stats }; }
export function resetRtdbDriverStats(): void { stats.realCalls = 0; stats.localCalls = 0; stats.blockedStale = 0; }

/** AI 대전 방 id 의 앞머리(인메모리 push 키). 진짜 RTDB push 키와 모양이 달라 구분된다. */
const LOCAL_ROOM_PREFIX = '-LOCAL';
const LOCAL_ROOM_RE = /-LOCAL\d{12}/;

/** 그 방 id 가 AI 대전(로컬) 방의 것인가. */
export const isLocalRoomId = (roomId: string | null | undefined): boolean =>
  !!roomId && LOCAL_ROOM_RE.test(roomId);

/** 지금 로컬(인메모리) 저장소를 쓰는 중인가. */
export function isLocalRtdb(): boolean { return localActive; }

/**
 * 로컬 모드로 들어간다. 매번 **빈 세계**에서 시작한다(이전 AI 대전의 방이 남아 있지 않게).
 * 인메모리 구현은 여기서 처음 받는다 — AI 대전을 안 하는 사람의 번들에는 들어가지 않는다.
 */
export async function enterLocalRtdb(): Promise<void> {
  if (!local) local = (await import('./memoryRtdb')) as unknown as Backend;
  const mem = local as unknown as typeof import('./memoryRtdb');
  mem.resetWorld();
  // 지연 0 — 한 기기 안에서 도는데 왕복 지연을 흉내 낼 이유가 없다.
  mem.registerClient(mem.myClientId(), { latencyMs: 0 });
  mem.setPushPrefix(LOCAL_ROOM_PREFIX);
  // 판마다 다른 방 id — 세계를 비우면 일련번호도 0으로 돌아가 매번 같은 id 가 나온다.
  // 같은 id 면 앞 판에서 늦게 깨어난 쓰기가 새 판의 같은 경로에 그대로 들어간다.
  localMatchSeq += 1;
  mem.setPushSeq(localMatchSeq * 1000);
  localActive = true;
}

/** 이 페이지에서 연 AI 대전의 수(방 id 를 판마다 다르게 하는 데 쓴다). */
let localMatchSeq = 0;

/** 로컬 모드에서 나온다. 세계를 비워 메모리를 돌려준다. 멱등. */
export function exitLocalRtdb(): void {
  if (!localActive) return;
  localActive = false;
  (local as unknown as typeof import('./memoryRtdb') | null)?.resetWorld();
}

function api(): Backend {
  if (localActive && local) { stats.localCalls++; return local; }
  stats.realCalls++;
  return real;
}

/**
 * AI 대전이 끝난 **뒤에** 도착한 지각생을 막는다.
 * AI는 타이머로 움직인다(구매 대기·웨이브 처리·3초 스로틀 업로드). 판을 나가는 순간 저장소는
 * 진짜 RTDB로 돌아오는데, 그때까지 남아 있던 타이머가 깨어나 "로컬 방" 경로에 쓰려고 하면
 * 그 요청이 **진짜 서버로** 나간다(연결 하나를 열고, 있지도 않은 방을 조회한다).
 * 타이머를 전부 추적해 끄는 대신, 길목 하나(ref)에서 로컬 방 경로를 거절한다.
 */
function guardStaleLocal(path: unknown): void {
  if (!localActive && typeof path === 'string' && LOCAL_ROOM_RE.test(path)) {
    stats.blockedStale++;
    throw new Error('[rtdbDriver] AI 대전이 끝난 뒤의 쓰기/읽기 — 무시합니다: ' + path);
  }
}

// 아래는 전부 "지금 모드의 구현으로 넘긴다"뿐이다. 타입은 진짜 SDK 것을 그대로 쓴다 —
// 인메모리 구현은 같은 모양을 흉내 낸 것이라 호출부가 구분할 필요가 없다.
/* eslint-disable @typescript-eslint/no-explicit-any */
const pass = <K extends keyof Backend>(name: K): Backend[K] =>
  ((...args: any[]) => (api()[name] as any)(...args)) as Backend[K];

export const ref: Backend['ref'] = ((db: any, path?: string) => {
  guardStaleLocal(path);
  return (api().ref as any)(db, path);
}) as Backend['ref'];
export const set = pass('set');
export const update = pass('update');
export const remove = pass('remove');
export const get = pass('get');
export const push = pass('push');
export const onValue = pass('onValue');
export const runTransaction = pass('runTransaction');
export const query = pass('query');
export const orderByChild = pass('orderByChild');
export const equalTo = pass('equalTo');
export const startAt = pass('startAt');
export const endAt = pass('endAt');
