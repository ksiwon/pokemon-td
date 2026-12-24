// src/hooks/useSteadyTowers.ts
// 타워 목록 구독 — 기술 쿨다운만 바뀐 갱신은 건너뛴다.
// 웨이브 중에는 쿨다운 때문에 towers 배열이 매 프레임 새로 만들어진다. 화면은 쿨다운을 보여주지 않는데도
// 그대로 구독하면 HUD·상점·판이 초당 60번 통째로 다시 그려졌다(느린 기기에서 프레임의 절반).
import { useRef } from 'react';
import { useGameStore } from '../store/gameStore';
import type { GamePokemon } from '../types/game';

type Rec = Record<string, unknown>;
const same = (a: unknown, b: unknown, skip: string): boolean => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  const x = a as Rec, y = b as Rec, kx = Object.keys(x), ky = Object.keys(y);
  return kx.length === ky.length && kx.every(k => k === skip || (k in y && Object.is(x[k], y[k])));
};
const sameMoves = (a: GamePokemon['equippedMoves'], b: GamePokemon['equippedMoves']) =>
  a === b || (a?.length === b?.length && !!a && a.every((m, i) => same(m, b[i], 'currentCooldown')));

export const sameButCooldown = (a: GamePokemon[], b: GamePokemon[]) =>
  a === b || (a.length === b.length && a.every((t, i) => t === b[i] || (same(t, b[i], 'equippedMoves') && sameMoves(t.equippedMoves, b[i].equippedMoves))));

export function useSteadyTowers(): GamePokemon[] {
  const last = useRef<GamePokemon[] | null>(null);
  return useGameStore(s => {
    if (last.current && sameButCooldown(last.current, s.towers)) return last.current;
    return (last.current = s.towers);
  });
}
