// src/components/modals/Settings.tsx
import React, { useState } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import styled from 'styled-components';
import { lMedia, media } from '../../utils/responsive.utils';
import { Emoji } from '../shared/Emoji';
import { askConfirm } from '../shared/Confirm';
import {
  ModalOverlay, ModalBox, ModalHeader, ModalTitle, ModalCloseBtn,
  ModalScrollBody, MODAL_ACCENT,
} from '../shared/modal.styles';
import { useTranslation, LANGUAGES, LANGUAGE_NAMES, type Language } from '../../i18n';
import { saveService, SETTINGS_CHANGED_EVENT } from '../../services/SaveService';
import { soundService } from '../../services/SoundService';
import { sfx } from '../../services/sfx';
import { combatFx } from '../../game/combatFx';
import { BugReport } from './BugReport';
import { C, FONT, SP, SCALE, ICON } from '../../styles/tokens';
import { winThin, btnThin, sunken, pixelText, pixelBold, focusRing, pixelRange, pixelSelect } from '../../styles/pixel';

export const Settings: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  useModalEscape(onClose); // ESC 로 닫기(맨 위 모달만)
  const { t, language, setLanguage } = useTranslation();

  const saved = saveService.load().settings;
  const [musicVolume, setMusicVolume] = useState(saved.musicVolume);
  const [sfxVolume, setSfxVolume]     = useState(sfx.getVolume());
  const [showDamage, setShowDamage]   = useState(saved.showDamageNumbers);
  const [showGrid, setShowGrid]       = useState(saved.showGrid === true);
  const [showBugReport, setShowBugReport] = useState(false);

  const handleMusicVolume = (v: number) => {
    setMusicVolume(v);
    soundService.setMusicVolume(v);
    saveService.save({ settings: { ...saveService.load().settings, musicVolume: v } });
  };

  const handleSfxVolume = (v: number) => {
    setSfxVolume(v);
    sfx.setVolume(v);
    sfx.play('hit'); // 바꾼 크기를 바로 들려준다
    saveService.save({ settings: { ...saveService.load().settings, sfxVolume: v } });
  };

  const handleShowDamage = (v: boolean) => {
    setShowDamage(v);
    combatFx.showNumbers = v; // 판 도중에 바꿔도 바로 적용
    saveService.save({ settings: { ...saveService.load().settings, showDamageNumbers: v } });
  };

  const handleShowGrid = (v: boolean) => {
    setShowGrid(v);
    saveService.save({ settings: { ...saveService.load().settings, showGrid: v } });
    window.dispatchEvent(new Event(SETTINGS_CHANGED_EVENT)); // 판 도중에 바꿔도 무대에 바로 적용
  };

  return (
    <>
      <ModalOverlay onClick={onClose}>
      <ModalBox $menu $size="sm" $accent={MODAL_ACCENT.cyan} onClick={(e) => e.stopPropagation()}>

        <ModalHeader>
          <ModalTitle><Emoji glyph="⚙️" size={16} /> {t('settings.title')}</ModalTitle>
          <ModalCloseBtn onClick={onClose}>✕</ModalCloseBtn>
        </ModalHeader>


        <ModalScrollBody>
          <SettingsList>
          <SettingItem>
            <SettingLabel>
              <LabelIcon><Emoji glyph="🎵" size={15} /></LabelIcon>
              <LabelText>{t('settings.musicVolume')}</LabelText>
            </SettingLabel>
            <SliderWrapper>
              <SliderTrack>
                <input
                  type="range" min="0" max="1" step="0.1"
                  style={{ '--pct': `${Math.round(musicVolume * 100)}%` } as React.CSSProperties}
                  value={musicVolume}
                  onChange={(e) => handleMusicVolume(parseFloat(e.target.value))}
                />
              </SliderTrack>
              <SliderVal>{Math.round(musicVolume * 100)}%</SliderVal>
            </SliderWrapper>
          </SettingItem>

          <SettingItem>
            <SettingLabel>
              <LabelIcon><Emoji glyph="🔊" size={15} /></LabelIcon>
              <LabelText>{t('settings.sfxVolume')}</LabelText>
            </SettingLabel>
            <SliderWrapper>
              <SliderTrack>
                <input
                  type="range" min="0" max="1" step="0.1" aria-label={t('settings.sfxVolume')}
                  style={{ '--pct': `${Math.round(sfxVolume * 100)}%` } as React.CSSProperties}
                  value={sfxVolume}
                  onChange={(e) => handleSfxVolume(parseFloat(e.target.value))}
                />
              </SliderTrack>
              <SliderVal>{Math.round(sfxVolume * 100)}%</SliderVal>
            </SliderWrapper>
          </SettingItem>

          <SettingItem>
            <SettingLabel>
              <LabelIcon><Emoji glyph="🎯" size={15} /></LabelIcon>
              <LabelText>{t('settings.showDamage')}</LabelText>
            </SettingLabel>
            <ToggleWrapper>
              <ToggleSwitch $on={showDamage} onClick={() => handleShowDamage(!showDamage)}>
                <ToggleKnob $on={showDamage} />
              </ToggleSwitch>
              <ToggleLabel $on={showDamage}>{showDamage ? t('common.on') : t('common.off')}</ToggleLabel>
            </ToggleWrapper>
          </SettingItem>

          <SettingItem>
            <SettingLabel>
              <LabelIcon><Emoji glyph="🗺️" size={15} /></LabelIcon>
              <LabelText>{t('settings.showGrid')}</LabelText>
            </SettingLabel>
            <ToggleWrapper>
              <ToggleSwitch $on={showGrid} onClick={() => handleShowGrid(!showGrid)}>
                <ToggleKnob $on={showGrid} />
              </ToggleSwitch>
              <ToggleLabel $on={showGrid}>{showGrid ? t('common.on') : t('common.off')}</ToggleLabel>
            </ToggleWrapper>
          </SettingItem>

          <SettingItem>
            <SettingLabel>
              <LabelIcon><Emoji glyph="🌐" size={15} /></LabelIcon>
              <LabelText>{t('settings.language')}</LabelText>
            </SettingLabel>
            <Select
              value={language}
              onChange={(e) => setLanguage(e.target.value as Language)}
            >
              {LANGUAGES.map(l => <option key={l} value={l} lang={l}>{LANGUAGE_NAMES[l]}</option>)}
            </Select>
          </SettingItem>
        </SettingsList>

        <BugReportButton onClick={() => setShowBugReport(true)}>
          <Emoji glyph="🐛" size={14} /> {t('settings.bugReport')}
        </BugReportButton>

        <DangerZone>
          <DangerLabel><Emoji glyph="⚠️" size={ICON.sm} color={C.red} /> {t('settings.dangerZone')}</DangerLabel>
          <DangerButton onClick={async () => {
            if (await askConfirm(t('alerts.confirmReset'))) {
              saveService.clearSave();
              window.location.reload();
            }
          }}>{t('settings.resetData')}</DangerButton>
        </DangerZone>

          <CloseButton onClick={onClose}>{t('common.close')}</CloseButton>
        </ModalScrollBody>
      </ModalBox>
    </ModalOverlay>
    {showBugReport && <BugReport onClose={() => setShowBugReport(false)} />}
    </>
  );
};

