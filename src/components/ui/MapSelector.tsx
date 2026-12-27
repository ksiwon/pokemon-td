// src/components/ui/MapSelector.tsx
import { useState } from "react";
import styled from "styled-components";
import { media, lMedia } from "../../utils/responsive.utils";
import { useTranslation } from "../../i18n";
import { MAPS, mapThumbnail } from "../../data/maps";
import { useGameStore } from "../../store/gameStore";
import { Difficulty, MapData } from "../../types/game";
import { useNavigate } from "react-router-dom";
import { SettingsGear } from "./SettingsGear";
import { ResumeRun } from "./ResumeRun";
import type { SavedRun } from "../../services/RunSaveService";
import { Screen, ScreenBack, ScreenTitle, ScreenTopBar, EmptyState } from "../shared/screen";
import { DiffBadge, DiffSwatch, DIFFICULTIES, diffColor, type MapDifficulty } from "../shared/DiffBadge";
import { C, FONT, SP, SCALE } from "../../styles/tokens";
import { btnThin, menuScale, pixelBold, shadowLg, focusRing } from "../../styles/pixel";

export const MapSelector: React.FC<{ onSelect: (mapId: string) => void; onResume: (run: SavedRun) => void }> = ({ onSelect, onResume }) => {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const setMap = useGameStore(s => s.setMap);
  const setDifficulty = useGameStore(s => s.setDifficulty);
  const [filter, setFilter] = useState<MapDifficulty | null>(null);

  const handleFilter = (d: MapDifficulty) => {
    setFilter(prev => prev === d ? null : d);
    const gd: Difficulty = d as Difficulty;
    setDifficulty(gd);
  };

  const handleSelect = (map: MapData) => {
    setMap(map.id);
    const gd: Difficulty = map.difficulty as Difficulty;
    setDifficulty(gd);
    onSelect(map.id);
  };

  const shown = filter ? MAPS.filter(m => m.difficulty === filter) : MAPS;

  const mapName = (map: MapData) =>
    t(`mapData.${map.id}.name`) !== `mapData.${map.id}.name`
      ? t(`mapData.${map.id}.name`) : map.name;

  const mapDesc = (map: MapData) =>
    t(`mapData.${map.id}.description`) !== `mapData.${map.id}.description`
      ? t(`mapData.${map.id}.description`) : map.description;

  return (
    <Root>
      {/* ── Header — 공용 상단 바(멀티·로비·스토리와 같은 제목 크기·같은 뒤로가기) ── */}
      <ScreenTopBar>
        <ScreenBack onClick={() => navigate('/')} label={t('common.back')} />
        <ScreenTitle>{t('mapSelector.title')}</ScreenTitle>
        <SettingsGear />
      </ScreenTopBar>

      {/* ── Filter ── */}
      <FilterBar>
        <FilterPill $active={filter === null} onClick={() => setFilter(null)} aria-pressed={filter === null}>
          {t('mapSelector.filterAll')}
        </FilterPill>
        {DIFFICULTIES.map(d => (
          <FilterPill key={d} $active={filter === d} onClick={() => handleFilter(d)} aria-pressed={filter === d}>
            <DiffSwatch $d={d} aria-hidden="true" />
            {t(`mapSelector.${d}`)}
          </FilterPill>
        ))}
      </FilterBar>

      {/* ── Grid ── */}
      <GridArea>
        {filter !== 'easiest' && filter !== 'easy' && <Tip>{t('mapSelector.tip')}</Tip>}
        <ResumeSlot><ResumeRun kind="single" onResume={onResume} note /></ResumeSlot>
        {shown.length === 0 ? (
          <EmptyState>{t('mapSelector.noMaps')}</EmptyState>
        ) : (
          <Grid>
            {shown.map(map => (
              <Card
                key={map.id}
                type="button"
                $img={mapThumbnail(map)}
                $color={diffColor(map.difficulty)}
                onClick={() => handleSelect(map)}
              >
                <CardOverlay />

                <CardTop>
                  <DiffBadge difficulty={map.difficulty} />
                </CardTop>

                <CardBottom>
                  <CardTitle>{mapName(map)}</CardTitle>
                  <CardDesc>{mapDesc(map)}</CardDesc>
                  <SelectHint>▶ {t('mapSelector.clickToSelect')}</SelectHint>
                </CardBottom>
              </Card>
            ))}
          </Grid>
        )}
      </GridArea>
    </Root>
  );
};
// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.
//
// 걷어낸 것: eyebrow(POKEMON AEGIS, letter-spacing 0.3em), 대문자 영문 난이도
//           배지(EASIEST/HARD), 알약 필터, backdrop-filter, hover 떠오름+글로우,
//           둥근 모서리, 스태거 fadeUp, Tailwind 팔레트.
//           화면 전용 상단 바(12px 제목·고정 60px) — 공용 ScreenTopBar 로 옮겼다.
//           난이도 색 표 — shared/DiffBadge 한 곳으로(예전엔 '어려움'이 여기선 금색, AI 대전에선 주황).

