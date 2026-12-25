// src/services/accountScope.ts
// ─────────────────────────────────────────────────────────────────────────────
// [FIX-ACCOUNT-SCOPE] 지갑·꾸미기를 "지금 로그인한 계정"에 묶는다.
//
// 예전엔 코인·별조각·칭호·명패가 브라우저 전역 localStorage 키 하나에 있어서, 같은 기기에서 계정을 바꾸면
// 앞 계정의 재화·칭호를 그대로 썼다. 이제 로그인 상태가 정해질 때마다 계정 키를 정해
// walletService / cosmeticsService 에 바인딩한다(키 규칙·이관은 WalletService.ts 머리말).
//
// 계정 키:
//   · 실제 로그인        → uid. 그리고 `pokemon-td-account-owner` 에 그 uid 를 적는다(이 기기의 마지막 실계정).
//   · 오프라인 세션      → owner 가 있으면 그 uid — 서버 장애로 오프라인 모드에 들어온 기존 유저가 자기 지갑을 그대로 보게.
//                          없으면 'device'. device 로 쌓은 것은 처음 로그인한 실계정이 물려받는다([FIX-DEVICE-HANDOVER]).
//   · 로그아웃(null)     → null(바인딩은 마지막 것을 유지한다).
//
// 한계: localStorage 는 개발자도구로 고칠 수 있다. 서버 없이는 잔액·소유를 신뢰 가능하게 만들 수 없다 —
//   여기서 하는 건 계정 분리와 값 검증(sanitize)까지다.
// 검증: sim/app/accountScope.sim.ts.
// ─────────────────────────────────────────────────────────────────────────────

import { authService } from './AuthService';
import { walletService, DEVICE_ACCOUNT_KEY } from './WalletService';
import { cosmeticsService } from './CosmeticsService';
import { runSaveService } from './RunSaveService';

/** 이 기기에서 마지막으로 실제 로그인한 uid. */
export const ACCOUNT_OWNER_KEY = 'pokemon-td-account-owner';
/**
 * 실계정 기록이 없는 기기의 오프라인 세션이 쓰는 계정 키. 값은 WalletService 에 있다(저장 규칙이 이 키를 알아야 한다
 * — 처음 로그인한 실계정이 device 세이브를 물려받는다, [FIX-DEVICE-HANDOVER]).
 */
export { DEVICE_ACCOUNT_KEY };

/** 지갑·꾸미기를 묶을 계정 키를 정한다(실계정이면 owner 기록도 남긴다). 순수 함수 + 저장소 주입. */
export function resolveAccountKey(
  user: { uid: string } | null,
  isOffline: boolean,
  storage: Storage | null,
): string | null {
  if (!user) return null;
  if (!isOffline) {
    try { storage?.setItem(ACCOUNT_OWNER_KEY, user.uid); } catch { /* 저장 불가 — 바인딩은 그대로 진행 */ }
    return user.uid;
  }
  let owner: string | null = null;
  try { owner = storage?.getItem(ACCOUNT_OWNER_KEY) ?? null; } catch { /* 없음 취급 */ }
  return owner || DEVICE_ACCOUNT_KEY;
}

function defaultStorage(): Storage | null {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/**
 * 로그인 상태를 구독해 지갑·꾸미기를 바인딩한다. App 최상위에서 한 번 건다.
 * AuthService 는 첫 로그인 상태가 정해진 뒤에만 콜백을 주므로([FIX-AUTH-READY]) 복원 전 null 로 엉뚱한 키에 묶이지 않는다.
 * @returns 구독 해제
 */
export function startAccountScope(): () => void {
  const storage = defaultStorage();
  return authService.onAuthStateChange((user) => {
    const key = resolveAccountKey(user, authService.isOfflineMode(), storage);
    walletService.bindAccount(key);
    cosmeticsService.bindAccount(key);
    runSaveService.bindAccount(key);
  });
}
