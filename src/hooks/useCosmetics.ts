// src/hooks/useCosmetics.ts
import { useSyncExternalStore } from 'react';
import { cosmeticsService, Cosmetics } from '../services/CosmeticsService';

/** 꾸미기(가진 것·끼운 것) 구독 훅. 구매·교체 시 자동 리렌더. */
export function useCosmetics(): Cosmetics {
  return useSyncExternalStore(
    cb => cosmeticsService.subscribe(cb),
    () => cosmeticsService.get(),
    () => cosmeticsService.get(),
  );
}
