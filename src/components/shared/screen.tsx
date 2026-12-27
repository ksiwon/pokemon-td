// src/components/shared/screen.tsx
//
// 전체 화면(모달이 아닌 라우트 화면)의 공통 껍데기.
//
// 왜 필요했나 — 같은 역할의 조각이 화면마다 따로 선언돼 있었다.
//   `Root` 17곳 · `Title` 16곳 · `TopBar` 10곳 · `BackBtn` 11곳 · `Body` 9곳.
// 값은 토큰에서 가져오니 색은 안 갈렸는데, **여백 조합이 갈렸다.** 실측한 본문 여백:
//
//   xl lg xxl (미니 포켓 허브·퀴즈 허브)   xl md xxl (퀴즈 진행·속도전 로비)
//   lg md xxl (속도전 방)                  xl lg     (멀티 로비)
//   lg lg xl  (메인 메뉴)
//
// 좌우가 lg(16)인 화면과 md(12)인 화면이 섞여 있어서, 화면을 오갈 때 내용 좌변이
// 미세하게 흔들렸다. 상단 바도 어떤 화면은 태블릿 브레이크포인트가 있고 어떤 화면은
// 없어서 iPad에서 헤더 높이가 화면마다 달랐다.
//
// 그래서 **여백을 컴포넌트가 소유한다.** 화면은 여백을 정하지 않고 이 껍데기를 쓴다.
// 예외가 필요하면 `styled(ScreenBody)` 로 덧쓰되, 그건 예외라는 뜻이다.

import React from 'react';
import styled from 'styled-components';
import { ChevronLeft } from 'lucide-react';
import { C, FONT, ICON, SP, SCALE } from '../../styles/tokens';
import { hudBar, menuScale, btnThin, pixelText, pixelBold, focusRing, backdrop, BackdropTone } from '../../styles/pixel';
import { media } from '../../utils/responsive.utils';

/**
 * 화면 바깥 틀. 배경·글꼴·세로 배치만 책임진다.
 *
 * 바탕은 단색이 아니라 **게임 맵**이다(pixel.ts backdrop). 예전엔 로그인·스토리만 맵을 깔고
 * 나머지는 남색 단색이어서, 화면을 넘길 때마다 게임 밖으로 나온 것처럼 보였다.
 *  · `$map`  — 깔 맵(썸네일 파일 이름). 화면 성격에 맞춰 고른다.
 *  · `$tone` — 'scene'(랜딩: 맵이 장면으로 읽힌다) / 'quiet'(기본: 글이 많은 화면).
 */
export const Screen = styled.div<{ $map?: string; $tone?: BackdropTone }>`
  ${pixelText}
  min-height: 100vh;
  color: ${C.text};
  display: flex;
  flex-direction: column;
  position: relative;
  ${p => backdrop(p.$map, p.$tone ?? 'quiet')}
`;

/**
 * 상단 바 — [뒤로] · [제목] · [우측 슬롯] 3분할.
 * 양옆 칸의 폭을 같게 잡아 제목이 화면 한가운데에 온다. 자리가 모자라면 양옆은 제 폭만 갖고 제목이 줄어든다.
 * 세 단계 반응형을 여기 한 곳에만 둔다(화면마다 있고 없고가 갈리던 자리).
 *
 * 스크롤해도 위에 붙어 있다(sticky). 바깥 틀에 `overflow: hidden` 을 주면 떨어지므로 `clip` 을 쓴다.
 */
export const ScreenTopBar = styled.header`
  ${hudBar}
  ${menuScale}
  display: grid;
  grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(max-content, 1fr);
  align-items: center;
  & > :first-child { justify-self: start; }
  & > :last-child { justify-self: end; }
  gap: ${SP.md};
  padding: ${SP.sm} ${SP.lg};
  position: sticky;
  top: 0;
  z-index: 20;

  ${media.tablet} { padding: ${SP.sm} ${SP.md}; gap: ${SP.sm}; }
  ${media.mobile} { padding: ${SP.xs} ${SP.sm}; gap: ${SP.xs}; }
`;

