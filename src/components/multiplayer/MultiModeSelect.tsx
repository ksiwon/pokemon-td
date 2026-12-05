// src/components/multiplayer/MultiModeSelect.tsx
// AI 대전 준비 화면(/multi/ai). 메인 메뉴의 「타워디펜스 X TFT PvE」가 바로 연다.
//
//   AI 대전(PvE)   나 혼자 + AI 봇. 이 기기 안에서만 돈다 — 서버 연결이 없어 오프라인 모드에서도 되고,
//                  무료 서버의 동시 접속 자리를 쓰지 않는다. 레이팅과 무관하고 보상은 절반.
//   유저 대전(PvP) 사람끼리만. 방을 만들거나 들어간다. 레이팅이 걸린다 — MultiplayerLobby(/lobby).
//
// 게임 규칙(웨이브 + 3웨이브마다 팀 배틀)은 둘이 같다 — 같은 코드가 돈다.
// 2026-12-05: 두 갈래를 고르던 화면(/multi, MultiModeSelect)은 없앴다 — 메인 메뉴가 바로 고른다.
//   그 화면이 하던 '남은 AI 대전 접기'는 메인 메뉴(useFoldLingeringLocalMatch)로 옮겼다.
//   이 준비 화면에는 그 접기를 달지 않는다 — 이유는 그 훅의 주석.

import { useState } from 'react';
import styled from 'styled-components';
import { GEAR_CLEARANCE, Screen, ScreenBack, ScreenBody, ScreenSpacer, ScreenTitle, ScreenTopBar, SectionLabel } from '../shared/screen';
import { showToast } from '../shared/Toast';
import { media, lMedia } from '../../utils/responsive.utils';
import { MAPS } from '../../data/maps';
import { useTranslation } from '../../i18n';
import { multiplayerService, PVE_MAX_AI } from '../../services/MultiplayerService';
import { PVE_REWARD_RATE } from '../../services/battleRewards';
import type { AIDifficulty } from '../../types/multiplayer';
import { C, FONT, SP } from '../../styles/tokens';
import { btn, btnThin, win, pixelBold, pixelText } from '../../styles/pixel';
import { MapPicker } from './MapPicker';

// ─── /multi/ai — AI 대전 준비 ────────────────────────────────────────────────

/** 난이도 고르기. 'mixed'는 쉬움·보통·어려움을 돌아가며 섞는다. */
type DiffChoice = AIDifficulty | 'mixed';
const DIFF_CHOICES: DiffChoice[] = ['easy', 'medium', 'hard', 'mixed'];
const MIX_ORDER: AIDifficulty[] = ['medium', 'easy', 'hard'];
const AI_COUNTS = Array.from({ length: PVE_MAX_AI }, (_, i) => i + 1);
/** 처음 열었을 때의 인원 — 나 포함 4명. 배틀 상대가 매번 바뀔 만큼은 되고, 한 판이 너무 길지 않다. */
const DEFAULT_AI_COUNT = 3;

/** 고른 값 → AI별 난이도 목록. */
export function pveDifficulties(count: number, choice: DiffChoice): AIDifficulty[] {
  return Array.from({ length: count }, (_, i) => (choice === 'mixed' ? MIX_ORDER[i % MIX_ORDER.length] : choice));
}

interface PveSetupProps {
  onBack: () => void;
  onStartGame: (roomId: string, mapId: string) => void;
}

