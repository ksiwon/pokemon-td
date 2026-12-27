// src/hooks/useLocalNames.ts
// 이미 놓은 포켓몬의 이름은 놓을 때의 언어로 저장된다. 언어를 바꾸거나 이어서 할 때, 그리고 상대가
// 다른 언어로 할 때 한 화면에 여러 언어가 섞이지 않게 번호로 지금 언어의 이름을 다시 찾는다.
import { useEffect, useState } from 'react';
import { pokeAPI } from '../api/pokeapi';
import { useTranslation } from '../i18n';
import type { Language } from '../i18n/language';
import { useGameStore } from '../store/gameStore';
import type { GamePokemon } from '../types/game';

type Names = Record<number, string>;

/** 번호 → 지금 언어의 이름. 아직 못 받은 번호는 비어 있으니 부르는 쪽이 저장된 이름으로 메운다. */
export function useLocalNames(ids: number[]): Names {
  const { language } = useTranslation();
  const [names, setNames] = useState<{ language: Language; map: Names }>({ language, map: {} });
  const key = [...new Set(ids)].sort((a, b) => a - b).join(',');
  useEffect(() => {
    if (!key) return;
    let on = true;
    Promise.all(key.split(',').map(async id => {
      try { return [Number(id), (await pokeAPI.getPokemon(Number(id), language)).displayName] as const; } catch { return null; }
    })).then(rows => { if (on) setNames({ language, map: Object.fromEntries(rows.filter(r => r !== null)) }); });
    return () => { on = false; };
  }, [key, language]);
  return names.language === language ? names.map : {};
}

/** 포켓몬 · 기술 · 특성 이름만 lang 으로 바꾼다. 못 받은 것은 그대로 두고, 바뀐 것이 없으면 같은 객체를 돌려준다. */
export async function localizeTower(t: GamePokemon, lang: Language): Promise<(now: GamePokemon) => GamePokemon> {
  const poke = await pokeAPI.getPokemon(t.pokemonId, lang).catch(() => null);
  const moves = new Map(await Promise.all((t.equippedMoves ?? []).map(async m =>
    [m.name, (await pokeAPI.getMove(m.name, lang).catch(() => null))?.displayName ?? m.displayName] as const)));
  return now => {
    if (now.pokemonId !== t.pokemonId) return now; // 그 사이 진화했다
    const displayName = poke?.displayName ?? now.displayName;
    const abilityName = poke?.abilities.find(a => a.name === now.ability?.name)?.displayName;
    const sameMoves = (now.equippedMoves ?? []).every(m => (moves.get(m.name) ?? m.displayName) === m.displayName);
    const sameAbility = !abilityName || now.ability?.displayName === abilityName;
    if (displayName === now.displayName && sameMoves && sameAbility) return now;
    return {
      ...now, displayName,
      equippedMoves: sameMoves ? now.equippedMoves : now.equippedMoves.map(m => ({ ...m, displayName: moves.get(m.name) ?? m.displayName })),
      ability: sameAbility ? now.ability : { ...now.ability!, displayName: abilityName! },
    };
  };
}

/** 내 포켓몬의 이름을 지금 언어로 맞춘다(경기 화면에서 한 번 부른다). */
export function useLocalizedTowers(): void {
  const { language } = useTranslation();
  const count = useGameStore(s => s.towers.length);
  useEffect(() => {
    if (!count) return;
    let on = true;
    Promise.all(useGameStore.getState().towers.map(async t => [t.id, await localizeTower(t, language)] as const)).then(rows => {
      if (!on) return;
      const by = new Map(rows);
      const before = useGameStore.getState().towers;
      const towers = before.map(t => by.get(t.id)?.(t) ?? t);
      if (towers.some((t, i) => t !== before[i])) useGameStore.setState({ towers });
    });
    return () => { on = false; };
  }, [language, count]);
}
