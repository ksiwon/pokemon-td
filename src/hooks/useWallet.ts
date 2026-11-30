// src/hooks/useWallet.ts
import { useSyncExternalStore } from 'react';
import { walletService, Wallet } from '../services/WalletService';

/**
 * 지갑(코인·별조각) 구독 훅. 지급·차감 시 자동 리렌더.
 * 스냅샷은 바뀔 때만 참조가 바뀌므로(WalletService.commit) 그대로 렌더해도 된다.
 */
export function useWallet(): Wallet {
  return useSyncExternalStore(
    (cb) => walletService.subscribe(cb),
    () => walletService.getWallet(),
    () => walletService.getWallet(),
  );
}
