// src/components/shared/LiveSprite.tsx
// 움직이는 도트 스프라이트(HTML 화면용). 한 장짜리를 먼저 세우고, 움직이는 판이 도착하면 갈아 끼운다.
// 크기는 바깥에서 styled(LiveSprite) 로 정한다 — 안쪽 그림은 96칸 상자에 대한 비율로 놓여 두 판의 도트 크기가 같다.
// 전투판(캔버스)은 game/render/spriteArt.ts 가 따로 그린다.
import React, { useEffect, useState } from 'react';
import styled from 'styled-components';
import { C } from '../../styles/tokens';
import { animatedSpriteUrl } from '../../game/render/spriteArt';

const known = new Map<string, { w: number; h: number } | null>();
const calm = () => typeof window !== 'undefined' && (
  !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  || !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData);

interface Props { src: string; alt?: string; className?: string; style?: React.CSSProperties; /** 멈춰 세운다(기절 등). */ still?: boolean; /** 발끝이 아니라 칸 한가운데에 맞춘다(초상 칸). */ center?: boolean }

/** 움직이는 판의 크기. 아직 못 받았거나 없으면 null. */
function useMoving(url: string | undefined) {
  const [, redraw] = useState(0);
  useEffect(() => {
    if (!url || known.has(url) || calm()) return;
    let on = true;
    const im = new Image();
    im.onload = () => { known.set(url, { w: im.naturalWidth, h: im.naturalHeight }); if (on) redraw(n => n + 1); };
    im.onerror = () => { known.set(url, null); };
    im.src = url;
    return () => { on = false; };
  }, [url]);
  return url ? known.get(url) ?? null : null;
}
// 상자를 넘는 큰 종은 통째로 줄인다
const place = (s: { w: number; h: number }, center?: boolean) => {
  const z = Math.min(1, 104 / Math.max(s.w, s.h));
  return { w: (s.w * z) / 96, h: (s.h * z) / 96, bottom: (Math.max(0, 96 - s.h * z) / 96) * (center ? 0.5 : 0.28) };
};
/** 상자 꼭대기에서 머리끝까지의 빈 틈(상자 높이에 대한 비율) — 체력바를 머리 바로 위에 붙일 때 쓴다. 움직이는 판이 아직 없으면 기본값. */
export function headGap(src: string): number {
  const url = animatedSpriteUrl(src), s = url ? known.get(url) : null;
  if (!s) return 0.12;
  const p = place(s);
  return Math.max(0, 1 - p.h - p.bottom);
}

export const LiveSprite: React.FC<Props> = ({ src, alt = '', className, style, still, center }) => {
  const url = still ? undefined : animatedSpriteUrl(src);
  const size = useMoving(url);
  if (!size || !url) return <Box className={className} style={style}><Still src={src} alt={alt} draggable={false} /></Box>;
  const p = place(size, center);
  return (
    <Box className={className} style={style}>
      <Moving src={url} alt={alt} draggable={false} style={{ width: `${p.w * 100}%`, bottom: `${p.bottom * 100}%` }} />
    </Box>
  );
};

/* 가운데 정렬이 기본 — 옛 <img> 가 text-align:center 로 가운데 서던 자리를 그대로 대신한다. */
const Box = styled.span`
  display: block; position: relative; flex-shrink: 0; margin: 0 auto;
`;
/* 외곽선은 흐림 없는 1px 그림자 네 장 — 밝은 바탕에서도 윤곽이 또렷하다. */
const outline = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([x, y]) => `drop-shadow(${x}px ${y}px 0 ${C.ink})`).join(' ');
const Still = styled.img`
  position: absolute; inset: 0; width: 100%; height: 100%;
  object-fit: contain; image-rendering: pixelated;
  filter: saturate(1.18) contrast(1.06) ${outline};
`;
const Moving = styled.img`
  position: absolute; left: 50%; height: auto; max-width: none;
  transform: translateX(-50%);
  image-rendering: pixelated;
  filter: saturate(1.18) contrast(1.06) ${outline};
`;
