// src/components/multiplayer/MapPicker.tsx
// 맵 고르기 격자. 유저 대전의 '방 만들기'와 AI 대전의 준비 화면이 같이 쓴다
// (예전엔 로비 파일 안에만 있었다 — AI 대전 화면이 생기면서 꺼냈다).

import styled from 'styled-components';
import { MAPS } from '../../data/maps';
import { useTranslation } from '../../i18n';
import { media, lMedia } from '../../utils/responsive.utils';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { pixelBold, focusRing } from '../../styles/pixel';

/**
 * 맵 난이도 표시(라벨·색). 로비의 방 정보 칸도 같은 표를 쓴다.
 * label 은 번역이 없을 때의 폴백이다 — 화면에는 `mapSelector.<난이도>` 번역을 쓴다
 * (한글 화면에 EASIEST·MEDIUM 같은 영문 대문자 배지가 박혀 있었다 — DESIGN.md 금지 목록).
 */
export const DIFF_META: Record<string, { label: string; color: string }> = {
  easiest: { label: 'EASIEST', color: C.plain },
  easy:    { label: 'EASY',    color: C.green },
  medium:  { label: 'MEDIUM',  color: C.blue },
  hard:    { label: 'HARD',    color: C.orange },
  expert:  { label: 'EXPERT',  color: C.red },
};

/** 현재 언어의 난이도 이름. */
export function useDiffLabel(): (difficulty: string) => string {
  const { t } = useTranslation();
  return d => (t(`mapSelector.${d}`) !== `mapSelector.${d}` ? t(`mapSelector.${d}`) : (DIFF_META[d]?.label ?? d));
}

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
  const diffLabel = useDiffLabel();
  return (
    <Grid role="radiogroup">
      {MAPS.map(map => {
        const meta = DIFF_META[map.difficulty] ?? { label: map.difficulty, color: C.text };
        const isSelected = selected === map.id;
        return (
          <Card
            key={map.id}
            type="button"
            role="radio"
            aria-checked={isSelected}
            $selected={isSelected}
            $color={meta.color}
            $img={map.backgroundImage ?? ''}
            onClick={() => onSelect(map.id)}
          >
            <Overlay />
            <Badge $color={meta.color}>{diffLabel(map.difficulty)}</Badge>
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
  box-shadow: inset 0 0 0 ${SCALE}px ${p => (p.$selected ? p.$color : C.divider)};
  @media (hover: hover) { &:hover { box-shadow: inset 0 0 0 ${SCALE}px ${p => p.$color}; } }
  ${focusRing}
  ${media.mobile}   { height: 90px; }
  ${lMedia.phoneSm} { height: 64px; }
`;

const Overlay = styled.div`
  position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(22,27,40,0.15) 0%, rgba(22,27,40,0.8) 100%);
`;

const Badge = styled.div<{ $color: string }>`
  ${pixelBold}
  position: absolute; top: ${SP.xs}; left: ${SP.xs};
  background: ${C.panelSunk};
  border: 2px solid ${C.ink};
  color: ${p => p.$color}; font-size: ${FONT.sm}; line-height: 1.3;
  padding: 0 ${SP.xs};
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
  position: absolute; top: ${SP.xs}; right: ${SP.xs};
  width: 20px; height: 20px;
  background: ${C.green};
  border: 2px solid ${C.ink};
  display: flex; align-items: center; justify-content: center;
  font-size: ${FONT.sm}; color: ${C.ink};
  text-shadow: none;
`;
