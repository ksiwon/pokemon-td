// 워커 전용 — `pokemonStats.json?url`(Vite 전용 import)의 대역. 주소는 부팅 때 메인 스레드가 넘긴다
// (aiWorker.ts onBoot). fetch 가 문자열로 바꿀 때 읽도록 늦게 평가한다.
export default { toString: () => String((globalThis as any).__AIW_STATS_URL || '/') };
