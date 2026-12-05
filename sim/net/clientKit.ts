// sim/net/clientKit.ts
// 클라이언트 격리 — "두 사람이 각자 브라우저를 켠 상태"를 한 프로세스 안에 만든다.
//
// 문제: multiplayerService / useGameStore / authService 는 전부 모듈 싱글턴이다.
//   그냥 두 번 쓰면 두 플레이어가 같은 스토어·같은 스로틀 맵·같은 로그인 유저를 공유한다
//   (= 검증하려는 대상인 "클라이언트 간 상태 불일치"가 원천적으로 발생할 수 없다).
// 해결: 클라이언트마다 vi.resetModules() 후 동적 import → **모듈 그래프 자체를 분리**한다.
//   공유되어야 하는 것(인메모리 RTDB, 가상 시계)만 globalThis 에 둔다(sim/net/rtdb.ts).
//
// 부작용으로 pokeAPI 싱글턴도 클라이언트마다 새로 뜨지만, 캐시는 localStorage fixture 라
// 네트워크는 여전히 0이다(bootstrap.ts).

import { vi } from 'vitest';
import type { SimUser } from '../support/mocks/AuthService';
import { installRulesGuard, setClientAuth } from './rulesEngine';
import { spawnAIEngine } from './aiEngine';
import databaseRules from '../../database.rules.json';

/**
 * [RULES-SIM] 규칙을 타지 않는 방 id — sim/multi2/wireFidelity.sim.ts 의 두 방.
 * 그 테스트는 와이어 직렬화만 보려고 **방을 만들지 않고** 보드(towerDetails)를 올린다. 실서버라면
 * "방의 멤버가 아니다"로 거절될 쓰기다(예전 규칙에서도 그렇다). 원칙은 그 테스트가 방을 시드하는 것이고,
 * 그렇게 고치면 이 목록은 비운다.
 */
const RULES_EXEMPT_ROOMS = ['roomW', 'roomW2'];

/**
 * [RULES-SIM] 테스트가 말로만 가정한 전제를 규칙 평가에 보충한다(데이터는 건드리지 않는다).
 * sim/multi2/seatReview.sim.ts [3]: "B의 탭이 닫혔다"면서 presence 를 심지 않고 A가 B의 자리를 AI에게 넘긴다.
 * 규칙은 남의 자리를 넘기려면 그 사람의 presence 가 60초 넘게 오프라인이어야 한다고 보므로(실제 호출부 두 곳도
 * presence 를 보고서야 부른다), 그 방에 B의 presence 가 없을 때에 한해 "오래전에 끊겼다"로 본다.
 * 그 테스트가 presence 를 시드하면 이 줄은 지운다.
 */
const RULES_ASSUMED = [
  { path: 'presence/room_r3/u_bob', value: { online: false, lastSeen: 0 } },
];

export interface ClientModules {
  clientId: string;
  user: SimUser;
  multiplayerService: any;
  authService: any;
  useGameStore: any;
  pvpBattleService: any;
  deriveBattleSeed: (round: number, a: string, b: string) => number;
  buildTowerDetails: (towers: any[]) => any[];
  /** 와이어 특성 → 로컬 특성. 재접속 복원 미러가 쓴다(GameLayout 과 같은 함수). */
  fromWireAbility: (a: any) => any;
  arena: typeof import('../pvp/arenaRunner');
  net: typeof import('./rtdb');
  /** AI 구동(실코드). GameLayout 이 부르는 것과 같은 함수다 — 미러가 아니라 원본. */
  aiHost: typeof import('../../src/services/aiHost');
  aiPlayerManager: { stopAll(): void };
}

export interface SpawnOptions {
  /** 편도 지연(ms). 왕복은 2배. */
  latencyMs?: number;
  /** 서버 시각 - 이 클라 시각. 페이즈 타이머 어긋남 재현용. */
  clockSkewMs?: number;
}

export function makeUser(uid: string, rating = 1000): SimUser {
  return {
    uid,
    email: `${uid}@sim.local`,
    displayName: uid,
    photoURL: '',
    rating,
    createdAt: 1_760_000_000_000,
  };
}

/**
 * 독립 모듈 그래프를 하나 띄운다.
 * ⚠ 반드시 순차 호출할 것 — globalThis 로 클라이언트 정체성을 넘기므로 동시 호출은 섞인다.
 */
export async function spawnClient(
  clientId: string,
  user: SimUser,
  opts: SpawnOptions = {},
): Promise<ClientModules> {
  const G = globalThis as any;
  // 이 브라우저의 AI 엔진(웹 워커 자리) — 별도 모듈 그래프. 클라이언트 그래프보다 **먼저** 띄운다:
  //   테스트가 spawnClient 뒤에 import 하는 모듈(rtdbDriver 등)이 이 클라이언트의 인스턴스여야 하기 때문
  //   (resetModules 는 그 뒤의 import 부터 새 그래프로 보낸다). SIM_AI=legacy 면 예전 AI로 돈다(비교용).
  const engine = process.env.SIM_AI === 'legacy' ? null : await spawnAIEngine();
  vi.resetModules();
  G.__SIM_CLIENT_ID = clientId;
  G.__SIM_CLIENT_OPTS = opts;
  G.__SIM_AUTH_USER = user;
  try {
    const net = await import('./rtdb');
    net.registerClient(clientId, opts);
    // [RULES-SIM] 이 클라이언트의 쓰기는 database.rules.json 을 탄다(인증 = 이 유저의 uid).
    //   실서버에서 permission_denied 로 막힐 쓰기가 시뮬에서 조용히 통과하지 않게 하려는 것이다.
    //   spawnClient 를 거치지 않은 쓰기(테스트가 직접 하는 seedServer·update)는 관리자 취급 — 규칙 미적용.
    //   끄려면 SIM_RULES=off.
    installRulesGuard(databaseRules as { rules: Record<string, unknown> }, {
      exemptRooms: RULES_EXEMPT_ROOMS, assumeIfMissing: RULES_ASSUMED,
    });
    setClientAuth(clientId, user.uid);

    const [msMod, authMod, storeMod, pvpMod, towerMod, arenaMod, abilMod, aiHostMod, aiMod, engineClientMod] = await Promise.all([
      import('../../src/services/MultiplayerService'),
      import('../support/mocks/AuthService'),
      import('../../src/store/gameStore'),
      import('../../src/services/PvPBattleService'),
      import('../../src/game/towerFactory'),
      import('../pvp/arenaRunner'),
      import('../../src/utils/abilities'),
      import('../../src/services/aiHost'),
      import('../../src/services/AIPlayer'),
      import('../../src/ai/engineClient'),
    ]);

    (engineClientMod as any).setAIEngineFactory(engine
      ? () => engine
      : () => { throw new Error('SIM_AI=legacy'); });

    return {
      clientId,
      user,
      multiplayerService: (msMod as any).multiplayerService,
      authService: (authMod as any).authService,
      useGameStore: (storeMod as any).useGameStore,
      pvpBattleService: (pvpMod as any).pvpBattleService,
      deriveBattleSeed: (pvpMod as any).deriveBattleSeed,
      buildTowerDetails: (towerMod as any).buildTowerDetails,
      fromWireAbility: (abilMod as any).fromWireAbility,
      arena: arenaMod as any,
      net: net as any,
      aiHost: aiHostMod as any,
      aiPlayerManager: (aiMod as any).aiPlayerManager,
    };
  } finally {
    delete G.__SIM_CLIENT_ID;
    delete G.__SIM_CLIENT_OPTS;
    delete G.__SIM_AUTH_USER;
  }
}
