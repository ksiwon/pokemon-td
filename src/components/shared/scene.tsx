// src/components/shared/scene.tsx
// ─────────────────────────────────────────────────────────────────────────────
// 랜딩(로그인·메인 메뉴)을 '장면'으로 만드는 조각들.
//
// 잘 만든 도트 게임의 타이틀·메뉴는 UI 뒤에 게임 세계가 살아 있다. 창틀만 늘어놓으면
// 색을 아무리 맞춰도 관리자 화면으로 읽힌다 — 화면에 **게임의 그림**이 한 장도 없기 때문이다.
// 여기서는 게임이 이미 쓰는 자산(도트 스프라이트)만으로 그 자리를 채운다.
//
//  · SpriteParade  — 야생 포켓몬이 화면 아래를 줄지어 지나간다(타워 디펜스의 '행렬').
//  · SpritePortrait — 버튼 안의 초상 칸. 아이콘 칩 대신 실제 스프라이트를 세운다.
//
// 스프라이트는 **정수 배율로만** 그린다(원본 96px → 96px 또는 192px). 어중간하게 줄이면
// 도트가 뭉개져 사진처럼 보인다. 작은 칸에는 줄이지 않고 가운데를 잘라 넣는다.
// ─────────────────────────────────────────────────────────────────────────────

import React, { useMemo } from 'react';
import styled, { css, keyframes } from 'styled-components';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { backdrop, LANDING_MAP, pixelBold, shadowLg, unscale } from '../../styles/pixel';
import { LiveSprite } from './LiveSprite';
import { media, lMedia } from '../../utils/responsive.utils';

/** PokeAPI 도트 스프라이트(정면, 96×96). 게임 안에서 쓰는 것과 같은 그림이다. */
export const frontSprite = (id: number): string =>
  `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/${id}.png`;

const SPRITE = 96;

// ─── 행렬 ────────────────────────────────────────────────────────────────────

/** 길 위에서 흔히 만나는 얼굴들 — 초반 도로의 야생 포켓몬 위주(전설·최종 진화는 뺀다). */
const WILD = [
  10, 13, 16, 19, 21, 23, 27, 29, 32, 41, 43, 46, 48, 50, 52, 54, 56, 58, 60, 69, 74, 77, 79, 84,
  161, 163, 165, 167, 177, 179, 187, 191, 194, 204, 209, 216, 220, 231,
  261, 263, 265, 270, 273, 276, 285, 293, 300, 304, 309, 316, 322,
  396, 399, 401, 403, 406, 412, 418, 420, 427, 431, 434, 449,
];

function pickSome(n: number): number[] {
  const pool = WILD.slice();
  const out: number[] = [];
  while (out.length < n && pool.length) out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  return out;
}

/** 화면 폭보다 넉넉히 길게 — 오른쪽 밖에서 들어와 왼쪽 밖으로 나간다. */
const march = keyframes`
  from { transform: translateX(0); }
  to   { transform: translateX(calc(-100vw - ${SPRITE * 2}px)); }
`;
/** 걸음 — 한 박자에 도트 한 칸(SCALE)씩 들썩인다. 부드럽게 흔들리지 않는다. */
const hop = keyframes`
  0%, 49%   { translate: 0 0; }
  50%, 100% { translate: 0 -${SCALE}px; }
`;

interface ParadeProps {
  /** 줄 세울 마릿수. */
  count?: number;
  /** 화면 전체 아래(fixed)에 깔지, 부모 상자 아래(absolute)에 깔지. */
  anchor?: 'viewport' | 'parent';
  className?: string;
}

/**
 * 야생 포켓몬 행렬. 장식이다(aria-hidden, 클릭 통과).
 *
 * 움직임을 줄여 달라는 기기에서는 걷지 않고 화면 안에 띄엄띄엄 서 있다 —
 * 기본 상태가 곧 최종 상태여야 한다는 규칙(DESIGN.md '모션')대로, 서 있는 자리가 기본이다.
 */
export const SpriteParade = ({ count = 7, anchor = 'viewport', className }: ParadeProps) => {
  const ids = useMemo(() => pickSome(count), [count]);
  // 한 바퀴 도는 시간. 마릿수와 무관하게 걸음 속도가 같도록 화면 폭 기준 한 값으로 둔다.
  const LOOP = 46;
  return (
    <Lane aria-hidden $anchor={anchor} className={className}>
      {ids.map((id, i) => (
        <Walker
          key={id}
          style={{
            // 줄 간격 — 한 바퀴를 마릿수로 나눠 균등하게 흩는다(음수 지연 = 처음부터 화면 안에 있다).
            animationDelay: `${-(LOOP / ids.length) * i}s, ${-(i % 2) * 0.3}s`,
            // 걷지 않을 때(모션 축소) 서 있을 자리
            left: `${((i + 0.5) / ids.length) * 100}%`,
          }}
          $loop={LOOP}
        >
          <LiveSprite src={frontSprite(id)} style={{ width: SPRITE, height: SPRITE }} />
        </Walker>
      ))}
    </Lane>
  );
};

