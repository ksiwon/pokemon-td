// sim/support/mocks/DatabaseService.ts
// src/services/DatabaseService 대체 mock — Firestore 접근 전부 no-op.
// 어떤 메서드를 호출해도 즉시 resolve되는 async no-op을 반환한다.

//
// 호출은 globalThis.__SIM_DB_CALLS 에 남긴다 — "AI 대전은 레이팅을 쓰지 않는다",
// "나간 사람의 레이팅이 나가는 순간 깎인다" 같은 것을 시뮬이 호출 기록으로 확인한다.
// (클라이언트마다 모듈 그래프가 달라 모듈 변수로는 모을 수 없다 → globalThis)

export interface SimDbCall { method: string; args: unknown[] }

export const databaseService: any = new Proxy({}, {
  get(_target, prop: string) {
    if (prop === 'then') return undefined; // await databaseService 방어
    return async (...args: unknown[]) => {
      const G = globalThis as any;
      (G.__SIM_DB_CALLS ??= [] as SimDbCall[]).push({ method: prop, args });
      // 테스트 전용 — globalThis.__SIM_DB_FAIL = { 메서드명: true } 로 그 호출을 실패시킨다(쓰기 실패 경로 확인).
      if (G.__SIM_DB_FAIL?.[prop]) throw new Error(`[sim] ${prop} failed (forced)`);
      return undefined;
    };
  },
});
