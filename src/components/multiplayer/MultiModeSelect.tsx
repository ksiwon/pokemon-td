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
import { GEAR_CLEARANCE, Screen, ScreenBack, ScreenBody, ScreenSpacer, ScreenTitle, ScreenTopBar, SectionLabel } from '../shared/screen';
import { showToast } from '../shared/Toast';
import { SpritePortrait } from '../shared/scene';
import { Emoji } from '../shared/Emoji';
import { media, lMedia } from '../../utils/responsive.utils';
import { MAPS } from '../../data/maps';
import { useTranslation } from '../../i18n';
import { authService } from '../../services/AuthService';
import { multiplayerService, PVE_MAX_AI } from '../../services/MultiplayerService';
import { PVE_REWARD_RATE } from '../../services/battleRewards';
import type { AIDifficulty } from '../../types/multiplayer';
import { C, FONT, ICON, SP } from '../../styles/tokens';
import { btn, btnThin, win, winThin, pixelBold, pixelText, shadowLg, cursorMark, cursorOn, BtnColor } from '../../styles/pixel';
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
    <Screen $map="medium_merge">
      <ScreenTopBar>
        <ScreenBack onClick={onBack} label={t('lobby.back')} />
        <ScreenTitle>{t('multiMode.title')}</ScreenTitle>
        <ScreenSpacer />
      </ScreenTopBar>

      <ModeBody>
        <ModeGrid>
          {/* 두 갈래는 같은 무게다(어느 쪽이 주인공이 아니다) — 색으로 가르지 않고 얼굴로 가른다.
              예전의 빨간 창틀은 '유저 대전'을 경고처럼 보이게 했다. */}
          <ModeCard $c="blue" onClick={onPickPve}>
            <SpritePortrait id={FACE_PVE} size="lg" />
            <ModeText>
              <ModeHead>{t('multiMode.pveName')}</ModeHead>
              <ModeSummary>{t('multiMode.pveDesc')}</ModeSummary>
              <Facts>
                <li>{t('multiMode.pveFact1')}</li>
                <li>{t('multiMode.pveFact2')}</li>
                <li>{t('multiMode.pveFact3', { pct: Math.round(PVE_REWARD_RATE * 100) })}</li>
              </Facts>
            </ModeText>
          </ModeCard>

          <ModeCard $c="gold" onClick={handlePvp} $dim={isOffline} aria-disabled={isOffline}>
            <SpritePortrait id={FACE_PVP} size="lg" />
            <ModeText>
              <ModeHead>{t('multiMode.pvpName')}</ModeHead>
              <ModeSummary>{t('multiMode.pvpDesc')}</ModeSummary>
              <Facts>
                <li>{t('multiMode.pvpFact1')}</li>
                <li>{t('multiMode.pvpFact2')}</li>
                <li>{t('multiMode.pvpFact3')}</li>
              </Facts>
              {isOffline && (
                <OfflineNote data-note>
                  <Emoji glyph="⚠️" size={ICON.sm} color={C.orange} />
                  {t('multiMode.pvpOfflineShort')}
                </OfflineNote>
              )}
            </ModeText>
          </ModeCard>
        </ModeGrid>

        {/* 두 모드에 공통인 규칙 한 줄 — 카드 아래 명패에 담는다(맵 위에 글자를 그냥 흘리지 않는다). */}
        <RuleLine>{t('multiMode.sameRule')}</RuleLine>
      </ModeBody>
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

/** 모드의 얼굴 — AI 대전은 폴리곤(사람이 만든 인공 포켓몬), 유저 대전은 괴력몬(맞대결). */
const FACE_PVE = 137;
const FACE_PVP = 68;

/** 선택지가 둘뿐인 화면 — 위에 붙이면 아래 3분의 2가 빈다. 세로 가운데에 세운다. */
const ModeBody = styled(ScreenBody)`
  justify-content: center;
  ${media.mobile}   { justify-content: flex-start; }
  ${lMedia.phoneSm} { justify-content: flex-start; padding-top: ${SP.sm}; gap: ${SP.sm}; }
`;

const RuleLine = styled.p`
  ${winThin('plain')}
  ${pixelText}
  align-self: center;
  margin: 0; padding: ${SP.xs} ${SP.md}; text-align: center;
  font-size: ${FONT.sm}; color: ${C.textSub}; word-break: keep-all;
`;

const ModeGrid = styled.div`
  display: grid; grid-template-columns: repeat(2, 1fr); gap: ${SP.md};
  ${media.tablet}   { grid-template-columns: 1fr; gap: ${SP.sm}; }
  ${lMedia.phoneSm} { grid-template-columns: repeat(2, 1fr); gap: ${SP.sm}; }
`;

/** 메인 메뉴의 모드 버튼과 같은 문법 — 떠오르지 않고 금색 한 겹(cursorOn)으로 알린다. */
const ModeCard = styled.button<{ $c: BtnColor; $dim?: boolean }>`
  /* 못 쓰는 갈래는 창틀도 무채색 — 금색 창틀이 남아 있으면 비활성 카드가 화면에서 가장 먼저 읽혔다. */
  ${p => btn(p.$dim ? 'plain' : p.$c)}
  ${cursorMark}
  padding: ${SP.lg};
  text-align: left;
  display: flex; align-items: flex-start; gap: ${SP.md};
  /* 오프라인에서도 누를 수는 있다(눌러야 이유가 뜬다) — 흐리게만 한다.
     카드째로 흐리면 '왜 안 되는지' 한 줄까지 같이 죽으므로, 그 줄(data-note)만 남긴다.
     그 줄은 글 묶음(data-text) **안에** 있다 — 직계 자식만 고르던 시절엔 묶음째 흐려져
     이유 줄까지 0.55가 됐다. 그래서 초상과 묶음 속 줄을 따로 고른다. */
  & > *:not([data-text]), & > [data-text] > *:not([data-note]) {
    opacity: ${p => (p.$dim ? 0.55 : 1)};
  }

  &:hover        { ${cursorOn} }
  &:focus-visible { outline: none; ${cursorOn} }

  ${media.mobile}   { padding: ${SP.md}; }
  ${lMedia.phoneSm} {
    padding: ${SP.sm}; gap: ${SP.sm};
  }
`;

const ModeText = styled.span.attrs(() => ({ 'data-text': '' } as Record<string, string>))`display: flex; flex-direction: column; gap: ${SP.sm}; min-width: 0;`;

const ModeHead = styled.span`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl}; color: ${C.text}; line-height: 1.2;
  ${lMedia.phoneSm} { font-size: ${FONT.md}; text-shadow: 1px 1px 0 ${C.ink}; }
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

/** 못 쓰는 이유 — 버튼 면(panelBtn) 위라 글자는 흰색(7.58:1), 경고색은 아이콘이 맡는다.
    예전엔 주황 글자(2.43:1)에 카드 흐림까지 겹쳐 1.6:1이었다. */
const OfflineNote = styled.span`
  ${pixelBold}
  display: flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm}; color: ${C.text}; word-break: keep-all;
  svg { flex-shrink: 0; }
`;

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
