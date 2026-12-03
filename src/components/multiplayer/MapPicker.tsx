// src/components/multiplayer/MapPicker.tsx
// 맵 고르기 격자. 유저 대전의 '방 만들기'와 AI 대전의 준비 화면이 같이 쓴다
// (예전엔 로비 파일 안에만 있었다 — AI 대전 화면이 생기면서 꺼냈다).

import styled from 'styled-components';
import { MAPS, mapThumbnail } from '../../data/maps';
import { useTranslation } from '../../i18n';
import { media, lMedia } from '../../utils/responsive.utils';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { pixelBold, focusRing } from '../../styles/pixel';
import { DiffBadge, diffColor } from '../shared/DiffBadge';

// 난이도 색·이름·배지는 shared/DiffBadge 한 곳에 있다(맵 선택 화면·로비와 같은 표).

/** 현재 언어의 맵 이름(번역이 없으면 데이터의 이름). */
export function useMapLabel(): (map: { id: string; name: string }) => string {
  const { t } = useTranslation();
  return map => (t(`mapData.${map.id}.name`) !== `mapData.${map.id}.name` ? t(`mapData.${map.id}.name`) : map.name);
}

interface MapPickerProps {
  selected: string;
  onSelect: (mapId: string) => void;
}

export const MapPicker = ({ selected, onSelect }: MapPickerProps) => {
  const mapLabel = useMapLabel();
  return (
    <Grid role="radiogroup">
      {MAPS.map(map => {
        const isSelected = selected === map.id;
        return (
          <Card
            key={map.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            $selected={isSelected}
            $color={diffColor(map.difficulty)}
            $img={mapThumbnail(map)}
            onClick={() => onSelect(map.id)}
          >
            <Overlay />
            <BadgeSlot><DiffBadge difficulty={map.difficulty} squeeze /></BadgeSlot>
            <Name>{mapLabel(map)}</Name>
            {isSelected && <Check>✓</Check>}
          </Card>
        );
      })}
    </Grid>
  );
};

const Grid = styled.div`
  display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  /* width 를 못박는다 — 부모가 세로 flex 면 'margin: auto' 가 폭을 내용 크기로 줄여
     칸이 한 줄로(좁은 화면에서는 실금으로) 쪼그라든다. */
  width: 100%;
  gap: ${SP.sm}; margin: 0 0 ${SP.lg}; justify-content: center;
  ${media.tablet}   { grid-template-columns: repeat(2,1fr); }
  ${media.mobile}   { grid-template-columns: repeat(2,1fr); }
  ${lMedia.phoneSm} { grid-template-columns: repeat(3,1fr); gap: ${SP.xs}; margin-bottom: ${SP.sm}; }
`;

/** 맵 카드 — 썸네일 위라 창틀 PNG를 못 쓴다. 맵 선택 화면과 같은 하드 2겹 테두리. */
const Card = styled.button<{ $selected: boolean; $color: string; $img: string }>`
  position: relative; overflow: hidden; padding: 0;
  height: 120px; cursor: pointer;
  background-image: url(${p => p.$img}); background-size: cover; background-position: center;
  background-color: ${C.ink};
  image-rendering: pixelated;
  border: ${SCALE}px solid ${C.ink};
  /* 평소엔 난이도 색 띠(맵 선택 화면 카드와 같은 문법), 고른 칸은 금색 두 겹 —
     '선택된 것만 금색'. 예전엔 고른 칸도 난이도 색이라 '매우 쉬움'을 고르면 회색 띠뿐이었다. */
  box-shadow: inset 0 0 0 ${p => (p.$selected ? SCALE * 2 : SCALE)}px ${p => (p.$selected ? C.gold : p.$color)};
  @media (hover: hover) { &:hover:not([aria-checked='true']) { box-shadow: inset 0 0 0 ${SCALE * 2}px ${p => p.$color}; } }
  ${focusRing}
  ${media.mobile}   { height: 90px; }
  ${lMedia.phoneSm} { height: 64px; }
`;

const Overlay = styled.div`
  position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(22,27,40,0.15) 0%, rgba(22,27,40,0.8) 100%);
`;

const BadgeSlot = styled.div`
  position: absolute; top: ${SP.sm}; left: ${SP.sm};
  display: flex;
`;

const Name = styled.div`
  ${pixelBold}
  position: absolute; bottom: ${SP.xs}; left: ${SP.sm}; right: ${SP.sm};
  font-size: ${FONT.sm}; color: ${C.text}; text-align: left;
  text-shadow: 1px 1px 0 ${C.ink};
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
`;

/** 선택 표시 — 원이 아니라 네모. */
const Check = styled.div`
  ${pixelBold}
  position: absolute; top: ${SP.sm}; right: ${SP.sm};
  width: 24px; height: 24px;
  background: ${C.gold};
  border: ${SCALE}px solid ${C.ink};
  display: flex; align-items: center; justify-content: center;
  font-size: ${FONT.sm}; color: ${C.ink};
  text-shadow: none;
`;
