// src/ai/worker/host.ts
// AI 엔진 호스트 — 요청을 받아 판(matchKey)별 SeatEngine 에 넘긴다.
// 웹 워커(aiWorker.ts)와 시뮬의 같은 프로세스 실행(engineClient.InProcessClient)이 이 함수 하나를 공유한다.

import { SeatEngine } from '../engine/seatEngine';
import { AI_PROFILES, personaForSeat } from '../profiles';
import type { AdvanceFn } from '../engine/waveRunner';
import type { AIRequest } from './protocol';

export interface AIHost {
  handle(req: AIRequest): Promise<unknown>;
}

export function createAIHost(opts?: { advance?: AdvanceFn; onBoot?: (req: Extract<AIRequest, { kind: 'boot' }>) => Promise<void> }): AIHost {
  const engines = new Map<string, { engine: SeatEngine; ready: Promise<void> }>();

  const engineOf = async (matchKey: string): Promise<SeatEngine> => {
    const e = engines.get(matchKey);
    if (!e) throw new Error(`[AIHost] no match ${matchKey}`);
    await e.ready;
    return e.engine;
  };

  return {
    async handle(req) {
      switch (req.kind) {
        case 'boot':
          await opts?.onBoot?.(req);
          return { ok: true };
        case 'open': {
          if (!engines.has(req.matchKey)) {
            // 한 번에 한 판만 돈다(엔진이 전역 스토어를 쓴다). 앞 판은 버린다.
            engines.clear();
            const engine = new SeatEngine(req.mapId, { advance: opts?.advance });
            engines.set(req.matchKey, { engine, ready: engine.init() });
          }
          await engines.get(req.matchKey)!.ready;
          return { ok: true };
        }
        case 'addSeat': {
          const engine = await engineOf(req.matchKey);
          await engine.addSeat(req.seatId, AI_PROFILES[req.difficulty] ?? AI_PROFILES.medium, personaForSeat(req.seatId), req.adopt);
          return { ok: true };
        }
        case 'removeSeat': {
          const e = engines.get(req.matchKey);
          e?.engine.removeSeat(req.seatId);
          return { ok: true };
        }
        case 'prepare':
          return (await engineOf(req.matchKey)).prepare(req.seatId, req.round);
        case 'playWave':
          return (await engineOf(req.matchKey)).playWave(req.seatId, req.round);
        case 'reward':
          return (await engineOf(req.matchKey)).applyReward(req.seatId, req.gold, req.lives);
        case 'formation':
          return (await engineOf(req.matchKey)).formation(req.seatId, req.oppTeam, req.mySide, req.seed);
        case 'close':
          engines.delete(req.matchKey);
          return { ok: true };
      }
    },
  };
}
