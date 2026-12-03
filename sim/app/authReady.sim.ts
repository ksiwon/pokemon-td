// sim/app/authReady.sim.ts
// 로그인 상태 "준비됨" 관문 테스트 — [FIX-AUTH-READY].
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/authReady.sim.ts
//
// 예전 AuthService.onAuthStateChange 는 구독 즉시 현재 값(부팅 직후 null)을 넘겨, 로그인된 유저가 새로고침하면
// App·ProtectedRoute 가 /login 으로 튕겼다. 실제 AuthService 는 시뮬에서 mock 으로 치환되므로
// 준비 상태 로직을 떼어 낸 순수 클래스(AuthReadyGate)를 직접 본다. AuthService 의 연결은:
//   생성자 — 오프라인 세션 복원 시 markReady(), Firebase 구독 실패 시 markReady(), 끝에 armTimeout(8000)
//   Firebase 첫 콜백·오프라인 진입·게스트 로그인 — notifyListeners → publish(준비됨을 먼저 세우고 통지)
//
// 고정하는 계약:
//   1) 준비 전 구독은 콜백 0회, 준비되는 순간 정확히 1회(null 또는 유저)
//   2) 준비 후 구독은 즉시 1회
//   3) 아무 응답이 없으면 시간 상한에 그때 값으로 준비됨 — 로딩 화면에 갇히지 않는다
//   4) 오프라인 세션 복원(생성자 단계 markReady)은 즉시 준비됨, 그 뒤 구독은 바로 유저를 받는다
//   5) 통지를 받는 시점에 isReady() 는 이미 true 다(순서)
import { describe, it, expect } from 'vitest';
import { AuthReadyGate, type GateTimers } from '../../src/services/authReadyGate';

type U = { uid: string } | null;

/** 손으로 돌리는 타이머 — 시간 상한 경로를 실제로 기다리지 않고 본다. */
function fakeTimers() {
  let pending: { fn: () => void; ms: number } | null = null;
  let cleared = 0;
  const timers: GateTimers = {
    set: (fn, ms) => { pending = { fn, ms }; return 1; },
    clear: () => { pending = null; cleared++; },
  };
  return {
    timers,
    fire: () => { const p = pending; pending = null; p?.fn(); },
    get pendingMs() { return pending?.ms ?? null; },
    get cleared() { return cleared; },
  };
}

describe('AuthReadyGate — 로그인 상태 준비 관문', () => {
  it('준비 전 구독은 콜백 0회, 준비되는 순간 1회 — 유저가 복원된 경우', () => {
    let current: U = null;
    const t = fakeTimers();
    const gate = new AuthReadyGate<U>(() => current, t.timers);
    gate.armTimeout(8000);

    const got: U[] = [];
    gate.subscribe((u) => got.push(u));
    expect(got).toEqual([]);               // 예전 버그: 여기서 null 이 와서 /login 으로 튕겼다
    expect(gate.isReady()).toBe(false);

    current = { uid: 'alice' };            // Firebase 복원 + getUserData 완료
    gate.publish(current);
    expect(got).toEqual([{ uid: 'alice' }]);
    expect(gate.isReady()).toBe(true);
    expect(t.pendingMs).toBeNull();        // 준비되면 시간 상한 타이머는 내려진다
    expect(t.cleared).toBe(1);
  });

  it('준비 전 구독은 콜백 0회, 준비되는 순간 1회 — 로그아웃 상태로 확정된 경우', () => {
    const gate = new AuthReadyGate<U>(() => null, fakeTimers().timers);
    const got: U[] = [];
    gate.subscribe((u) => got.push(u));
    gate.publish(null);
    expect(got).toEqual([null]);
  });

  it('준비 후 구독은 즉시 1회 받는다', () => {
    const current: U = { uid: 'bob' };
    const gate = new AuthReadyGate<U>(() => current, fakeTimers().timers);
    gate.publish(current);
    const got: U[] = [];
    gate.subscribe((u) => got.push(u));
    expect(got).toEqual([{ uid: 'bob' }]);
  });

  it('아무 응답이 없으면 시간 상한에 그때 값으로 준비됨 처리한다', async () => {
    const t = fakeTimers();
    const gate = new AuthReadyGate<U>(() => null, t.timers);
    gate.armTimeout(8000);
    expect(t.pendingMs).toBe(8000);
    let resolved = false;
    void gate.whenReady().then(() => { resolved = true; });
    const got: U[] = [];
    gate.subscribe((u) => got.push(u));

    t.fire();
    await Promise.resolve();
    expect(gate.isReady()).toBe(true);
    expect(got).toEqual([null]);
    expect(resolved).toBe(true);

    // 늦게 도착한 진짜 응답도 그대로 통지된다(로그인 화면에서 메뉴로 넘어가는 정상 경로)
    gate.publish({ uid: 'late' });
    expect(got).toEqual([null, { uid: 'late' }]);
  });

  it('오프라인 세션 복원은 즉시 준비됨 — 구독하자마자 유저를 받는다', async () => {
    const current: U = { uid: 'offline-xyz' };
    const t = fakeTimers();
    const gate = new AuthReadyGate<U>(() => current, t.timers);
    gate.markReady();                      // 생성자 단계(구독자 없음)
    gate.armTimeout(8000);                 // 이미 준비됐으면 걸지 않는다
    expect(t.pendingMs).toBeNull();
    await expect(gate.whenReady()).resolves.toBeUndefined();
    const got: U[] = [];
    gate.subscribe((u) => got.push(u));
    expect(got).toEqual([{ uid: 'offline-xyz' }]);
  });

  it('통지를 받는 순간 isReady() 는 이미 true 이고, 구독 해제한 쪽은 받지 않는다', () => {
    const gate = new AuthReadyGate<U>(() => null, fakeTimers().timers);
    const seen: boolean[] = [];
    gate.subscribe(() => seen.push(gate.isReady()));
    let gone = 0;
    const off = gate.subscribe(() => { gone++; });
    off();
    gate.publish({ uid: 'carol' });
    expect(seen).toEqual([true]);
    expect(gone).toBe(0);
  });

  it('준비 뒤 시간 상한 콜백이 늦게 깨어나도 다시 통지하지 않는다', () => {
    const t = fakeTimers();
    let fired = 0;
    const gate = new AuthReadyGate<U>(() => null, {
      set: (fn, ms) => t.timers.set(() => { fired++; fn(); }, ms),
      clear: () => { /* clear 가 안 먹은 환경을 흉내 — 타이머가 그대로 깨어난다 */ },
    });
    gate.armTimeout(8000);
    const got: U[] = [];
    gate.subscribe((u) => got.push(u));
    gate.publish({ uid: 'dave' });
    t.fire();
    expect(fired).toBe(1);
    expect(got).toEqual([{ uid: 'dave' }]);
  });
});
