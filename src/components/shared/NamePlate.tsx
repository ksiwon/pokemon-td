// src/components/shared/NamePlate.tsx
//
// 이름표 — [칭호] 이름 을 테두리로 두른 것. 꾸미기 상점에서 산 것이 실제로 보이는 유일한 자리다.
// 메인 메뉴 상단, 멀티 로비의 참가자 줄, 멀티 결과 창이 **같은 컴포넌트**를 쓴다 —
// 자리마다 따로 그리면 어디서는 칭호가 보이고 어디서는 안 보이게 된다.
//
// 남의 이름표를 그릴 때는 그 값이 방 데이터에서 온 것이라 믿을 수 없다. sanitizeLook 을
// 거쳐 모르는 칭호·테두리는 기본으로 떨어뜨린 뒤 넘길 것.

import React from 'react';
import styled from 'styled-components';
import { useTranslation } from '../../i18n';
import { DEFAULT_FRAME } from '../../data/cosmetics';
import { C, FONT, SP } from '../../styles/tokens';
import { winThin, pixelText, pixelBold, WinColor } from '../../styles/pixel';

interface NamePlateProps {
  name: string;
  title?: string | null;
  frame?: WinColor;
  /** 이름이 길 때 자를 폭(px). */
  maxNameWidth?: number;
  className?: string;
}

export const NamePlate: React.FC<NamePlateProps> = ({ name, title, frame = DEFAULT_FRAME, maxNameWidth = 140, className }) => {
  const { t } = useTranslation();
  // 꾸민 게 없으면 틀을 두르지 않는다 — 기본 상태의 이름은 지금까지처럼 글자만 보인다.
  const plain = frame === DEFAULT_FRAME && !title;
  return (
    <Plate className={className} $frame={frame} $plain={plain}>
      {title && <Title>{t(`cosmetics.titles.${title}`)}</Title>}
      <Name style={{ maxWidth: maxNameWidth }}>{name}</Name>
    </Plate>
  );
};

const Plate = styled.span<{ $frame: WinColor; $plain: boolean }>`
  ${p => (p.$plain ? '' : winThin(p.$frame))}
  display: inline-flex; align-items: baseline; gap: ${SP.xs};
  min-width: 0; max-width: 100%;
  vertical-align: middle;
`;

const Title = styled.span`
  ${pixelBold}
  flex: 0 0 auto;
  font-size: ${FONT.sm}; color: ${C.gold};
  white-space: nowrap;
`;

const Name = styled.span`
  ${pixelText}
  min-width: 0;
  font-size: ${FONT.sm}; color: ${C.text};
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
`;
