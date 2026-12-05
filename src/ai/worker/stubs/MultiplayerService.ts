// 워커 전용 껍데기 — 게임 코드가 멀티 규칙(알바 없음·라이프 0에서 게임오버 대신 탈락 처리)을 쓰도록
// '방 안에 있다'고만 답한다. 실제 서버 쓰기는 메인 스레드의 AIPlayer 가 한다.
export const multiplayerService = { getCurrentRoomId: () => 'ai-worker' };