const Lane = styled.div<{ $anchor: 'viewport' | 'parent' }>`
  position: ${p => (p.$anchor === 'viewport' ? 'fixed' : 'absolute')};
  left: 0; right: 0; bottom: 0;
  height: ${SPRITE}px;
  /* 스크림(-2)보다는 위, 내용보다는 아래 */
  z-index: -1;
  overflow: hidden;
  pointer-events: none; user-select: none;

  /* 메뉴 맨 아래 칸에 닿지 않을 만큼 높은 화면에만 세운다(「이어하기」 한 줄이 더 붙은 때까지 셈한 값). */
  ${p => p.$anchor === 'viewport' && css`
    @media (max-height: 979px) { display: none; }
    @media (min-width: 1600px) and (max-height: 1239px) { display: none; }
    ${media.tablet} { display: none; }
  `}
  ${lMedia.phoneSm} { display: none; }
  ${p => p.$anchor === 'parent' && unscale}
`;

const Walker = styled.div<{ $loop: number }>`
  position: absolute; bottom: 0;
  width: ${SPRITE}px; height: ${SPRITE}px;
  margin-left: -${SPRITE / 2}px;

  @media (prefers-reduced-motion: no-preference) {
    /* 걸을 때는 오른쪽 밖에서 출발한다(서 있을 자리 left 는 무시) */
    left: 100% !important; margin-left: 0;
    animation:
      ${march} ${p => p.$loop}s linear infinite,
      ${hop} 0.6s steps(1, end) infinite;
  }
`;

// ─── 초상 칸 ─────────────────────────────────────────────────────────────────

/**
 * 버튼·창 안의 초상 칸 — 파인 면 위에 스프라이트 한 마리.
 *
 * `lg`(96px)는 스프라이트 원본 크기 그대로, `md`(72px)·`sm`(56px)은 **줄이지 않고**
 * 가운데를 잘라 넣는다(스프라이트 그림은 사방에 여백이 있어 잘려도 몸통은 남는다).
 */
export const SpritePortrait = ({ id, size = 'lg', className }: { id: number; size?: 'sm' | 'md' | 'lg'; className?: string }) => (
  <Portrait $size={size} className={className} aria-hidden>
    <LiveSprite center src={frontSprite(id)} style={{ width: SPRITE, height: SPRITE }} />
  </Portrait>
);

const PORTRAIT = { sm: 56, md: 72, lg: 96 } as const;

const Portrait = styled.span<{ $size: 'sm' | 'md' | 'lg' }>`
  flex: 0 0 auto;
  display: block; position: relative; overflow: hidden;
  width: ${p => PORTRAIT[p.$size]}px; height: ${p => PORTRAIT[p.$size]}px;
  background: ${C.panelSunk};
  border: ${SCALE}px solid ${C.ink};
  box-shadow: inset 0 ${SCALE}px 0 ${C.ink};
  > span {
    ${unscale}
    position: absolute; left: 50%; top: 50%;
    /* 테두리 안쪽 기준 가운데. 스프라이트는 아래쪽에 서 있으므로 살짝 올려 잡는다. */
    margin: -${SPRITE / 2 + SCALE}px 0 0 -${SPRITE / 2}px;
  }
`;

// ─── 기다리는 화면 ───────────────────────────────────────────────────────────

/** 기다리는 동안 제자리에서 걷는 얼굴들 — 누가 나올지는 그때그때 다르다. */
const WAITERS = [25, 133, 175, 172, 39, 54, 104, 183, 393, 403];

/**
 * 기다리는 화면(로그인 확인 · 포켓몬/맵 불러오기). 앱에서 가장 먼저 보이는 면이다.
 *
 * 예전엔 남색 단색 위에 글자 한 줄이었다. 맵 배경을 깔고 스프라이트 한 마리가 제자리에서
 * 걷는다 — '멈춘 화면'이 아니라 '준비 중인 게임'으로 읽히게.
 */
export const LoadingScreen = ({ title, children, zIndex = 9999 }: { title: React.ReactNode; children?: React.ReactNode; zIndex?: number }) => {
  const id = useMemo(() => WAITERS[Math.floor(Math.random() * WAITERS.length)], []);
  return (
    <LoadingRoot style={{ zIndex }}>
      <Hopper src={frontSprite(id)} alt="" width={SPRITE} height={SPRITE} draggable={false} />
      <LoadingTitle>{title}</LoadingTitle>
      {children}
    </LoadingRoot>
  );
};

const fadeIn = keyframes`from { opacity: 0; } to { opacity: 1; }`;

const LoadingRoot = styled.div`
  position: fixed; inset: 0;
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: ${SP.md};
  ${backdrop(LANDING_MAP, 'scene')}
  animation: ${fadeIn} 0.3s ease-out;
`;

const Hopper = styled.img`
  image-rendering: pixelated;
  margin-bottom: -${SP.sm};
  @media (prefers-reduced-motion: no-preference) {
    animation: ${hop} 0.5s steps(1, end) infinite;
  }
`;

const LoadingTitle = styled.h1`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl}; color: ${C.text};
  margin: 0; text-align: center;
`;
