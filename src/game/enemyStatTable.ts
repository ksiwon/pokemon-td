// src/game/enemyStatTable.ts
// 웨이브 적의 원본 스탯표 — 빌드에 묶여 있어 스폰이 네트워크를 타지 않는다.
//
// [FIX-SPAWN-OFFLINE] 예전에는 적이 스폰될 때마다 pokeAPI.getPokemon(= pokemon + species + 특성 N건)을
//   불렀고, 실패하면 웨이브 배율이 빠진 대체 적(HP 50+12w)이 나왔다. 로딩이 끝난 뒤 pokeapi.co 만
//   차단하면 캐시에 없는 적이 전부 그 약한 적으로 바뀌어 후반 웨이브를 무혈로 넘기고, 그 기록이
//   전당·랭킹·코인으로 남았다. 멀티에서는 한 사람만 쉬운 웨이브를 받았다.
//   적에게 필요한 값(이름·종족값 6종·타입)은 바뀌지 않는 정적 자료라 표로 묶어 둔다.
//
// 표는 scripts/genEnemyBaseStats.mjs 가 만든다(src/data/enemyBaseStats.json, 한 줄에 한 마리).
// 1~1025 의 종(species)과, 게임 데이터가 가리키는 10000번대 폼(forms — 메가·거다이맥스·합체)을 싣는다.
// 폼이 필요한 이유: 적의 종은 pokeAPI 스탯 캐시에서 뽑는데, 거기에는 플레이어·AI 가 진화시켜 불러온
// 폼도 쌓인다(로컬 저장소에 남아 다음 판에도 후보가 된다). 예전 스폰은 그 폼을 그대로 적으로 냈다.
// fetch 가 아니라 정적 import 인 이유: 따로 받는 파일이면 "표를 못 받았을 때"라는 실패 경로가
// 다시 생긴다. 게임 화면 코드가 떴다면 표도 반드시 같이 떠 있어야 한다.

import rawTable from '../data/enemyBaseStats.json';

export interface EnemyBaseStats {
  id: number;
  /** PokeAPI 이름(영문 소문자) — 예전 스폰이 Enemy.name 에 넣던 값과 같다. */
  name: string;
  hp: number;
  attack: number;
  defense: number;
  specialAttack: number;
  specialDefense: number;
  speed: number;
  types: string[];
  /** PokeAPI front_default 와 같은 주소. 오프라인이면 그림만 안 뜨고(캔버스가 빈 그림을 처리한다) 스탯은 그대로다. */
  sprite: string;
}

type Row = [string, number[], string[]];
const TABLE = rawTable as unknown as { species: Row[]; forms: Record<string, Row> };

const SPRITE_BASE = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

/** 표에 실린 종의 수(1..N). */
export const ENEMY_TABLE_SIZE = TABLE.species.length;
/** 표에 실린 폼(10000번대)의 id 목록. */
export const ENEMY_FORM_IDS: number[] = Object.keys(TABLE.forms).map(Number);

/** 도감번호로 적 원본 스탯을 찾는다. 표에 없으면 null(그때는 호출부가 배율이 적용된 대체 적을 만든다). */
export function getEnemyBaseStats(pokemonId: number): EnemyBaseStats | null {
  if (!Number.isInteger(pokemonId) || pokemonId < 1) return null;
  const row = pokemonId <= TABLE.species.length
    ? TABLE.species[pokemonId - 1]
    : (Object.prototype.hasOwnProperty.call(TABLE.forms, pokemonId) ? TABLE.forms[pokemonId] : undefined);
  if (!row) return null;
  const [name, s, types] = row;
  return {
    id: pokemonId,
    name,
    hp: s[0],
    attack: s[1],
    defense: s[2],
    specialAttack: s[3],
    specialDefense: s[4],
    speed: s[5],
    types: types.slice(),
    sprite: `${SPRITE_BASE}/${pokemonId}.png`,
  };
}