export const PveSetup = ({ onBack, onStartGame }: PveSetupProps) => {
  const { t } = useTranslation();
  const [mapId, setMapId] = useState(MAPS[0].id);
  const [count, setCount] = useState(DEFAULT_AI_COUNT);
  const [diff, setDiff] = useState<DiffChoice>('medium');
  const [starting, setStarting] = useState(false);

  const handleStart = async () => {
    if (starting) return;
    const map = MAPS.find(m => m.id === mapId);
    if (!map) return;
    setStarting(true);
    try {
      const roomId = await multiplayerService.startLocalMatch(map.id, map.name, pveDifficulties(count, diff));
      onStartGame(roomId, map.id);
    } catch (err) {
      console.error('[PveSetup] start failed:', err);
      showToast(t('multiMode.startFailed'));
      setStarting(false);
    }
  };

  return (
    <Screen $map="medium_merge">
      <ScreenTopBar>
        <ScreenBack onClick={onBack} label={t('lobby.back')} />
        <ScreenTitle>{t('multiMode.pveSetupTitle')}</ScreenTitle>
        <ScreenSpacer />
      </ScreenTopBar>

      <SetupBody>
        <SetupCols>
          <MapCol>
            <SectionLabel>{t('lobby.selectMap')}</SectionLabel>
            <MapPicker selected={mapId} onSelect={setMapId} />
          </MapCol>

          <OptCol>
            <SectionLabel>{t('multiMode.aiCount')}</SectionLabel>
            <ChipRow role="radiogroup" aria-label={t('multiMode.aiCount')}>
              {AI_COUNTS.map(n => (
                <Chip key={n} type="button" role="radio" aria-checked={count === n} $on={count === n} onClick={() => setCount(n)}>
                  {n}
                </Chip>
              ))}
            </ChipRow>
            <OptHint>{t('multiMode.aiCountHint', { n: count + 1 })}</OptHint>

            <SectionLabel>{t('multiMode.aiDifficulty')}</SectionLabel>
            <ChipRow role="radiogroup" aria-label={t('multiMode.aiDifficulty')}>
              {DIFF_CHOICES.map(d => (
                <Chip key={d} type="button" role="radio" aria-checked={diff === d} $on={diff === d} $wide onClick={() => setDiff(d)}>
                  {t(`multiMode.diff.${d}`)}
                </Chip>
              ))}
            </ChipRow>
            <OptHint>{t(`multiMode.diffHint.${diff}`)}</OptHint>

            <StartBtn onClick={handleStart} disabled={starting}>
              {starting ? t('multiMode.starting') : t('multiMode.start')}
            </StartBtn>
            <Hint>{t('multiMode.pveNote', { pct: Math.round(PVE_REWARD_RATE * 100) })}</Hint>
          </OptCol>
        </SetupCols>
      </SetupBody>
    </Screen>
  );
};

// ─── styled ──────────────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다(토큰·창틀 믹스인·공용 화면 껍데기).

const SetupBody = styled(ScreenBody)`
  /* 아래는 떠 있는 설정 버튼 자리를 비운다. */
  ${lMedia.phoneSm} { padding: ${SP.sm} ${SP.sm} ${GEAR_CLEARANCE}px; gap: ${SP.sm}; }
`;

/** 넓으면 맵(왼쪽)·옵션(오른쪽) 두 단, 좁으면 한 단. 폰 가로는 높이가 없어 두 단을 유지한다. */
const SetupCols = styled.div`
  display: grid; grid-template-columns: minmax(0, 1fr) 340px; gap: ${SP.lg}; align-items: start;
  ${media.tablet}   { grid-template-columns: minmax(0, 1fr); gap: ${SP.md}; }
  ${lMedia.phoneSm} { grid-template-columns: minmax(0, 1fr) 320px; gap: ${SP.md}; }
`;
const MapCol = styled.div`display: flex; flex-direction: column; gap: ${SP.sm}; min-width: 0;`;
/**
 * 옵션 + 시작 버튼. 넓은 화면에서는 맵 목록을 내려도 따라온다(시작 버튼이 늘 보인다).
 * 폰 가로는 화면 높이(약 330px)에 통째로 들어가야 해서 여백을 줄이고 설명 줄을 뺀다.
 */
const OptCol = styled.div`
  ${win('plain')}
  display: flex; flex-direction: column; gap: ${SP.sm}; min-width: 0;
  position: sticky; top: ${SP.md};
  ${media.tablet}   { position: static; }
  ${lMedia.phoneSm} { position: static; padding: ${SP.sm}; gap: ${SP.xs}; }
`;

const ChipRow = styled.div`display: flex; flex-wrap: wrap; gap: ${SP.xs};`;

const Chip = styled.button<{ $on: boolean; $wide?: boolean }>`
  /* 고른 것은 금색 — 모달의 탭·칩과 같은 규칙('선택된 것만 금색'). */
  ${p => btnThin(p.$on ? 'gold' : 'plain')}
  ${pixelBold}
  min-width: ${p => (p.$wide ? '64px' : '36px')}; min-height: 36px;
  font-size: ${FONT.sm};
  /* 고른 것은 창틀만 금색 — 버튼 면 위 금색 글자는 4.46:1 로 본문 기준에 못 미친다. */
  color: ${p => (p.$on ? C.text : C.textSub)};
  ${lMedia.phoneSm} { min-width: ${p => (p.$wide ? '60px' : '32px')}; min-height: 32px; }
`;

const Hint = styled.p`
  ${pixelText}
  margin: 0; font-size: ${FONT.sm}; color: ${C.textDim}; word-break: keep-all;
`;

/** 고른 옵션의 설명 한 줄 — 폰 가로에서는 자리가 없어 뺀다. */
const OptHint = styled(Hint)`
  ${lMedia.phoneSm} { display: none; }
`;

const StartBtn = styled.button`
  ${btn('green')}
  ${pixelBold}
  margin-top: ${SP.sm};
  width: 100%; padding: ${SP.sm};
  ${lMedia.phoneSm} { margin-top: ${SP.xs}; padding: ${SP.xs}; }
  color: ${C.text}; font-size: ${FONT.md};
`;
