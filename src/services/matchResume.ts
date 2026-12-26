// src/services/matchResume.ts
// 유저 대전 도중 새로고침했을 때 쓰는 이 기기의 사본.
//
// 서버(towerDetails)에는 전투에 쓰는 값만 올라간다. 경험치·판매가·원본 id·성별·지닌 도구는 없어서,
// 예전엔 돌아올 때마다 경험치가 0이 되고 도구가 사라졌다. 그 값들은 여기서 되찾는다.
// 웨이브 도중에 돌아왔다면 웨이브를 처음부터 다시 치르므로, 골드와 팀도 그 웨이브를 시작할 때로 맞춘다.
// (남은 라이프는 서버 값을 그대로 쓴다.) 사본이 없으면 서버 값만으로 복원한다.
import type { GamePokemon } from '../types/game';

const KEY = 'ptd-match-resume-v1';

export interface MatchSnapshot {
  roomId: string; uid: string;
  round: number;
  /** 이 사본이 웨이브를 막 시작한 순간의 것인가. */
  waveStart: boolean;
  money: number;
  /** 이 사본의 골드에 이미 들어 있는 배틀 보상 누적(서버 원장과의 차이만 더하면 된다). */
  appliedGold: number;
  towers: GamePokemon[];
  heldItems: string[];
}

export function saveMatch(s: MatchSnapshot): void {
  try { localStorage.setItem(KEY, JSON.stringify(s)); } catch { /* 저장 실패 — 서버 값만으로 복원한다 */ }
}

export function loadMatch(roomId: string, uid: string): MatchSnapshot | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? 'null') as MatchSnapshot | null;
    return s && s.roomId === roomId && s.uid === uid && Array.isArray(s.towers) && Number.isFinite(s.money) ? s : null;
  } catch { return null; }
}

export function clearMatch(): void {
  try { localStorage.removeItem(KEY); } catch { /* 저장소 차단 */ }
}

/** 치르던 웨이브를 처음부터 다시 해야 하는가 — 그렇다면 그 웨이브를 시작할 때의 사본을 통째로 쓴다. */
export const isWaveReplay = (
  s: MatchSnapshot | null,
  server: { currentRound: number; currentPhase: string; waveCompleted: boolean },
): s is MatchSnapshot =>
  !!s && s.waveStart && s.round === server.currentRound && server.currentPhase === 'wave' && !server.waveCompleted;

/** 서버에 올리지 않는 값들. */
const LOCAL_FIELDS = ['experience', 'sellValue', 'basePokemonId', 'gender', 'heldItem', 'rejectedMoves', 'kills', 'damageDealt', 'baseAttack', 'ability', 'teraType'] as const;

/** 서버가 준 타워에 사본의 값을 얹는다. 같은 칸에 같은 포켓몬이 있을 때만 같은 타워로 본다. */
export function fillLocalFields(tower: GamePokemon, s: MatchSnapshot | null): GamePokemon {
  const mine = s?.towers.find(t => t.pokemonId === tower.pokemonId && t.level === tower.level
    && t.position?.x === tower.position?.x && t.position?.y === tower.position?.y);
  if (!mine) return tower;
  const out = { ...tower } as unknown as Record<string, unknown>;
  for (const k of LOCAL_FIELDS) if (mine[k as keyof GamePokemon] !== undefined) out[k] = mine[k as keyof GamePokemon];
  return out as unknown as GamePokemon;
}
