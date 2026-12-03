// src/services/authReadyGate.ts
// [FIX-AUTH-READY] 로그인 상태의 "준비됨" 관문 — AuthService 가 쓰는 순수 클래스(Firebase 무관, 시뮬로 테스트).
//
// 왜 필요한가: 예전 onAuthStateChange 는 구독 즉시 현재 값(부팅 직후엔 null)을 넘겼다.
//   Firebase 가 세션을 복원하고 getUserData(최대 5초)가 끝나야 유저가 채워지는데, App·ProtectedRoute 는
//   첫 콜백을 "확인 끝"으로 받아 /login 으로 보냈다 → 로그인된 유저가 새로고침하면 로그인 화면이 번쩍이고
//   있던 화면을 잃었다. 그래서 "처음 상태가 정해지기 전"에는 콜백을 보내지 않고, 정해지는 순간 한 번 보낸다.

export type AuthListener<T> = (value: T) => void;

/** 타이머 주입용(테스트가 가짜 타이머를 넣는다). */
export interface GateTimers {
  set: (fn: () => void, ms: number) => unknown;
  clear: (handle: unknown) => void;
}

const realTimers: GateTimers = {
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export class AuthReadyGate<T> {
  private ready = false;
  private listeners: AuthListener<T>[] = [];
  private waiters: (() => void)[] = [];
  private timer: unknown = null;

  /**
   * @param getCurrent 지금의 값(준비 후 구독자에게, 타임아웃 때 통지에 쓴다)
   * @param timers 테스트용 타이머 주입
   */
  constructor(private readonly getCurrent: () => T, private readonly timers: GateTimers = realTimers) {}

  /**
   * 안전장치: ms 안에 준비되지 않으면 그때의 값으로 준비됨 처리한다
   * — Firebase 가 끝내 응답하지 않아도 로딩 화면에 영영 갇히지 않게.
   */
  armTimeout(ms: number): void {
    if (this.ready || this.timer !== null) return;
    this.timer = this.timers.set(() => {
      this.timer = null;
      if (!this.ready) this.publish(this.getCurrent());
    }, ms);
  }

  isReady(): boolean {
    return this.ready;
  }

  whenReady(): Promise<void> {
    if (this.ready) return Promise.resolve();
    return new Promise<void>((resolve) => { this.waiters.push(resolve); });
  }

  /**
   * 준비 후면 지금 값을 바로 한 번 준다. 준비 전이면 등록만 — 준비되는 순간 publish 가 한 번 부른다.
   */
  subscribe(cb: AuthListener<T>): () => void {
    this.listeners.push(cb);
    if (this.ready) cb(this.getCurrent());
    return () => {
      this.listeners = this.listeners.filter((l) => l !== cb);
    };
  }

  /**
   * 값 통지. **준비됨을 먼저 세운 뒤** 통지한다 — 통지를 받은 쪽이 곧바로 구독하거나 isReady() 를 읽어도
   * "아직 준비 전"으로 보이지 않게(순서가 바뀌면 같은 오판정이 다시 생긴다).
   */
  publish(value: T): void {
    this.markReady();
    // 통지 중 구독 해제가 일어나도 순회가 꼬이지 않게 복사본으로 돈다.
    for (const l of [...this.listeners]) l(value);
  }

  /** 통지 없이 준비됨으로만 바꾼다(구독자가 아직 없을 생성자 단계용). */
  markReady(): void {
    if (this.ready) return;
    this.ready = true;
    if (this.timer !== null) {
      this.timers.clear(this.timer);
      this.timer = null;
    }
    const ws = this.waiters;
    this.waiters = [];
    ws.forEach((w) => w());
  }
}
