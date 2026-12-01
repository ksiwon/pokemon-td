import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { lMedia} from '../../utils/responsive.utils';
import { Settings } from '../modals/Settings';
import { Emoji } from '../shared/Emoji';
import { useTranslation } from '../../i18n';
import { C, ICON } from '../../styles/tokens';
import { btnThin, focusRing } from '../../styles/pixel';

/**
 * 화면 오른쪽 아래에 늘 떠 있는 설정 버튼.
 * 원형 + blur 였던 걸 얇은 창틀로 바꿨다 — docs/DESIGN.md.
 */
const FloatingBtn = styled.button`
  ${btnThin('plain')}
  position: fixed;
  bottom: 12px;
  right: 12px;
  width: 36px;
  height: 36px;
  padding: 0;
  color: ${C.text};
  font-size: ${ICON.lg}px;
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
  touch-action: manipulation;
  ${focusRing}

  /* 스토리 연출처럼 화면 전체를 쓰는 장면에서는 숨는다(useImmersive). */
  body[data-immersive] & { display: none; }

  ${lMedia.phoneSm} {
    width: 32px;
    height: 32px;
    font-size: ${ICON.md}px;
    bottom: 8px;
    right: 8px;
  }
`;

/**
 * 화면 전체를 쓰는 장면(스토리 오프닝·엔딩)이 떠 있는 동안 설정 버튼을 숨긴다.
 * 그런 장면은 오른쪽 아래에 "다음 ▶" 을 두는데, 떠 있는 버튼이 그 글자를 덮는다.
 * 여러 장면이 겹쳐도 되게 개수를 센다.
 */
let immersiveCount = 0;
export function useImmersive(): void {
  useEffect(() => {
    immersiveCount += 1;
    document.body.dataset.immersive = '1';
    return () => {
      immersiveCount -= 1;
      if (immersiveCount <= 0) { immersiveCount = 0; delete document.body.dataset.immersive; }
    };
  }, []);
}

export const FloatingSettings: React.FC = () => {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);

  return (
    <>
      <FloatingBtn onClick={() => setShow(true)} title={t('settings.title')}>
        <Emoji glyph="⚙️" size={18} />
      </FloatingBtn>
      {show && <Settings onClose={() => setShow(false)} />}
    </>
  );
};
