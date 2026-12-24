// src/components/game/WaveBanner.tsx
// 웨이브가 시작될 때 판 위쪽에 잠깐 뜨는 이름표. 보스 웨이브는 BossCutIn 이 대신 알린다.
import React, { useEffect, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { useGameStore } from '../../store/gameStore';
import { useTranslation } from '../../i18n';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { pixelBold } from '../../styles/pixel';

export const WaveBanner: React.FC = () => {
  const { t } = useTranslation();
  const active = useGameStore(s => s.isWaveActive), wave = useGameStore(s => s.wave);
  const [show, setShow] = useState<number | null>(null);
  const was = useRef(active);
  useEffect(() => {
    if (active && !was.current) setShow(wave);
    was.current = active;
  }, [active, wave]);
  useEffect(() => {
    if (show === null) return;
    const id = setTimeout(() => setShow(null), 1500);
    return () => clearTimeout(id);
  }, [show]);
  if (show === null) return null;
  return <Strip key={show} aria-hidden><Word>{t('hud.wave')}</Word><Num>{show}</Num></Strip>;
};

const slide = keyframes`
  0%   { clip-path: inset(0 50% 0 50%); }
  14%  { clip-path: inset(0 0 0 0); }
  84%  { clip-path: inset(0 0 0 0); }
  100% { clip-path: inset(50% 0 50% 0); }
`;
/* 판 가운데를 가로지르는 검은 띠 — 금색 줄 두 개가 위아래를 두른다. */
const Strip = styled.div`
  position: absolute; left: 0; right: 0; top: 34%;
  z-index: 30; pointer-events: none;
  display: flex; align-items: baseline; justify-content: center; gap: ${SP.md};
  padding: ${SP.md} 0;
  background: ${C.ink}cc;
  border-top: ${SCALE}px solid ${C.gold}; border-bottom: ${SCALE}px solid ${C.gold};
  animation: ${slide} 1.5s steps(18, end) both;
  @media (prefers-reduced-motion: reduce) { animation: none; }
`;
const Word = styled.span`
  ${pixelBold}
  font-size: ${FONT.lg}; color: ${C.text}; text-shadow: ${SCALE}px ${SCALE}px 0 ${C.ink};
`;
const Num = styled(Word)`font-size: ${FONT.display}; color: ${C.gold};`;