// ─── Root ─────────────────────────────────────────────────────────────────────

const Root = Screen;

// ─── Filter bar ───────────────────────────────────────────────────────────────

const FilterBar = styled.div`
  ${menuScale}
  display: flex; align-items: center; gap: ${SP.sm}; flex-wrap: wrap;
  padding: ${SP.md} ${SP.lg};
  border-bottom: ${SCALE}px solid ${C.ink};
  ${media.mobile}   { padding: ${SP.sm} ${SP.md}; gap: ${SP.xs}; }
  ${lMedia.phoneSm} { padding: ${SP.xs} ${SP.sm}; gap: ${SP.xs}; }
`;

/**
 * 얇은 창틀 필터. **고른 것만 금색 창틀**(모달의 탭·칩과 같은 규칙), 글자는 흰색.
 * 예전엔 고른 필터의 글자를 난이도 색으로 칠했는데 버튼 면 위에서 빨강 2.00:1·파랑 3.05:1
 * 이었다(DESIGN.md '대비'). 난이도 색은 견본 네모가 진다.
 */
const FilterPill = styled.button<{ $active: boolean }>`
  ${p => btnThin(p.$active ? 'gold' : 'plain')}
  ${pixelBold}
  padding: ${SP.xs} ${SP.sm};
  font-size: ${FONT.sm};
  color: ${p => (p.$active ? C.text : C.textSub)};
  white-space: nowrap;
  display: inline-flex; align-items: center; gap: ${SP.xs};
  ${focusRing}
`;

// ─── Grid area ────────────────────────────────────────────────────────────────

const GridArea = styled.div`
  ${menuScale}
  flex: 1; padding: ${SP.xl} ${SP.lg} ${SP.xxl}; overflow-y: auto;
  display: flex; flex-direction: column; align-items: center;
  ${media.mobile}   { padding: ${SP.lg} ${SP.md} ${SP.xl}; }
  ${lMedia.phoneSm} { padding: ${SP.md} ${SP.md} ${SP.lg}; }
`;

/** 쉬움과 보통 사이의 고비를 미리 알린다 — 쉬움을 깬 사람이 다음 맵에서 까닭 모르고 졌다. */
const Tip = styled.p`
  width: 100%; max-width: calc(280px * 4 + ${SP.lg} * 3);
  margin: 0 0 ${SP.md}; color: ${C.textSub}; font-size: ${FONT.sm}; line-height: 1.6;
  word-break: var(--word-break);
`;

const ResumeSlot = styled.div`
  /* 폭은 아래 카드 격자의 좌우 끝선에 맞춘다(280px 네 칸 + 간격 셋). */
  width: 100%; max-width: calc(280px * 4 + ${SP.lg} * 3);
  ${media.tablet} { max-width: 640px; }
  ${media.mobile} { max-width: 400px; }
  ${lMedia.tablet} { max-width: 1200px; }
  &:not(:empty) { margin-bottom: ${SP.md}; }
`;

const Grid = styled.div`
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 280px));
  gap: ${SP.lg};
  width: 100%;
  max-width: 1200px;
  justify-content: center;
  ${media.tablet}   { grid-template-columns: repeat(2,1fr); gap: ${SP.md}; max-width: 640px; }
  ${media.mobile}   { grid-template-columns: 1fr; gap: ${SP.sm}; max-width: 400px; }
  /* 가로폭 480~1024의 가로 화면(752×740 같은 정사각형에 가까운 폰 포함)에서는
     위 media.tablet의 max-width 640이 같이 걸려 4열이 150px로 찌그러졌다.
     폭 상한을 풀고, 열 수는 카드 최소 폭(200px)으로 정한다. */
  ${lMedia.tablet}  { grid-template-columns: repeat(auto-fit, minmax(200px, 240px)); gap: ${SP.md}; max-width: 1200px; }
  ${lMedia.phoneSm} { grid-template-columns: repeat(2,1fr); gap: ${SP.sm}; max-width: 600px; }
`;

