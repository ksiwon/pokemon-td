// src/services/aiHost.ts
// "방 안의 일을 누가 맡는가"를 한 곳에서 정한다 — AI 구동, AI끼리의 배틀 계산, 끊긴 사람 정리.
//
// AI에게는 자기 브라우저가 없다. 방 안의 사람 한 명이 대신 돌려 준다(웨이브 처리·구매·업로드).
// 예전엔 GameLayout 이 게임 시작 때 **한 번만** "내가 돌릴 사람인가"를 보고 AI를 띄웠다.
// 그 사람이 나가거나 탈락해도 다른 사람이 이어받지 않았고, 게임 도중에 생긴 AI(유저 대전에서
// 누가 나간 자리를 이어받은 AI)는 아예 띄울 기회가 없었다.
// 지금은 게임 상태가 바뀔 때마다 이 함수를 불러 **그때그때** 맞춘다.
//
// 규칙: **살아 있고, 접속해 있는** 사람 중 userId 사전순 첫 번째가 맡는다.
//   · 방장(room.hostId)을 쓰지 않는 이유 — 탈락한 방장은 화면을 닫을 수 있는데, 살아 있는 사람은
//     보통 화면 앞에 있다.
//   · '접속해 있는'이 붙은 이유 — 탭을 닫거나 네트워크가 끊긴 사람도 게임 상태에서는 살아 있다
//     (90초 뒤에 정리된다). 그 사람이 사전순 첫 번째면 예전 규칙으로는 **아무도 맡지 않았다**:
//     AI가 멈추고, 끊긴 사람을 정리할 심판도 그 사람 자신이라 영영 정리되지 않았다(2인전이면 절반 확률).
//     접속 여부는 presence 로 본다(notePresence).
//   · GameLayout(AI 구동·심판)과 BattlePhaseUI(AI끼리의 배틀 계산)가 같은 함수를 쓴다. 둘이 다르면
//     한 판에 담당이 둘로 갈린다.

import type { MultiplayerGameState, PlayerGameState } from '../types/multiplayer';
import { aiDifficultyFromId, isAIPlayerId, AWAY_MS, FORFEIT_MS } from '../utils/aiSeat';
import { aiPlayerManager } from './AIPlayer';

// 유예 시간은 utils/aiSeat.ts 에 있다(MultiplayerService 도 쓰는데, 여기서 가져가면 import 가 돈다).
export { AWAY_MS, FORFEIT_MS };
/** 몰수를 시도했는데 그 자리가 여전히 살아 있으면(쓰기 실패 등) 이만큼 뒤에 다시 시도한다. */
const FORFEIT_RETRY_MS = 20_000;

/** 살아 있는 사람이 오프라인이 된 시각. 온라인으로 돌아오거나 탈락하면 지운다. */
const offlineSince = new Map<string, number>();

/** 새 판을 시작할 때(게임 화면이 뜰 때) 앞 판의 기록을 비운다. */
export function resetPresenceTracking(): void { offlineSince.clear(); }

/** presence 가 바뀌거나 게임 상태가 올 때마다 부른다. */
export function notePresence(
  players: PlayerGameState[],
  presence: Record<string, { online?: boolean } | undefined>,
  now: number = Date.now(),
): void {
  for (const p of players) {
    const online = presence[p.userId]?.online;
    if (online === false && p.isAlive && !isAIPlayerId(p.userId)) {
      if (!offlineSince.has(p.userId)) offlineSince.set(p.userId, now);
    } else {
      offlineSince.delete(p.userId);
    }
  }
}

/** 그 사람이 지금 '자리에 없는가'(AWAY_MS 이상 연속 오프라인). */
export function isAway(userId: string, now: number = Date.now()): boolean {
  const since = offlineSince.get(userId);
  return since !== undefined && now - since >= AWAY_MS;
}

/** 지금 방의 일을 맡아야 하는 사람의 userId. */
export function aiHostOf(players: PlayerGameState[], now: number = Date.now()): string | null {
  const aliveHumans = players
    .filter(p => p.isAlive && !isAIPlayerId(p.userId))
    .sort((a, b) => a.userId.localeCompare(b.userId));
  const present = aliveHumans.filter(p => !isAway(p.userId, now));
  // 접속한 사람이 없으면(전원 끊김) 예전 규칙대로 사전순 첫 사람,
  // 살아 있는 사람조차 없으면(전원 탈락 직후의 짧은 순간) 첫 자리에게 맡긴다.
  return present[0]?.userId ?? aliveHumans[0]?.userId ?? players[0]?.userId ?? null;
}

