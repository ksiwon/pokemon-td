// src/ai/worker/workerEnv.ts
// 워커 전역 준비 — 게임 코드가 브라우저 전제로 쓰는 것(localStorage·alert)을 메모리판으로 깐다.
// ⚠ aiWorker.ts 의 **첫 import** 여야 한다. 스토어·pokeapi 모듈이 평가되면서 바로 localStorage 를 읽는다.
//   워커의 저장소는 메모리뿐이라, AI가 무엇을 써도 사람의 저장(진행·지갑·업적)에 닿지 않는다.

class MemoryStorage {
  private map = new Map<string, string>();
  get length() { return this.map.size; }
  clear() { this.map.clear(); }
  getItem(k: string) { return this.map.has(k) ? this.map.get(k)! : null; }
  key(i: number) { return Array.from(this.map.keys())[i] ?? null; }
  removeItem(k: string) { this.map.delete(k); }
  setItem(k: string, v: string) { this.map.set(k, String(v)); }
}

const g = globalThis as any;
if (typeof g.localStorage === 'undefined') g.localStorage = new MemoryStorage();
if (typeof g.alert === 'undefined') g.alert = () => {};

export {};
