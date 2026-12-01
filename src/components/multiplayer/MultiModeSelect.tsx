// src/components/multiplayer/MultiModeSelect.tsx
// 멀티플레이의 두 갈래를 고르는 화면(/multi)과, AI 대전 준비 화면(/multi/ai).
//
//   AI 대전(PvE)   나 혼자 + AI 봇. 이 기기 안에서만 돈다 — 서버 연결이 없어 오프라인 모드에서도 되고,
//                  무료 서버의 동시 접속 자리를 쓰지 않는다. 레이팅과 무관하고 보상은 절반.
//   유저 대전(PvP) 사람끼리만. 방을 만들거나 들어간다. 레이팅이 걸린다.
//
// 게임 규칙(웨이브 + 3웨이브마다 팀 배틀)은 둘이 같다 — 같은 코드가 돈다.

import { useEffect, useState } from 'react';
import styled from 'styled-components';
import { Bot, Swords } from 'lucide-react';
import { Screen, ScreenBackBtn, ScreenBody, ScreenSpacer, ScreenTitle, ScreenTopBar, SectionLabel } from '../shared/screen';
import { showToast } from '../shared/Toast';
import { media, lMedia } from '../../utils/responsive.utils';
import { MAPS } from '../../data/maps';
import { useTranslation } from '../../i18n';
import { authService } from '../../services/AuthService';
import { multiplayerService, PVE_MAX_AI } from '../../services/MultiplayerService';
import { PVE_REWARD_RATE } from '../../services/battleRewards';
import type { AIDifficulty } from '../../types/multiplayer';
import { C, FONT, SP, ICON } from '../../styles/tokens';
import { btn, btnThin, win, pixelBold, pixelText, shadowLg, cursorMark, cursorOn, CURSOR_GUTTER, BtnColor } from '../../styles/pixel';
import { MapPicker } from './MapPicker';

// ─── /multi — 모드 고르기 ────────────────────────────────────────────────────

interface MultiModeSelectProps {
  onBack: () => void;
  onPickPve: () => void;
  onPickPvp: () => void;
}

export const MultiModeSelect = ({ onBack, onPickPve, onPickPvp }: MultiModeSelectProps) => {
  const { t } = useTranslation();
  const isOffline = authService.isOfflineMode();
  useFoldLingeringLocalMatch();

  const handlePvp = () => {
    // 유저 대전은 서버가 있어야 한다. 버튼을 죽여 두지 않고, 눌렀을 때 이유를 말해 준다.
    if (isOffline) { showToast(t('multiMode.pvpOffline')); return; }
    onPickPvp();
  };

  return (
    <Screen>
      <ScreenTopBar>
        <ScreenBackBtn onClick={onBack}>←<span className="back-text"> {t('lobby.back')}</span></ScreenBackBtn>
        <ScreenTitle>{t('multiMode.title')}</ScreenTitle>
        <ScreenSpacer />
      </ScreenTopBar>

      <ScreenBody>
        <RuleLine>{t('multiMode.sameRule')}</RuleLine>

        <ModeGrid>
          <ModeCard $c="teal" onClick={onPickPve}>
            <ModeHead><Bot size={ICON.xl} /> {t('multiMode.pveName')}</ModeHead>
            <ModeSummary>{t('multiMode.pveDesc')}</ModeSummary>
            <Facts>
              <li>{t('multiMode.pveFact1')}</li>
              <li>{t('multiMode.pveFact2')}</li>
              <li>{t('multiMode.pveFact3', { pct: Math.round(PVE_REWARD_RATE * 100) })}</li>
            </Facts>
          </ModeCard>

          <ModeCard $c="red" onClick={handlePvp} $dim={isOffline} aria-disabled={isOffline}>
            <ModeHead><Swords size={ICON.xl} /> {t('multiMode.pvpName')}</ModeHead>
            <ModeSummary>{t('multiMode.pvpDesc')}</ModeSummary>
            <Facts>
              <li>{t('multiMode.pvpFact1')}</li>
              <li>{t('multiMode.pvpFact2')}</li>
              <li>{t('multiMode.pvpFact3')}</li>
            </Facts>
            {isOffline && <OfflineNote data-note>{t('multiMode.pvpOfflineShort')}</OfflineNote>}
          </ModeCard>
        </ModeGrid>
      </ScreenBody>
    </Screen>
  );
};

// ─── /multi/ai — AI 대전 준비 ────────────────────────────────────────────────

