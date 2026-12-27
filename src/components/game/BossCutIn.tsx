// src/components/game/BossCutIn.tsx
// 보스 등장 연출 (전 모드). gameStore의 enemies를 구독해 보스(isBoss) 등장을 감지.
//  - grand: 스토리 최종 보스(wave30 고정 에이스) → 웅장한 슬라이드 컷인 + 도발 대사
//  - light: 그 외 모든 보스(스토리 중간 보스 3·6·…·27 / 싱글·멀티) → 상단 작은 알림 배너
// 게임 루프를 막지 않는 비차단(pointer-events:none) 오버레이.
import React, { useEffect, useRef, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { LiveSprite } from '../shared/LiveSprite';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { winThin, pixelBold } from '../../styles/pixel';
import { Emoji } from '../shared/Emoji';
import { useGameStore } from '../../store/gameStore';
import { useTranslation } from '../../i18n';

interface BossCutInProps {
  chapterNumber: number | null;
  bossName?: string;
}

export const BossCutIn: React.FC<BossCutInProps> = ({ chapterNumber, bossName }) => {
  const { t } = useTranslation();
  // 보스의 그림 주소만 본다 — 적 목록을 통째로 구독하면 매 프레임 다시 그린다.
  const bossSprite = useGameStore(s => s.enemies.find(e => e.isBoss)?.sprite ?? null);
  const wave = useGameStore(s => s.wave);

  // grand: 스토리 최종 보스(wave30 고정 에이스) 웅장 컷인 / light: 그 외 모든 보스(중간 보스·싱글·멀티)
  const [tier, setTier]   = useState<'grand' | 'light' | null>(null);
  const [sprite, setSprite] = useState<string>('');
  const shownWavesRef       = useRef<Set<number>>(new Set());
  const hideTimerRef        = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // 현재 웨이브에서 아직 안 띄웠고, 보스가 등장했으면 트리거
    if (shownWavesRef.current.has(wave)) return;
    if (bossSprite === null) return;
    shownWavesRef.current.add(wave);

    // 최종 보스(스토리 wave30 + 고정 에이스 bossName) = grand, 그 외 모든 보스 = light
    const isGrand = chapterNumber !== null && !!bossName && wave === 30;
    setSprite(bossSprite);
    setTier(isGrand ? 'grand' : 'light');

    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
    hideTimerRef.current = setTimeout(() => setTier(null), isGrand ? 3400 : 1900);
  }, [bossSprite, wave, chapterNumber, bossName]);

  useEffect(() => () => {
    if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
  }, []);

  if (!tier) return null;

  // ── 라이트 배너: 중간 보스 / 싱글·멀티 모든 보스 (상단 작은 알림) ──
  if (tier === 'light') {
    const label = t('boss.incoming');
    return (
      <LightRoot>
        <LightBanner>
          {sprite && <LightArt src={sprite} alt="boss" />}
          <LightText><Emoji glyph="⚠" size={14} /> {label}</LightText>
        </LightBanner>
      </LightRoot>
    );
  }

  // ── 웅장 컷인: 스토리 최종 보스 ──
  const taunt = chapterNumber && chapterNumber >= 1 && chapterNumber <= 8
    ? t(`boss.taunt.${chapterNumber}`)
    : '';
  const warnLabel = t('boss.approaching');

  return (
    <Root>
      <Band>
        <Slashes />
        <ArtWrap>
          {sprite && <Art src={sprite} alt={bossName} />}
        </ArtWrap>
        <TextCol>
          <Warn><Emoji glyph="⚠" size={16} /> {warnLabel}</Warn>
          <BossName>{bossName}</BossName>
          {taunt && <Taunt>{t('boss.quote', { text: taunt })}</Taunt>}
        </TextCol>
      </Band>
    </Root>
  );
};

