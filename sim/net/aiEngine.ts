// sim/net/aiEngine.ts
// 시뮬용 AI 엔진 — 브라우저의 웹 워커 자리에 '같은 프로세스·별도 모듈 그래프' 호스트를 띄운다.
//
// 워커와 같아야 하는 것:
//   · 모듈 그래프 분리 — 엔진이 전역 스토어를 쓴다. 사람 클라이언트와 같은 그래프면 사람의 게임을 덮는다.
//   · 직렬화 — 요청·응답을 structuredClone 으로 건넨다(postMessage 와 같다: 함수·순환 참조가 섞이면 여기서 깨진다).
//   · 멀티 규칙 — 워커의 MultiplayerService 껍데기는 늘 방 안이다(알바 꺼짐). 여기서는 진짜 모듈의 방 id 를 채운다.
// 다른 것: 워커는 실제 타이머, 여기는 vitest 가짜 타이머. 엔진은 게임 시간으로 돌기 때문에 기다릴 타이머가 없다.

import { vi } from 'vitest';
import type { AIEngineClient } from '../../src/ai/engineClient';
import type { AIRequest } from '../../src/ai/worker/protocol';

/** 새 엔진 그래프를 띄운다. ⚠ spawnClient 처럼 순차 호출할 것(vi.resetModules). */
export async function spawnAIEngine(): Promise<AIEngineClient> {
  vi.resetModules();
  const [hostMod, msMod] = await Promise.all([
    import('../../src/ai/worker/host'),
    import('../../src/services/MultiplayerService'),
  ]);
  (msMod as any).multiplayerService.currentRoomId = 'ai-engine';
  const host = hostMod.createAIHost();
  let disposed = false;
  return {
    async request(req: AIRequest) {
      if (disposed) throw new Error('ai-engine disposed');
      const res = await host.handle(structuredClone(req));
      return structuredClone(res) as any;
    },
    dispose() { disposed = true; },
  };
}
