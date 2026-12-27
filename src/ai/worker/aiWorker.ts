// src/ai/worker/aiWorker.ts
// AI 엔진 웹 워커 — 게임 엔진의 **두 번째 인스턴스**를 사람의 게임과 떨어진 곳에서 돌린다.
//
// 왜 워커인가: 게임 엔진(GameManager·WaveSystem·gameStore)은 싱글턴이다. 사람이 웨이브를 치르는 동안 같은
//   인스턴스로 AI의 웨이브를 돌리면 화면·구독이 AI 상태를 사람 것으로 읽는다. 워커는 자기만의 모듈 그래프를
//   가지므로 엔진이 통째로 하나 더 생긴다(시뮬의 clientKit 이 vi.resetModules 로 하는 일과 같다).
//
// 번들: vite.aiWorker.ts 플러그인이 esbuild 로 따로 묶는다. 서버·저장 모듈(Firebase·지갑·업적 등)은
//   stubs/ 의 빈 껍데기로 바뀐다 — 워커는 네트워크에 쓰지 않고, 사람의 저장소를 건드리지 않는다.
//   (예외: 포켓몬 데이터는 사람의 게임처럼 PokeAPI 에서 받는다.)

import './workerEnv';
import { createAIHost } from './host';
import { pokeAPI } from '../../api/pokeapi';
import { isLanguage } from '../../i18n/language';
import type { AIEnvelope, AIReply } from './protocol';

const ctx = self as unknown as {
  onmessage: ((ev: MessageEvent<AIEnvelope>) => void) | null;
  postMessage(msg: AIReply): void;
};

const host = createAIHost({
  async onBoot(req) {
    localStorage.setItem('language', isLanguage(req.language) ? req.language : 'ko');
    // 메인 스레드가 이미 받아 둔 스탯표·가중치 목록을 그대로 쓴다(다시 받지 않는다).
    if (req.statCache) localStorage.setItem('pokeapi_stat_cache_v2', req.statCache);
    if (req.weightedList) localStorage.setItem('pokeapi_weighted_list_v3', req.weightedList);
    (globalThis as any).__AIW_STATS_URL = req.statsUrl ?? '';
    (pokeAPI as any).restoreFromLocalStorage?.();
    await pokeAPI.preloadRarities();
  },
});

ctx.onmessage = (ev) => {
  const { id, req } = ev.data;
  host.handle(req).then(
    result => ctx.postMessage({ id, ok: true, result }),
    err => ctx.postMessage({ id, ok: false, error: err instanceof Error ? `${err.message}\n${err.stack ?? ''}` : String(err) }),
  );
};
