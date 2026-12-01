// src/config/rtdbBudget.ts
// [FREE-TIER] Firebase Realtime Database 무료(Spark) 플랜의 **동시 연결 100개**를 나눠 쓰는 예산표.
//
// 왜 한 파일에 모으나: 예전엔 MultiplayerService 안에 MAX_ACTIVE_ROOMS(12)만 있었다.
// 12방 × 8명 = 96 + 여유 4 로 딱 맞춰 둔 값이라, RTDB를 쓰는 기능이 하나라도 더 생기면
// 그 즉시 한도를 넘는다(초과분은 연결 거부 = 신규 입장 실패). 실제로 퀴즈 속도전이
// 붙었을 때 96 + 24 = 120이 될 뻔해서 TD를 4방으로 줄이고 퀴즈에 64를 떼어 줬었다.
// 퀴즈는 별도 사이트(Pokuiz, 자체 백엔드)로 이사했으므로 100개는 다시 TD 멀티 혼자 쓴다.
// RTDB를 쓰는 기능을 새로 붙이려면 반드시 여기서 몫을 떼어 줄 것 — 예산은 한 곳에서만 쪼갠다.
//
// 초과했을 때의 증상: Firebase가 신규 연결을 거절한다. 기존 접속자는 유지되지만
// 새로 들어오려는 사람만 조용히 실패하므로 원인 추적이 어렵다 → 사전에 방 수로 막는다.

/** 무료 플랜 동시 연결 한도. */
export const RTDB_FREE_CONNECTION_LIMIT = 100;

/** TD 멀티플레이 방 1개의 최대 인원. */
export const TD_MAX_PLAYERS_PER_ROOM = 8;
/** 동시 유지 가능한 TD 멀티플레이 방 수. 12 × 8 = 96 — 남는 4개가 여유분이다. */
export const TD_MAX_ACTIVE_ROOMS = 12;

/**
 * 전 방 만석일 때 **방 안에 있는 사람** 수. 12 × 8 = 96.
 *
 * ⚠️ 이건 동시 연결의 상한이 아니라 **하한**이다. 로비(`MultiplayerLobby`)는 방 목록 조회·
 * 입장 순간에만 연결을 잡고 곧바로 반납하지만(MultiplayerService.withRtdb), 그 찰나에
 * 겹치는 사람 수는 방 수로 막히지 않는다. 즉 실제 동시 연결 ≈ (방 안 인원) + (그 순간 로비에서
 * 조회 중인 인원)이고, 방이 다 차면 남는 사람이 정확히 로비에 쌓이므로 하필 그때 초과가 난다.
 * 여유 4개는 그 찰나를 위한 몫이다 — 방 수 상한만으로 100개를 보장할 수는 없다.
 */
export const RTDB_IN_ROOM_CONNECTIONS =
  TD_MAX_ACTIVE_ROOMS * TD_MAX_PLAYERS_PER_ROOM; // 12 × 8 = 96

// 예산을 잘못 건드리면 배포 후에야 알게 되므로 개발 빌드에서 즉시 깨뜨린다.
// (로비 조회분은 여기서 셀 수 없으므로 이 검사는 '방 안 인원'만 본다 — 위 주석 참고)
if (import.meta.env.DEV && RTDB_IN_ROOM_CONNECTIONS > RTDB_FREE_CONNECTION_LIMIT) {
  throw new Error(
    `[rtdbBudget] 동시 연결 예산 초과: ${RTDB_IN_ROOM_CONNECTIONS} > ${RTDB_FREE_CONNECTION_LIMIT}. ` +
    '방 수나 인원 상한을 줄이세요.'
  );
}
