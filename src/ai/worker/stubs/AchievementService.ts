// 워커 전용 껍데기 — AI는 업적을 얻지 않는다(사람의 업적 저장소와 섞이면 안 된다).
const noop = () => {};
export const achievementService = new Proxy({} as Record<string, () => void>, { get: () => noop });
