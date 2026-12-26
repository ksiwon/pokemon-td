// src/components/story/StoryProp.tsx
// 이야기의 중심 물건 셋 — 4시 14분에 멈춘 시계, 배지 케이스, 무지개 깃털. 도트를 코드로 찍는다(그림 파일 없음).
import React, { useEffect, useRef } from 'react';
import styled, { css, keyframes } from 'styled-components';
import type { StoryPropSpec } from '../../data/storyChapters';

type Put = (x: number, y: number, color: string) => void;
interface Art { w: number; h: number; paint: (put: Put) => void }

const INK = '#1b1626';
/** 빨강 · 주황 · 노랑 · 초록 · 파랑 · 남색 · 보라 · 칠색조 자신의 것 — [밝은색, 본색, 어두운색]. */
const FEATHERS = [
  ['#ff9d8c', '#e2483c', '#96232e'], ['#ffc98a', '#f08a34', '#a8501c'], ['#fff0a0', '#f2cb3e', '#b08420'], ['#b4f0a0', '#54b858', '#2a7240'],
  ['#a4dcff', '#4596e0', '#24589c'], ['#a0a4ff', '#4c50c0', '#2a2c7c'], ['#e0b0ff', '#9c5cd0', '#5c2e8c'], ['#ffffff', '#ffe08c', '#d89838'],
];
const BADGES = ['#9fc4e8', '#8cc63f', '#f2a7c4', '#9a7ad0', '#e07850', '#b8c4d0', '#8ce0f0', '#5c74d8'];

const feather = (n: number): Art => ({ w: 16, h: 24, paint: put => {
  const [hi, mid, lo] = FEATHERS[n];
  const body = new Map<string, string>();
  for (let y = 0; y < 24; y++) {
    const u = (23 - y) / 23; // 0 = 깃대 끝, 1 = 깃 끝
    const cx = 3 + 8.5 * u ** 1.3;
    const half = u < 0.2 ? 0 : 4.6 * Math.sin(Math.PI * Math.min(1, (u - 0.2) / 0.84)) ** 0.75;
    for (let x = 0; x < 16; x++) {
      const d = x - cx;
      if (Math.abs(d) < 0.55) body.set(`${x},${y}`, u < 0.2 ? '#efe6d2' : hi);
      else if (Math.abs(d) <= half && !(d > half - 1.6 && y % 6 === 3)) body.set(`${x},${y}`, d < 0 ? mid : d > half * 0.55 ? lo : mid);
    }
  }
  for (const key of body.keys()) {
    const [x, y] = key.split(',').map(Number);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!body.has(`${x + dx},${y + dy}`)) put(x + dx, y + dy, INK);
  }
  for (const [key, color] of body) { const [x, y] = key.split(',').map(Number); put(x, y, color); }
} });

const clock: Art = { w: 27, h: 27, paint: put => {
  for (let y = 0; y < 27; y++) for (let x = 0; x < 27; x++) {
    const r = Math.hypot(x - 13, y - 13);
    if (r <= 13.2) put(x, y, r > 12.2 ? INK : r > 10.4 ? (x + y < 24 ? '#c08a4c' : '#7c4e2c') : r > 9.6 ? INK : x + y < 18 ? '#fbf3dc' : '#e6d8b8');
  }
  for (let h = 0; h < 12; h++) { const a = h * Math.PI / 6, r = 8; put(Math.round(13 + Math.sin(a) * r), Math.round(13 - Math.cos(a) * r), h % 3 ? '#b09a78' : INK); }
  // 4시 14분 — 짧은바늘 127도, 긴바늘 84도
  const hand = (deg: number, len: number, color: string) => { const a = deg * Math.PI / 180; for (let r = 0; r <= len; r += 0.5) put(Math.round(13 + Math.sin(a) * r), Math.round(13 - Math.cos(a) * r), color); };
  hand(127, 5, INK); hand(84, 7.5, '#9c2c34'); put(13, 13, INK);
  for (const [x, y] of [[8, 6], [9, 7], [9, 8], [10, 9], [8, 8], [7, 9]]) put(x, y, '#a89878'); // 유리의 금
} };

const badgeCase = (n: number): Art => ({ w: 38, h: 23, paint: put => {
  for (let y = 0; y < 23; y++) for (let x = 0; x < 38; x++) {
    const edge = x === 0 || y === 0 || x === 37 || y === 22, corner = (x === 0 || x === 37) && (y === 0 || y === 22);
    if (corner) continue;
    put(x, y, edge ? INK : x < 3 || x > 34 || y < 3 || y > 19 ? (y < 3 || x < 3 ? '#a8703c' : '#74481f') : '#2e2a4a');
  }
  for (let i = 0; i < 8; i++) {
    const cx = 8 + (i % 4) * 7, cy = i < 4 ? 7 : 15;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const d = Math.abs(dx) + Math.abs(dy);
      if (d > 4 || Math.max(Math.abs(dx), Math.abs(dy)) > 2) continue;
      if (i >= n) put(cx + dx, cy + dy, d >= 3 ? '#1b1833' : '#241f3c');
      else put(cx + dx, cy + dy, d >= 3 ? INK : dx + dy < 0 ? '#ffffff' : BADGES[i]);
    }
    if (i < n) put(cx, cy, BADGES[i]);
  }
  if (n === 0) for (let i = 0; i < 46; i++) put(3 + (i * 17) % 32, 3 + (i * 11) % 17, i % 3 ? '#4a4664' : '#69647e'); // 먼지
} });

const Dots: React.FC<{ art: Art; scale: number; delay?: number }> = ({ art, scale, delay = 0 }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const g = ref.current?.getContext('2d');
    if (!g) return;
    g.clearRect(0, 0, art.w + 2, art.h + 2);
    art.paint((x, y, color) => { g.fillStyle = color; g.fillRect(x + 1, y + 1, 1, 1); });
  }, [art]);
  return <Canvas ref={ref} width={art.w + 2} height={art.h + 2} style={{ width: (art.w + 2) * scale, animationDelay: `${delay}s` }} />;
};

export const StoryProp: React.FC<{ spec: StoryPropSpec; inline?: boolean }> = ({ spec, inline = false }) => (
  <Stand aria-hidden $inline={inline}>
    {spec.clock && <Dots art={clock} scale={5} />}
    {spec.badges !== undefined && <Dots art={badgeCase(spec.badges)} scale={5} />}
    {spec.feathers?.map((n, i) => <Dots key={n} art={feather(n)} scale={spec.feathers!.length > 1 ? 3 : 5} delay={i * -0.35} />)}
  </Stand>
);

const float = keyframes`0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}`;
const appear = keyframes`from{opacity:0}to{opacity:1}`;

/** 두 사람 머리 위 가운데 — 얼굴도 대사도 가리지 않는다. `inline`이면 놓인 자리를 따른다(끝 장면의 제목 아래). */
const Stand = styled.div<{ $inline: boolean }>`
  position:absolute; top:clamp(64px,16vh,150px); left:50%; transform:translateX(-50%);
  display:flex; align-items:flex-end; justify-content:center; gap:4px;
  pointer-events:none; animation:${appear} 0.4s ease-out both;
  @media(max-height:600px){top:44px; zoom:0.6;}
  ${p => p.$inline && css`&&{position:static; transform:none; margin-top:12px;}`}
`;
const Canvas = styled.canvas`
  image-rendering:pixelated; animation:${float} 2.8s ease-in-out infinite;
  @media(prefers-reduced-motion:reduce){animation:none;}
`;
