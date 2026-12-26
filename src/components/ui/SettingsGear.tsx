import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import styled from 'styled-components';
import { Settings } from '../modals/Settings';
import { Emoji } from '../shared/Emoji';
import { useTranslation } from '../../i18n';
import { C } from '../../styles/tokens';
import { btnThin, focusRing } from '../../styles/pixel';

/**
 * 설정 — 화면 상단 바(ScreenTopBar)의 오른쪽 끝에 놓는다.
 * 예전엔 오른쪽 아래에 떠 있어 목록과 안내 글을 덮었다. 메인 메뉴의 톱니와 같은 자리다.
 */
const GearBtn = styled.button`
  ${btnThin('plain')}
  flex: 0 0 auto;
  width: 36px; height: 36px; padding: 0;
  color: ${C.text};
  display: flex; justify-content: center; align-items: center;
  touch-action: manipulation;
  ${focusRing}
`;

export const SettingsGear: React.FC = () => {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);

  return (
    <>
      <GearBtn type="button" onClick={() => setShow(true)} title={t('settings.title')} aria-label={t('settings.title')}>
        <Emoji glyph="⚙️" size={18} />
      </GearBtn>
      {/* 상단 바는 쌓임 맥락(sticky · z-index 20)이라 창을 그 안에 그리면 화면의 다른 창 아래로 깔린다. */}
      {show && createPortal(<Settings onClose={() => setShow(false)} />, document.body)}
    </>
  );
};