/**
 * 화면 제목.
 * 예전엔 본문과 같은 12px이라 제목으로 읽히지 않았다 — 16px(FONT.md)로 한 칸 올린다.
 * 좁은 화면에서는 뒤로가기·우측 슬롯에 자리를 내주려고 12px로 내려간다.
 */
export const ScreenTitle = styled.h1`
  ${pixelBold}
  margin: 0;
  font-size: ${FONT.md};
  color: ${C.gold};
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;

  ${media.mobile} { font-size: ${FONT.sm}; }
`;

/**
 * 뒤로가기 버튼 몸통. 보통은 아래 `ScreenBack` 을 쓴다.
 * 좁은 화면(≤480)에서는 글자(`.back-text`)를 접고 화살표만 남긴다 — 예전엔 이 규칙이
 * 맵 선택·스토리에만 따로 있어서, 같은 폰에서 멀티 화면만 '← 뒤로 가기' 글자를 다 보였다.
 */
export const ScreenBackBtn = styled.button`
  ${btnThin('plain')}
  ${pixelBold}
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: ${SP.xs};
  padding: ${SP.xs} ${SP.sm};
  font-size: ${FONT.sm};
  color: ${C.text};
  white-space: nowrap;
  ${focusRing}
  svg { flex-shrink: 0; }

  ${media.mobile} { .back-text { display: none; } }
`;

/**
 * 뒤로가기 — 방향은 lucide 화살표가, 뜻은 글자가 맡는다(DESIGN.md: 라벨에 `←` 글리프를 붙이지 않는다).
 * 좁은 화면에서는 글자를 접으므로 `aria-label` 로 이름을 남긴다.
 */
export const ScreenBack: React.FC<{ onClick: () => void; label: string }> = ({ onClick, label }) => (
  <ScreenBackBtn type="button" onClick={onClick} aria-label={label}>
    <ChevronLeft size={ICON.md} aria-hidden />
    <span className="back-text">{label}</span>
  </ScreenBackBtn>
);

/**
 * 본문. **화면 여백의 단일 출처.**
 * 폭 상한 960px은 도트 UI에서 한 줄이 너무 길어지지 않게 하는 값이고,
 * 아래 여백이 위보다 큰 건 스크롤 끝에서 마지막 항목이 화면 밑변에 붙지 않게 하려는 것.
 */
export const ScreenBody = styled.main<{ $narrow?: boolean }>`
  ${menuScale}
  flex: 1;
  width: 100%;
  /* 읽는 화면(퀴즈 문제·속도전)은 한 줄이 길면 눈이 되돌아오기 힘들어 좁게 쓴다. */
  max-width: ${p => (p.$narrow ? '620px' : '960px')};
  margin: 0 auto;
  padding: ${SP.xl} ${SP.lg} ${SP.xxl};
  display: flex;
  flex-direction: column;
  gap: ${SP.lg};

  ${media.tablet} { padding: ${SP.lg} ${SP.md} ${SP.xl}; gap: ${SP.md}; }
  ${media.mobile} { padding: ${SP.md} ${SP.sm} ${SP.xl}; gap: ${SP.md}; }
`;

/** 본문 안의 구획 제목. 오른쪽으로 선이 이어져 구획을 연다. */
export const SectionLabel = styled.div`
  ${pixelBold}
  display: flex;
  align-items: center;
  gap: ${SP.sm};
  margin-top: ${SP.xs};
  font-size: ${FONT.sm};
  color: ${C.gold};

  &::after {
    content: '';
    flex: 1;
    height: ${SCALE}px;
    background: ${C.divider};
  }
`;

/** 목록이 비었을 때. 문구만 넘기면 된다. */
export const EmptyState = styled.div`
  ${pixelText}
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${SP.sm};
  padding: ${SP.xxl} ${SP.lg};
  font-size: ${FONT.sm};
  color: ${C.textDim};
  text-align: center;
  word-break: var(--word-break);
`;
