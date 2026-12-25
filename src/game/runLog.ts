// src/game/runLog.ts — 한 판의 기록(RunLog). 도전 업적과 게임 오버 결과 화면이 읽는다. 이어하기 저장에 함께 실린다.
import type { GamePokemon, RunLog } from '../types/game';

export const newRunLog = (): RunLog => ({ leaks: {}, faints: 0, items: 0, mono: null, prevBest: null });

/** 저장본에서 읽은 기록 — 없는 칸은 새 판의 값으로. */
export function readRunLog(x: Partial<RunLog> | undefined): RunLog {
  const num = (v: unknown) => (typeof v === 'number' && v >= 0 ? v : 0);
  return {
    leaks: x?.leaks && typeof x.leaks === 'object' ? x.leaks : {},
    faints: num(x?.faints), items: num(x?.items),
    mono: Array.isArray(x?.mono) ? x!.mono : null,
    prevBest: typeof x?.prevBest === 'number' ? x.prevBest : null,
  };
}

/** 웨이브를 넘길 때마다: 팀 전원이 공유하는 타입을 앞 웨이브까지의 것과 겹쳐 남긴다. 비면 단일 타입 팀이 아니다. */
export function nextMono(prev: string[] | null, towers: Pick<GamePokemon, 'types'>[]): string[] {
  if (towers.length === 0) return [];
  const shared = towers[0].types.filter(ty => towers.every(t => t.types.includes(ty)));
  return prev === null ? shared : shared.filter(ty => prev.includes(ty));
}

export interface RunResult {
  wave: number;
  /** 끝까지 막은 웨이브 수(지금 웨이브는 막지 못했다). */
  cleared: number;
  /** 이 판 전의 최고 기록. null = 견줄 기록이 없는 모드(스토리). */
  prev: number | null;
  ace: { name: string; sprite: string; kills: number } | null;
  leaks: { id: number; name: string; lives: number }[];
}

/** 게임 오버 결과. mapBest = 지금 저장돼 있는 이 맵 최고 기록(이 판이 한 웨이브라도 넘겼으면 이미 이 판 것일 수 있어 prevBest 를 먼저 본다). */
export function runResult(wave: number, towers: Pick<GamePokemon, 'displayName' | 'name' | 'sprite' | 'kills'>[], log: RunLog, mapBest: number | null): RunResult {
  const ace = towers.reduce<(typeof towers)[number] | null>((a, b) => ((b.kills ?? 0) > (a?.kills ?? 0) ? b : a), null);
  return {
    wave, cleared: Math.max(0, wave - 1),
    prev: mapBest === null ? null : log.prevBest ?? mapBest,
    ace: ace && { name: ace.displayName || ace.name, sprite: ace.sprite, kills: ace.kills },
    leaks: Object.entries(log.leaks).map(([id, l]) => ({ id: Number(id), ...l })).sort((a, b) => b.lives - a.lives).slice(0, 3),
  };
}
