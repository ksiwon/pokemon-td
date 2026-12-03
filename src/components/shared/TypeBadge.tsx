// src/components/shared/TypeBadge.tsx
//
// 포켓몬 타입 표시 — 한 곳에서만 그린다.
//
// 예전에는 serebii 의 BW 타입 GIF(`NORMAL` `FAIRY` 같은 영문 대문자 그림)를 네 화면이
// 각자 다른 높이(18·14·12px)로 끌어다 썼다. 원본이 14px이라 18px은 1.29배 — 도트가
// 칸마다 다른 굵기로 뭉개졌고, 한글 UI 속 영문 대문자 배지는 DESIGN.md 금지 목록에 있다.
// 외부 서버에 기대니 오프라인에서는 빈 칸이 됐다.
//
// 그래서 **타입 색은 `TYPE_COLOR`, 이름은 번역 문자열**로 직접 그린다.
//   · 글자는 언제나 `C.text` — 타입 색(전기 노랑·페어리 분홍) 위에 흰 글자를 얹으면
//     대비가 무너진다. 색은 왼쪽 네모(견본)가 진다(DESIGN.md '대비': 색은 테두리와 아이콘이).
//   · 크기는 정수 배율: 견본 12px + 먹 테두리 SCALE.

import React from 'react';
import styled, { css } from 'styled-components';
import { C, FONT, SP, SCALE, TYPE_COLOR } from '../../styles/tokens';
import { pixelBold } from '../../styles/pixel';
import { useTranslation } from '../../i18n';

export type TypeBadgeVariant = 'chip' | 'inline' | 'swatch';

export interface TypeBadgeProps {
  /** 영문 타입 키(`fire` `water` …). 대소문자 무관. */
  type: string;
  /**
   * - `chip`(기본): 파인 면 + 먹 테두리 안에 [견본 + 이름]. 카드·목록의 독립 배지.
   * - `inline`: 테두리 없이 [견본 + 이름]. 툴팁·글줄 안처럼 높이를 아껴야 하는 자리.
   * - `swatch`: 견본 네모만. 옆에 이미 타입 이름이 적혀 있는 자리(시너지 목록).
   */
  variant?: TypeBadgeVariant;
  className?: string;
}

/** 견본 한 변(px). 12px 글자와 같은 높이. */
const SWATCH = 12;

export const TypeBadge: React.FC<TypeBadgeProps> = ({ type, variant = 'chip', className }) => {
  const { t } = useTranslation();
  const key = type.toLowerCase();
  const color = TYPE_COLOR[key] ?? C.plain;
  const label = (() => {
    const k = `types.${key}`;
    const s = t(k);
    return s === k ? type : s;
  })();

  if (variant === 'swatch') {
    return <Swatch className={className} $c={color} role="img" aria-label={label} title={label} />;
  }
  return (
    <Badge className={className} $variant={variant}>
      <Swatch $c={color} aria-hidden="true" />
      {label}
    </Badge>
  );
};

const Swatch = styled.span<{ $c: string }>`
  display: inline-block;
  flex-shrink: 0;
  width: ${SWATCH}px;
  height: ${SWATCH}px;
  box-sizing: border-box;
  background: ${p => p.$c};
  border: ${SCALE}px solid ${C.ink};
`;

const Badge = styled.span<{ $variant: TypeBadgeVariant }>`
  ${pixelBold}
  display: inline-flex;
  align-items: center;
  gap: ${SP.xs};
  font-size: ${FONT.sm};
  color: ${C.text};
  white-space: nowrap;
  vertical-align: middle;

  ${p => p.$variant === 'chip' && css`
    background: ${C.panelSunk};
    border: ${SCALE}px solid ${C.ink};
    padding: ${SP.xs} ${SP.sm};
  `}
`;
