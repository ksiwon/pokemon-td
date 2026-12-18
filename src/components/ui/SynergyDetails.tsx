// src/components/ui/SynergyDetails.tsx
import React from 'react';
import styled from 'styled-components';
import { lMedia } from '../../utils/responsive.utils';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { win, sunken, pixelText, pixelBold } from '../../styles/pixel';
import { useTranslation } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import { useShallow } from 'zustand/react/shallow';
import { getGenerationById, SPECIAL_SYNERGY_DEFS, getSpecialSynergyName } from '../../utils/synergyManager';
import { Emoji } from '../shared/Emoji';
import { GamePokemon } from '../../types/game';

export const SynergyDetails: React.FC = () => {
  const { t } = useTranslation();
  const { hoveredSynergy, towers } = useGameStore(useShallow(state => ({
    hoveredSynergy: state.hoveredSynergy,
    towers: state.towers,
  })));

  if (!hoveredSynergy) return null;

  const [type, value] = hoveredSynergy.id.split(':');

  let synergyName: React.ReactNode = '';
  const activeTowers = towers.filter(t => !t.isFainted);
  let matchingPokemon: GamePokemon[] = [];

  if (type === 'type') {
    synergyName = t(`types.${value}`);
    matchingPokemon = activeTowers.filter(t => t.types.includes(value));
  } else if (type === 'gen') {
    synergyName = t('synergy.genName', { gen: value });
    matchingPokemon = activeTowers.filter(t => getGenerationById(t.pokemonId) === Number(value));
  } else if (type === 'special') {
    const def = SPECIAL_SYNERGY_DEFS.find(d => d.id === hoveredSynergy.id);
    synergyName = def
      ? <><Emoji glyph={def.icon} size={14} /> {getSpecialSynergyName(def.id, t, def.name)}</>
      : hoveredSynergy.name;
    const idSet = new Set(def?.pokemonIds ?? []);
    matchingPokemon = activeTowers.filter(t => idSet.has(t.pokemonId));
  }

  return (
    <Container>
      <Title>{synergyName} ({hoveredSynergy.count})</Title>
      <List>
        {matchingPokemon.length > 0 ? (
          matchingPokemon.map(pokemon => (
            <PokemonItem key={pokemon.id}>
              <Sprite src={pokemon.sprite} alt={pokemon.displayName} />
              <Name>{pokemon.displayName} ({t('common.levelShort')}.{pokemon.level})</Name>
            </PokemonItem>
          ))
        ) : (
          <Empty>{t('synergy.empty')}</Empty>
        )}
      </List>
    </Container>
  );
};

// ─── Styled Components ────────────────────────────────────────────────────────

// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.
// 걷어낸 것: 유리 카드, backdrop-filter, 둥근 모서리, 번지는 그림자, 10~11px 글자.
//
// 자리는 SynergyBar 가 정해 준다(CSS 변수): 맵 위 띠 바로 아래, 시너지 목록 창이 열려 있으면 그 오른쪽.

const Container = styled.div`
  ${win('blue')}
  ${pixelText}
  position: fixed;
  /* 보기만 하는 창 — 아래 맵 클릭을 막지 않는다 */
  pointer-events: none;
  left: var(--syn-detail-left, 8px);
  top: var(--syn-detail-top, 64px);
  width: 220px;
  max-height: 40vh;
  overflow-y: auto;
  color: ${C.text};
  z-index: 2999;

  &::-webkit-scrollbar { width: 10px; }
  &::-webkit-scrollbar-track { background: ${C.panelSunk}; border: ${SCALE}px solid ${C.ink}; }
  &::-webkit-scrollbar-thumb { background: ${C.divider}; border: ${SCALE}px solid ${C.ink}; }

  ${lMedia.tablet}  { width: 200px; }
  ${lMedia.compact} { width: 180px; max-height: calc(100vh - var(--syn-detail-top, 64px) - 8px); max-height: calc(100dvh - var(--syn-detail-top, 64px) - 8px); }
`;

const Title = styled.h4`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.blue};
  text-align: center;
  margin: 0 0 ${SP.sm};
  padding-bottom: ${SP.xs};
  border-bottom: ${SCALE}px solid ${C.ink};
`;

const List = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SP.xs};
`;

const PokemonItem = styled.div`
  ${sunken()}
  display: flex;
  align-items: center;
  gap: ${SP.xs};
`;

const Sprite = styled.img`
  width: 32px;
  height: 32px;
  image-rendering: pixelated;
  flex-shrink: 0;

  ${lMedia.phone}   { width: 24px; height: 24px; }
  ${lMedia.phoneSm} { width: 24px; height: 24px; }
`;

const Name = styled.span`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const Empty = styled.p`
  font-size: ${FONT.sm};
  color: ${C.textSub};
  text-align: center;
  padding: ${SP.sm} 0;
  margin: 0;
`;