// ─── Styled Components ────────────────────────────────────────────────────────

const SettingsList = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SP.sm};
  margin-bottom: ${SP.lg};

  ${media.mobile}   { gap: ${SP.xs}; margin-bottom: ${SP.md}; }
  ${lMedia.phoneSm} { gap: ${SP.xs}; margin-bottom: ${SP.md}; }
`;

/** 설정 한 줄 — 유리 카드가 아니라 한 단 파인 면. */
const SettingItem = styled.div`
  ${sunken()}
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: ${SP.md};
  padding: ${SP.sm} ${SP.md};

  ${media.mobile}   { padding: ${SP.sm}; flex-wrap: wrap; gap: ${SP.sm}; }
  ${lMedia.phoneSm} { padding: ${SP.xs} ${SP.sm}; flex-wrap: wrap; gap: ${SP.sm}; }
`;

const SettingLabel = styled.div`
  display: flex;
  align-items: center;
  gap: ${SP.sm};
  flex-shrink: 0;
`;

const LabelIcon = styled.span`
  font-size: ${ICON.md}px; line-height: 1;
`;

const LabelText = styled.label`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
  white-space: nowrap;
  cursor: default;
`;

const SliderWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: ${SP.sm};
  flex: 1;
  min-width: 0;
  max-width: 240px;

  ${media.mobile}   { max-width: 100%; width: 100%; flex: unset; }
  ${lMedia.phoneSm} { max-width: 100%; width: 100%; flex: unset; }
`;

