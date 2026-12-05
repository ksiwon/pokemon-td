// sim/support/mocks/aiWorkerUrl.ts
// 'virtual:ai-worker-url'(vite.aiWorker.ts 가 만드는 가상 모듈) 자리. 시뮬에는 워커가 없다 —
// sim/net/aiEngine.ts 가 setAIEngineFactory 로 같은 프로세스 엔진을 넣으므로 이 주소는 쓰이지 않는다.
export default 'about:blank#ai-worker-sim';