/** 썸네일 위 스크림 — 글자가 어떤 맵 위에서도 읽히게. */
const CardOverlay = styled.div`
  position: absolute; inset: 0;
  background: linear-gradient(180deg, rgba(22,27,40,0.25) 0%, rgba(22,27,40,0.86) 100%);
  pointer-events: none;
`;

const CardTop = styled.div`
  position: relative; z-index: 2; padding: ${SP.md};
  ${lMedia.phoneSm} { padding: ${SP.sm}; }
`;

const CardBottom = styled.div`
  position: relative; z-index: 2; padding: ${SP.md};
  ${lMedia.phoneSm} { padding: ${SP.sm}; }
`;

/**
 * 맵 이름. 폰 세로에서도 16px — 예전엔 12px까지 내려가 바로 아래 설명(12px)과 같은 크기가
 * 되어 카드의 위계가 사라졌다. 폰 세로 카드는 한 줄에 하나(최대 400px)라 16px이 충분히 들어간다.
 */
const CardTitle = styled.h3`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl}; color: ${C.text};
  margin: 0 0 ${SP.xs};
  ${media.mobile}   { font-size: ${FONT.md}; }
  ${lMedia.tablet}  { font-size: ${FONT.md}; }
  ${lMedia.phoneSm} { font-size: ${FONT.sm}; text-shadow: 1px 1px 0 ${C.textShadow}; }
`;

const CardDesc = styled.p`
  font-size: ${FONT.sm}; color: ${C.textSub};
  margin: 0 0 ${SP.sm};
  word-break: var(--word-break);
  ${lMedia.phoneSm} { display: none; }
`;

/**
 * 고르기 안내 — 글로우 대신 ▶ 커서. 마우스가 올라오거나 **키보드 초점이 왔을 때** 드러난다.
 * 터치 화면에는 hover 가 없어 안내가 영영 안 보이므로, 그쪽에서는 자리째 뺀다(누르면 바로 고른다).
 */
const SelectHint = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.gold};
  opacity: 0;
  @media (hover: none) { display: none; }
  ${lMedia.phoneSm} { display: none; }
`;

/**
 * 맵 카드 — 창틀 PNG를 쓸 수 없다. border-image의 fill이 가운데까지 덮어
 * 썸네일이 가려지기 때문이다. 대신 같은 문법(검은 외곽선 + 액센트 띠)을
 * 두 겹의 하드 테두리로 직접 그린다. 블러 없는 inset이라 창틀과 붙여 놔도
 * 이질감이 없다.
 *
 * `<button>` 이다 — 예전엔 div 라 키보드로 닿을 수 없었다.
 */
const Card = styled.button<{ $img: string; $color: string }>`
  position: relative; overflow: hidden;
  height: 220px; width: 100%; cursor: pointer;
  padding: 0; margin: 0;
  font: inherit; color: inherit; text-align: left;
  background-image: url(${p => p.$img});
  background-size: cover; background-position: center;
  background-color: ${C.ink};
  image-rendering: pixelated;
  border: ${SCALE}px solid ${C.ink};
  box-shadow: inset 0 0 0 ${SCALE}px ${p => p.$color};
  display: flex; flex-direction: column; justify-content: space-between;
  ${focusRing}

  /* 올려 둔 카드는 난이도 띠가 두 겹으로 굵어진다 — 흰 막(유리 카드)을 씌우던 것 대신.
     유저 대전 맵 격자(MapPicker)와 같은 문법이다. */
  @media (hover: hover) {
    &:hover { box-shadow: inset 0 0 0 ${SCALE * 2}px ${p => p.$color}; }
    &:hover ${SelectHint} { opacity: 1; }
  }
  &:focus-visible ${SelectHint} { opacity: 1; }

  ${media.mobile}   { height: 180px; }
  ${lMedia.phoneSm} { height: 150px; }
`;
