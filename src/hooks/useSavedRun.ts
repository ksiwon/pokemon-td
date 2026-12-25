// src/hooks/useSavedRun.ts
import { useSyncExternalStore } from 'react';
import { runSaveService, type RunKind, type SavedRun } from '../services/RunSaveService';

/** 이어 할 판. 없으면 null. */
export function useSavedRun(kind: RunKind): SavedRun | null {
  return useSyncExternalStore(cb => runSaveService.subscribe(cb), () => runSaveService.get(kind), () => null);
}
