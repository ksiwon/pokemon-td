// src/services/aiHost.ts
// "AI를 누가 돌리는가"를 한 곳에서 정한다.
//
// AI에게는 자기 브라우저가 없다. 방 안의 사람 한 명이 대신 돌려 준다(웨이브 처리·구매·업로드).
// 예전엔 GameLayout 이 게임 시작 때 **한 번만** "내가 돌릴 사람인가"를 보고 AI를 띄웠다.
// 그 사람이 나가거나 탈락해도 다른 사람이 이어받지 않았고, 게임 도중에 생긴 AI(유저 대전에서
// 누가 나간 자리를 이어받은 AI)는 아예 띄울 기회가 없었다.
// 지금은 게임 상태가 바뀔 때마다 이 함수를 불러 **그때그때** 맞춘다.
//
// 규칙: 살아 있는 사람 중 userId 사전순 첫 번째가 돌린다.
//   BattlePhaseUI 가 AI끼리의 배틀을 누가 계산할지 정하는 규칙과 같다(둘이 다르면 한 판에
//   AI 담당이 둘로 갈린다). 방장(room.hostId)을 쓰지 않는 이유도 같다 — 탈락한 방장은
//   화면을 닫을 수 있는데, 살아 있는 사람은 반드시 화면 앞에 있다.

import type { PlayerGameState } from '../types/multiplayer';
import { aiDifficultyFromId, isAIPlayerId } from '../utils/aiSeat';
import { aiPlayerManager } from './AIPlayer';

/** 지금 AI를 돌려야 하는 사람의 userId. */
export function aiHostOf(players: PlayerGameState[]): string | null {
  const aliveHumans = players
    .filter(p => p.isAlive && !isAIPlayerId(p.userId))
    .sort((a, b) => a.userId.localeCompare(b.userId));
  // 살아 있는 사람이 없으면(전원 탈락 직후의 짧은 순간) 예전 규칙대로 첫 자리에게 맡긴다.
  return aliveHumans[0]?.userId ?? players[0]?.userId ?? null;
}

/**
 * 내가 담당이면 살아 있는 AI 자리를 전부 띄우고(이미 떠 있으면 그대로), 아니면 내려놓는다.
 * 몇 번을 불러도 결과가 같다 — 게임 상태 구독 콜백에서 매번 부르면 된다.
 */
export function syncAIHosting(
  roomId: string, players: PlayerGameState[], myUserId: string, mapId: string,
): void {
  if (aiHostOf(players) !== myUserId) {
    aiPlayerManager.stopAll();
    return;
  }
  for (const p of players) {
    if (p.isAlive && isAIPlayerId(p.userId)) {
      // 띄울 때 AI가 서버에 있는 그 자리의 상태(돈·라이프·보드)를 먼저 읽어 온다(AIPlayer.adopt).
      aiPlayerManager.startAI(roomId, p.userId, aiDifficultyFromId(p.userId), mapId);
    }
  }
}

/** 살아 있는 사람이 한 명도 없는가 — 그러면 남은 AI끼리 끝까지 겨루게 두지 않고 판을 닫는다. */
export function noHumanLeft(players: PlayerGameState[]): boolean {
  return players.length > 1 && !players.some(p => p.isAlive && !isAIPlayerId(p.userId));
}
