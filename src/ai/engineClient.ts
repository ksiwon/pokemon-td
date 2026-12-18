// src/ai/engineClient.ts
// 메인 스레드에서 AI 엔진에 요청을 보내는 창구.
//   · 브라우저: 웹 워커(src/ai/worker/aiWorker.ts) — 게임 엔진의 두 번째 인스턴스가 거기서 돈다.
//   · 시뮬(Node): 워커가 없다. 시뮬이 setAIEngineFactory 로 '같은 프로세스·별도 모듈 그래프' 호스트를 넣는다
//     (sim/net/clientKit). 같은 모듈 그래프에서 돌리면 사람 쪽 스토어를 AI가 덮어쓴다.
//
// 페이지에 엔진은 하나다(AI가 여럿이어도 한 워커가 좌석을 번갈아 돌린다).

import aiWorkerUrl from 'virtual:ai-worker-url';
import pokemonStatsUrl from '../data/pokemonStats.json?url';
import type { AIEnvelope, AIReply, AIRequest, AIResponse } from './worker/protocol';

export interface AIEngineClient {
  request<R extends AIRequest>(req: R): Promise<AIResponse<R['kind']>>;
  dispose(): void;
}

/** 쿠키·저장소를 막은 브라우저는 localStorage 를 읽기만 해도 throw — 그땐 없는 셈 치고 워커가 직접 받게 둔다. */
function readStorage(key: string): string | null {
  try { return localStorage.getItem(key); } catch { return null; }
}

class WorkerClient implements AIEngineClient {
  private worker: Worker;
  private seq = 0;
  private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
  private booted: Promise<unknown>;
  private dead: Error | null = null;

  constructor() {
    this.worker = new Worker(aiWorkerUrl, { type: 'module', name: 'ai-engine' });
    this.worker.onmessage = (ev: MessageEvent<AIReply>) => {
      const p = this.pending.get(ev.data.id);
      if (!p) return;
      this.pending.delete(ev.data.id);
      if (ev.data.ok) p.resolve(ev.data.result);
      else p.reject(new Error(ev.data.error ?? 'ai-engine error'));
    };
    this.worker.onerror = (ev) => {
      // 스크립트를 못 받았거나(오프라인·배포 교체) 평가 중에 죽었다 — 기다리던 요청을 전부 실패시킨다.
      this.fail(new Error(`ai-engine worker failed: ${ev.message || 'load error'}`));
    };
    // 응답을 되살리지 못했다(구조화 복제 실패) — 어느 요청의 답인지 알 수 없으니 기다리던 요청을 전부 실패시킨다.
    this.worker.onmessageerror = () => {
      this.fail(new Error('ai-engine worker reply could not be deserialized'));
    };
    // 메인 스레드가 이미 받아 둔 스탯표·가중치 목록을 넘겨, 워커가 다시 받지 않게 한다.
    this.booted = this.send({
      kind: 'boot',
      language: readStorage('language') ?? 'ko',
      statCache: readStorage('pokeapi_stat_cache_v2'),
      weightedList: readStorage('pokeapi_weighted_list_v3'),
      statsUrl: new URL(pokemonStatsUrl, location.href).href,
    });
  }

  private send(req: AIRequest): Promise<unknown> {
    if (this.dead) return Promise.reject(this.dead);
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      try {
        this.worker.postMessage({ id, req } satisfies AIEnvelope);
      } catch (e) {
        // 복제할 수 없는 값이 섞였다 — 이 요청만 실패시키고 대기 목록에서 뺀다(엔진은 멀쩡하다).
        this.pending.delete(id);
        reject(e instanceof Error ? e : new Error(String(e)));
      }
    });
  }

  private fail(err: Error): void {
    this.dead = err;
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }

  async request<R extends AIRequest>(req: R): Promise<AIResponse<R['kind']>> {
    await this.booted;
    return this.send(req) as Promise<AIResponse<R['kind']>>;
  }

  dispose(): void {
    this.worker.terminate();
    const err = new Error('ai-engine disposed');
    for (const p of this.pending.values()) p.reject(err);
    this.pending.clear();
  }
}

type Factory = () => AIEngineClient;
let factory: Factory | null = null;
let current: AIEngineClient | null = null;

/** 시뮬 전용 — 워커 대신 쓸 엔진을 넣는다. */
export function setAIEngineFactory(f: Factory | null): void {
  factory = f;
  current?.dispose();
  current = null;
}

/** 페이지의 AI 엔진(없으면 만든다). 워커를 못 만드는 환경이면 throw — 호출부가 옛 AI로 물러선다. */
export function getAIEngine(): AIEngineClient {
  if (current) return current;
  if (factory) current = factory();
  else if (typeof Worker !== 'undefined') current = new WorkerClient();
  else throw new Error('no AI engine available (no Worker)');
  return current;
}

/** 이미 떠 있는 엔진(없으면 null) — 정리할 때 엔진을 새로 띄우지 않으려고. */
export function peekAIEngine(): AIEngineClient | null { return current; }

/** 엔진이 죽었을 때 다음 판에 새로 만들게 버린다. */
export function resetAIEngine(): void {
  current?.dispose();
  current = null;
}
