// src/services/ratedLedger.ts
// 레이팅이 걸린 판(유저 대전)의 '미정산 장부' — 이 기기(localStorage)에 남긴다.
//
// 왜 필요한가
//   레이팅(Firestore users 문서)은 **본인만** 쓸 수 있다. 그래서 정산은 언제나 본인 클라이언트가
//   한다 — 결과 화면을 닫을 때, 또는 "나가기"를 누를 때. 그런데 탭을 닫거나 네트워크가 끊겨
//   사라진 사람은 그 순간이 오지 않는다. 남은 사람들이 그 자리를 AI에게 넘기고 판을 끝내도,
//   사라진 사람의 레이팅은 아무도 깎을 수 없었다 — "나가기"보다 탭 닫기가 이득이었다.
//
// 어떻게 푸는가
//   게임 상태가 올 때마다 **이 판에서 내 레이팅을 계산하는 데 필요한 것만** 여기 적어 둔다:
//   사람 명단과 시작 레이팅, 지금까지의 탈락 순서. ELO 는 그 둘만의 함수다
//   (MultiplayerService.computeRatingChanges). 정산이 끝나면 지운다.
//   남아 있다 = 아직 정산하지 못한 판이 있다. 다음에 유저 대전 로비에 들어올 때
//   (MultiplayerService.settleAbandonedMatch) 서버에 그 판이 남아 있으면 서버 값으로,
//   이미 지워졌으면 이 장부만으로 계산해 반영한다 — "마지막으로 본 탈락 순서 뒤에 내가 빠졌다".
//
// 한계(알고 쓰는 것)
//   · 기기 단위다. 다른 기기·브라우저로 다시 들어오면 장부가 없다(저장소를 지워도 같다).
//     서버에 남기려면 규칙 변경이 필요하다 — 본인이 아닌 사람이 쓸 수 있는 유저별 경로가 없다.
//   · 장부만으로 계산할 때는 내가 사라진 뒤 90초(인수 유예) 사이의 탈락은 반영되지 않는다.

export interface RatedLedger {
  roomId: string;
  uid: string;
  /** 이 판의 사람들과 **시작 시점** 레이팅(AI 제외). */
  humans: Array<{ userId: string; rating: number }>;
  /** 마지막으로 본 탈락 순서(먼저 빠진 사람이 앞). */
  rankings: string[];
  updatedAt: number;
}

const key = (uid: string) => `ptd-rated-ledger-v1:${uid}`;

export function readRatedLedger(uid: string): RatedLedger | null {
  try {
    const raw = localStorage.getItem(key(uid));
    if (!raw) return null;
    const l = JSON.parse(raw) as RatedLedger;
    if (!l || l.uid !== uid || !l.roomId || !Array.isArray(l.humans) || !Array.isArray(l.rankings)) return null;
    return l;
  } catch {
    return null;
  }
}

export function writeRatedLedger(ledger: RatedLedger): void {
  try { localStorage.setItem(key(ledger.uid), JSON.stringify(ledger)); } catch { /* 저장 실패 — 장부 없이 간다 */ }
}

/** roomId 를 주면 그 판의 장부일 때만 지운다(다른 판 것을 실수로 지우지 않게). */
export function clearRatedLedger(uid: string, roomId?: string): void {
  try {
    if (roomId) {
      const cur = readRatedLedger(uid);
      if (cur && cur.roomId !== roomId) return;
    }
    localStorage.removeItem(key(uid));
  } catch { /* ignore */ }
}