/**
 * 내가 담당이면 살아 있는 AI 자리를 전부 띄우고(이미 떠 있으면 그대로), 아니면 내려놓는다.
 * 몇 번을 불러도 결과가 같다 — 게임 상태·presence 가 바뀔 때마다 부르면 된다.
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

/**
 * 내가 심판일 때, 지금 AI에게 넘겨야 할 자리(FORFEIT_MS 넘게 끊긴 사람)들.
 * 심판 = 담당과 같은 사람(aiHostOf). 내가 탈락했으면 심판을 보지 않는다.
 * 돌려준 사람은 '끊긴 시각'을 뒤로 당겨 둔다 — 게임 상태가 올 때마다 같은 사람을 다시 넘기려 들지 않되,
 * 넘기는 쓰기가 실패해 그 자리가 여전히 살아 있으면 FORFEIT_RETRY_MS 뒤에 다시 시도하게.
 * (예전엔 기록을 지워서, 한 번 실패하면 90초를 처음부터 다시 셌다.)
 */
export function takeForfeits(players: PlayerGameState[], myUserId: string, now: number = Date.now()): string[] {
  const me = players.find(p => p.userId === myUserId);
  if (!me || !me.isAlive) return [];
  if (aiHostOf(players, now) !== myUserId) return [];
  const out: string[] = [];
  for (const p of players) {
    if (!p.isAlive || p.userId === myUserId || isAIPlayerId(p.userId)) continue;
    const since = offlineSince.get(p.userId);
    if (since !== undefined && now - since >= FORFEIT_MS) {
      offlineSince.set(p.userId, now - FORFEIT_MS + FORFEIT_RETRY_MS);
      out.push(p.userId);
    }
  }
  return out;
}

/** 살아 있는 사람이 한 명도 없는가 — 그러면 남은 AI끼리 끝까지 겨루게 두지 않고 판을 닫는다. */
export function noHumanLeft(players: PlayerGameState[]): boolean {
  return players.length > 1 && !players.some(p => p.isAlive && !isAIPlayerId(p.userId));
}

/**
 * 이번 라운드 매치 중 **결과가 없고, 직접 치를 사람이 없는** 것.
 *
 * 사람이 낀 매치는 그 사람의 화면(TFTBattleArena)이 치르고 결과를 올린다. 그런데 배틀 도중에
 * 사람이 나가면(자리는 AI가 이어받는다) 상대가 AI인 매치는 치를 화면이 없다 — 예전엔 90초
 * 교착 타임아웃까지 모두가 기다렸다. 담당이 이 목록을 바로 계산해 올린다.
 *
 * AI끼리의 매치는 배틀이 시작될 때 담당이 한 번 계산한다(BattlePhaseUI.executeBattles).
 * 그 담당이 계산 전에 나가 버린 경우를 위해, `includeAiPairs` 로 그것까지 받아 올 수 있다.
 */
export function orphanMatches(
  gs: Pick<MultiplayerGameState, 'players' | 'roundMatchups' | 'battleResults' | 'currentRound'>,
  includeAiPairs = false,
): Array<{ player1Id: string; player2Id: string }> {
  const matches = gs.roundMatchups?.matches ?? [];
  const results = gs.battleResults ?? [];
  const byId = new Map(gs.players.map(p => [p.userId, p] as const));
  const liveHuman = (id: string) => !isAIPlayerId(id) && !!byId.get(id)?.isAlive;
  return matches.filter(m => {
    const done = results.some(r => r.roundNumber === gs.currentRound
      && ((r.player1Id === m.player1Id && r.player2Id === m.player2Id)
        || (r.player1Id === m.player2Id && r.player2Id === m.player1Id)));
    if (done) return false;
    if (liveHuman(m.player1Id) || liveHuman(m.player2Id)) return false;
    if (!includeAiPairs && isAIPlayerId(m.player1Id) && isAIPlayerId(m.player2Id)) return false;
    return true;
  });
}
