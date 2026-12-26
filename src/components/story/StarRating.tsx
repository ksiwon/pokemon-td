// src/components/story/StarRating.tsx
import React from 'react';
import styled from 'styled-components';
import { C, ICON } from '../../styles/tokens';

export const StarRating: React.FC<{ stars: number; max?: number }> = ({ stars, max = 3 }) => (
  <Row role="img" aria-label={`${stars}/${max}`}>
    {Array.from({ length: max }, (_, i) => <Star key={i} $filled={i < stars}>★</Star>)}
  </Row>
);

const Row = styled.div`display: flex; gap: 2px;`;
const Star = styled.span<{ $filled: boolean }>`
  font-size: ${ICON.md}px;
  color: ${p => (p.$filled ? C.gold : C.divider)};
  line-height: 1.3;
`;