// ── animations ──────────────────────────────────────────────────────
const bandIn = keyframes`
  0%   { clip-path: inset(0 0 0 100%); }
  12%  { clip-path: inset(0 0 0 0); }
  86%  { clip-path: inset(0 0 0 0); }
  100% { clip-path: inset(50% 0 50% 0); }
`;
const artPop = keyframes`
  0%   { transform: scale(0.6) translateX(40px); opacity: 0; }
  18%  { transform: scale(1.08) translateX(0);   opacity: 1; }
  30%  { transform: scale(1) translateX(0); }
  100% { transform: scale(1) translateX(0); opacity: 1; }
`;
const slashSweep = keyframes`
  0%   { transform: translateX(-120%) skewX(-20deg); }
  100% { transform: translateX(220%)  skewX(-20deg); }
`;
const textRise = keyframes`
  0%  { transform: translateY(14px); opacity: 0; }
  100%{ transform: translateY(0);    opacity: 1; }
`;

const Root = styled.div`
  position: fixed;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  pointer-events: none;
  z-index: 1400;
  overflow: hidden;
`;

const Band = styled.div`
  position: relative;
  display: flex;
  align-items: center;
  gap: ${SP.lg};
  padding: ${SP.md} ${SP.xxl};
  min-width: 460px;
  max-width: 88vw;
  background: #3a0c14;
  border: ${SCALE}px solid ${C.gold};
  border-right: 0;
  outline: ${SCALE}px solid ${C.ink};
  animation: ${bandIn} 3.4s steps(48, end) both;
  overflow: hidden;
  /* 비스듬한 경고 줄 — 두 색을 딱 끊어 칠한다 */
  &::before {
    content: ''; position: absolute; inset: 0;
    background: repeating-linear-gradient(115deg, #5a1420 0 24px, #3a0c14 24px 48px);
  }
`;

const Slashes = styled.div`
  position: absolute;
  top: 0; left: 0; bottom: 0;
  width: 24px;
  background: rgba(255, 255, 255, 0.55);
  animation: ${slashSweep} 1.1s steps(20, end) 0.15s both;
`;

const ArtWrap = styled.div`
  position: relative;
  flex: 0 0 auto;
  width: 144px;
  height: 144px;
`;

const Art = styled(LiveSprite)`
  width: 144px;
  height: 144px;
  animation: ${artPop} 3.4s steps(48, end) both;
`;

const TextCol = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  gap: ${SP.sm};
  min-width: 0;
`;

const Warn = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
  text-shadow: 1px 1px 0 ${C.ink};
  animation: ${textRise} 0.4s steps(6, end) 0.25s both;
`;

const BossName = styled.div`
  ${pixelBold}
  font-size: ${FONT.xl};
  color: ${C.text};
  text-shadow: ${SCALE}px ${SCALE}px 0 ${C.ink};
  animation: ${textRise} 0.4s steps(6, end) 0.38s both;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const Taunt = styled.div`
  font-size: ${FONT.sm};
  color: ${C.gold};
  text-shadow: 1px 1px 0 ${C.ink};
  animation: ${textRise} 0.4s steps(6, end) 0.52s both;
`;

// ── 라이트 배너 (중간 보스 / 싱글·멀티 모든 보스) — 상단 중앙 작은 알림 ──
// grand 컷인처럼 "딱" 들어왔다 "딱" 사라지게: 빠른 in(0~9%)·홀드·빠른 out(88~100%).
const lightIn = keyframes`
  0%   { transform: translateY(-26px) scale(0.9); opacity: 0; }
  9%   { transform: translateY(0)     scale(1);   opacity: 1; }
  88%  { transform: translateY(0)     scale(1);   opacity: 1; }
  100% { transform: translateY(-14px) scale(0.95); opacity: 0; }
`;

const LightRoot = styled.div`
  position: fixed;
  top: 14px; left: 0; right: 0;
  display: flex;
  justify-content: center;
  pointer-events: none;
  z-index: 1390;
`;

const LightBanner = styled.div`
  ${winThin('gold')}
  display: flex;
  align-items: center;
  gap: ${SP.sm};
  animation: ${lightIn} 1.9s steps(40, end) both;
`;

const LightArt = styled(LiveSprite)`
  width: 72px; height: 72px;
`;

const LightText = styled.div`
  ${pixelBold}
  font-size: ${FONT.md};
  color: ${C.gold};
  text-shadow: 1px 1px 0 ${C.ink};
  white-space: nowrap;
`;
