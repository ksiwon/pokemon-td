// 워커 전용 껍데기 — 진행 저장은 사람의 것이다. AI 엔진은 읽기만 기본값으로 하고 아무것도 쓰지 않는다.
const zero = new Proxy({} as Record<string, number>, { get: () => 0 });
const data = { settings: { gameSpeed: 1 }, stats: zero, achievements: [] as unknown[] };
export const saveService = {
  load: () => data,
  save: () => {},
  updateStats: () => {},
  updateAchievement: () => {},
};