const SliderTrack = styled.div`
  flex: 1;
  min-width: 0;

  display: flex; align-items: center;
  input[type="range"] { ${pixelRange()} }
`;

const SliderVal = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.blue};
  min-width: 40px;
  text-align: right;
`;

const ToggleWrapper = styled.div`
  display: flex;
  align-items: center;
  gap: ${SP.sm};
`;

/**
 * 토글 — 알약 스위치가 아니라 각진 홈에 각진 손잡이.
 * iOS식 둥근 스위치는 웹앱 문법이라 도트 UI 안에서 혼자 튄다.
 */
const ToggleSwitch = styled.div<{ $on: boolean }>`
  width: 44px; height: 22px;
  background: ${p => (p.$on ? C.blue : C.panelSunk)};
  border: ${SCALE}px solid ${C.ink};
  position: relative;
  cursor: pointer;
  flex-shrink: 0;
`;

const ToggleKnob = styled.div<{ $on: boolean }>`
  position: absolute;
  width: 16px; height: 16px;
  background: ${p => (p.$on ? C.text : C.divider)};
  border: 2px solid ${C.ink};
  top: 0;
  /* 켜면 홈 오른쪽 끝에 딱 붙는다(예전 20px 은 2px 모자라 파란 띠가 남았다) */
  left: ${p => (p.$on ? 'calc(100% - 16px)' : '0')};
`;

const ToggleLabel = styled.div<{ $on: boolean }>`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${p => (p.$on ? C.blue : C.textDim)};
  /* 볼륨 「20%」(SliderVal)와 같은 폭·오른쪽 정렬 — 줄마다 값의 오른쪽 끝이 맞는다 */
  min-width: 40px;
  text-align: right;
`;

const Select = styled.select`
  ${pixelText}
  ${pixelSelect}
  color: ${C.text};
  font-size: ${FONT.sm};
  /* 다른 줄(스위치·볼륨)과 줄 높이가 같게 — 스위치 높이에 맞춰 낮춘다 */
  box-sizing: border-box;
  height: 24px; padding-top: 0; padding-bottom: 0;

  option { background: ${C.panelSunk}; color: ${C.text}; }

  ${media.mobile} { width: 100%; }
`;

const DangerZone = styled.div`
  ${winThin('red')}
  margin-bottom: ${SP.md};
  padding: ${SP.md};

  ${media.mobile}   { padding: ${SP.sm}; margin-bottom: ${SP.sm}; }
  ${lMedia.phoneSm} { padding: ${SP.sm}; margin-bottom: ${SP.sm}; }
`;

/** uppercase eyebrow를 걷어낸 자리. 빨강은 창틀·아이콘이 지고 글자는 흰색 —
    빨간 12px 글자는 창 바탕 위에서 2.65:1 로 본문 기준(4.5)을 못 넘는다(DESIGN.md '대비'). */
const DangerLabel = styled.div`
  ${pixelBold}
  display: flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm};
  color: ${C.text};
  margin-bottom: ${SP.sm};
`;

const DangerButton = styled.button`
  ${btnThin('red')}
  ${pixelBold}
  width: 100%;
  padding: ${SP.sm};
  /* 버튼 면 위 빨간 글자는 2.00:1 — 위험 표시는 빨간 창틀이 맡는다. */
  color: ${C.text};
  font-size: ${FONT.sm};
  ${focusRing}
`;

const CloseButton = styled.button`
  ${btnThin('plain')}
  ${pixelBold}
  width: 100%;
  padding: ${SP.sm};
  color: ${C.text};
  font-size: ${FONT.sm};
  ${focusRing}
`;

const BugReportButton = styled.button`
  ${btnThin('blue')}
  ${pixelBold}
  width: 100%;
  padding: ${SP.sm};
  color: ${C.text};
  font-size: ${FONT.sm};
  margin-bottom: ${SP.md};
  ${focusRing}
`;