/**
 * 모드 고르는 화면(/multi)에 있다 = 게임 중이 아니다. AI 대전을 하다 브라우저 '뒤로'로 빠져나오면
 * 게임 화면만 내려가고 판(이 기기 안의 저장소)은 켜진 채 남는다 — 여기서 접는다
 * (AI 정지 · 예약 쓰기 폐기 · 저장소 복귀). 멱등이라 개발 모드의 이중 마운트에도 안전하다.
 *
 * ⚠ 준비 화면(PveSetup)에는 달지 않는다. 그 화면이 판을 **시작하는** 곳이라서다: 시작 → 로딩 오버레이
 *   → 게임 화면으로 넘어가는 사이, 라우터의 위치 갱신이 한 박자 늦어 준비 화면이 잠깐 다시 마운트된다.
 *   거기서 접으면 방금 시작한 판이 사라져 게임이 싱글로 떴다(브라우저 구동에서 실제로 났다).
 *   준비 화면 쪽은 startLocalMatch 가 시작하면서 앞 판을 접으므로 따로 할 일이 없다.
 */
function useFoldLingeringLocalMatch(): void {
  useEffect(() => {
    if (multiplayerService.isLocalMatch()) multiplayerService.clearCurrentRoom();
  }, []);
}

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
    <Screen>
      <ScreenTopBar>
        <ScreenBackBtn onClick={onBack}>←<span className="back-text"> {t('lobby.back')}</span></ScreenBackBtn>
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

const RuleLine = styled.p`
  ${pixelText}
  margin: 0; text-align: center;
  font-size: ${FONT.sm}; color: ${C.textSub}; word-break: keep-all;
`;

const ModeGrid = styled.div`
  display: grid; grid-template-columns: repeat(2, 1fr); gap: ${SP.md};
  ${media.tablet}   { grid-template-columns: 1fr; gap: ${SP.sm}; }
  ${lMedia.phoneSm} { grid-template-columns: repeat(2, 1fr); gap: ${SP.sm}; }
`;

/** 메인 메뉴의 모드 버튼과 같은 문법 — 떠오르지 않고 ▶ 커서로 알린다. */
const ModeCard = styled.button<{ $c: BtnColor; $dim?: boolean }>`
  ${p => btn(p.$c)}
  ${cursorMark}
  padding: ${SP.md} ${SP.md} ${SP.md} ${CURSOR_GUTTER}px;
  text-align: left;
  display: flex; flex-direction: column; gap: ${SP.sm};
  /* 오프라인에서도 누를 수는 있다(눌러야 이유가 뜬다) — 흐리게만 한다.
     카드째로 흐리면 '왜 안 되는지' 한 줄까지 같이 죽으므로, 그 줄(data-note)만 남긴다. */
  & > *:not([data-note]) { opacity: ${p => (p.$dim ? 0.55 : 1)}; }

  &:hover        { ${cursorOn} }
  &:focus-visible { outline: none; ${cursorOn} }

  ${lMedia.phoneSm} { padding: ${SP.sm} ${SP.sm} ${SP.sm} ${CURSOR_GUTTER}px; gap: ${SP.xs}; }
`;

const ModeHead = styled.span`
  ${pixelBold}
  ${shadowLg}
  display: flex; align-items: center; gap: ${SP.sm};
  font-size: ${FONT.xl}; color: ${C.text}; line-height: 1.2;
  ${lMedia.phoneSm} { font-size: ${FONT.md}; }
`;

const ModeSummary = styled.span`
  ${pixelText}
  font-size: ${FONT.sm}; color: ${C.textSub}; word-break: keep-all;
`;

const Facts = styled.ul`
  ${pixelText}
  margin: 0; padding: 0; list-style: none;
  display: flex; flex-direction: column; gap: 2px;
  font-size: ${FONT.sm}; color: ${C.text}; word-break: keep-all;
  li::before { content: '· '; color: ${C.gold}; }
  ${lMedia.phoneSm} { display: none; }
`;

const OfflineNote = styled.span`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.orange}; word-break: keep-all;
`;

const SetupBody = styled(ScreenBody)`
  ${lMedia.phoneSm} { padding: ${SP.sm}; gap: ${SP.sm}; }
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
  ${win('teal')}
  display: flex; flex-direction: column; gap: ${SP.sm}; min-width: 0;
  position: sticky; top: ${SP.md};
  ${media.tablet}   { position: static; }
  ${lMedia.phoneSm} { position: static; padding: ${SP.sm}; gap: ${SP.xs}; }
`;

const ChipRow = styled.div`display: flex; flex-wrap: wrap; gap: ${SP.xs};`;

const Chip = styled.button<{ $on: boolean; $wide?: boolean }>`
  ${p => btnThin(p.$on ? 'teal' : 'plain')}
  ${pixelBold}
  min-width: ${p => (p.$wide ? '64px' : '36px')}; min-height: 36px;
  font-size: ${FONT.sm};
  color: ${p => (p.$on ? C.teal : C.textSub)};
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
