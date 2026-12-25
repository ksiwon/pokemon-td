// src/utils/storySprite.ts
import type { DialogueLine } from '../data/storyChapters';

/**
 * 스토리 대사에 띄울 그림. 대사에 적힌 pokemonId 하나만 본다.
 * 예전엔 화자 이름 표가 먼저였고 거기 '???' 가 라티오스로 박혀 있어, 6장 끝의 파치리스가 라티오스로 나왔다.
 */
export const dialogueSpriteUrl = (line: DialogueLine | undefined): string | null =>
  line?.pokemonId
    ? `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${line.pokemonId}.png`
    : null;
