// src/components/shared/DiffBadge.tsx
//
// 맵 난이도 배지 — 맵 선택·AI 대전 준비·유저 대전 방이 같이 쓴다.
//
// 예전엔 같은 '난이도'가 화면마다 다르게 생겼다. 맵 선택은 얇은 창틀 + 동그라미 아이콘에
// '어려움'이 금색, AI 대전 맵 격자는 2px 테두리·세로 여백 0의 파인 칸에 '어려움'이 주황.
// 화면을 넘기면 같은 맵의 난이도 색이 바뀌었다.
//
// 규칙:
//   · 색은 `DIFF_COLOR` 한 표. '어려움'은 주황 — DESIGN.md 의 '경고·중간 난이도' 색.
//     금색은 브랜드·선택 표시라 난이도에 쓰지 않는다.
//   · 글자는 `C.text`. 액센트 색 12px 글자는 어느 면 위에서도 4.5:1 을 못 넘는 게 많다
//     (빨강 2.65·파랑 4.05·주황 3.22, 창 바탕 기준). 색은 왼쪽 견본 네모가 진다 — `TypeBadge` 와 같은 문법.

import React from 'react';
import styled, { css } from 'styled-components';
import { useTranslation } from '../../i18n';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { pixelBold } from '../../styles/pixel';
import { lMedia } from '../../utils/responsive.utils';

export type MapDifficulty = 'easiest' | 'easy' | 'medium' | 'hard' | 'expert';

/** 난이도 → 색. 맵 카드의 안쪽 띠·필터 견본·배지 견본이 모두 이 표를 쓴다. */
export const DIFF_COLOR: Record<MapDifficulty, string> = {
  easiest: C.plain,
  easy:    C.green,
  medium:  C.blue,
  hard:    C.orange,
  expert:  C.red,
};

export const DIFFICULTIES = Object.keys(DIFF_COLOR) as MapDifficulty[];

export const diffColor = (d: string): string => DIFF_COLOR[d as MapDifficulty] ?? C.plain;

/** 현재 언어의 난이도 이름(번역이 없으면 키 그대로). */
export function useDiffLabel(): (difficulty: string) => string {
  const { t } = useTranslation();
  return d => {
    const k = `mapSelector.${d}`;
    const s = t(k);
    return s === k ? d : s;
  };
}

/** 난이도 견본 — 12px 네모 + 먹 테두리. 필터 버튼 안에서도 쓴다. */
export const DiffSwatch = styled.span<{ $d: string }>`
  display: inline-block;
  flex-shrink: 0;
  width: 12px;
  height: 12px;
  box-sizing: border-box;
  background: ${p => diffColor(p.$d)};
  border: ${SCALE}px solid ${C.ink};
`;

export interface DiffBadgeProps {
  difficulty: string;
  /** 폰 가로(높이 ≤520)에서 글자를 접고 견본만 남긴다 — 칸이 64px뿐인 맵 격자용. */
  squeeze?: boolean;
  className?: string;
}

export const DiffBadge: React.FC<DiffBadgeProps> = ({ difficulty, squeeze, className }) => {
  const label = useDiffLabel()(difficulty);
  return (
    <Badge className={className} title={label} $squeeze={!!squeeze}>
      <DiffSwatch $d={difficulty} aria-hidden="true" />
      <span className="diff-label">{label}</span>
    </Badge>
  );
};

const Badge = styled.span<{ $squeeze: boolean }>`
  ${pixelBold}
  display: inline-flex;
  align-items: center;
  gap: ${SP.xs};
  padding: ${SP.xs} ${SP.sm};
  background: ${C.panelSunk};
  border: ${SCALE}px solid ${C.ink};
  font-size: ${FONT.sm};
  color: ${C.text};
  white-space: nowrap;

  /* 폰 가로의 맵 격자는 칸 높이가 64px뿐이다 — 글자를 접고 견본만 남긴다. */
  ${p => p.$squeeze && css`
    ${lMedia.phoneSm} {
      padding: ${SP.xs};
      .diff-label { display: none; }
    }
  `}
`;
