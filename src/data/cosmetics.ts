// src/data/cosmetics.ts
// 꾸미기 상점의 품목표 — 칭호(코인)와 이름표 테두리(별조각).
//
// 원칙: **전투력에 영향이 없다.** 코인·별조각은 싱글·멀티·업적에서 벌리는데, 이걸로 강해질 수
// 있으면 싱글 밸런스와 멀티 레이팅이 같이 흔들린다. 그래서 살 수 있는 것은 보이는 것뿐이다.
//
// 가격의 눈금(2026-12 기준 수급): 싱글 완주 한 번 ≈ 코인 700 안팎 + 별조각 50,
// 멀티 한 판 ≤ 코인 300 + 별조각 40. 첫 칭호는 한두 판이면 사고, 마지막 칭호는 오래 모아야 한다.
//
// 품목을 더할 때: 여기 한 줄 + i18n `cosmetics.titles.<id>` (ko/en 둘 다).
// id 는 세이브와 백업에 그대로 저장되므로 **한 번 내보낸 id 는 바꾸지 않는다.**

import type { WinColor } from '../styles/pixel';

export interface TitleItem {
  id: string;
  /** 코인 가격. */
  price: number;
}

export interface FrameItem {
  /** 창틀 색 이름이 곧 id — 그 색의 얇은 창틀(winThin)로 이름표를 두른다. */
  id: WinColor;
  /** 별조각 가격. 0이면 처음부터 가진 것. */
  price: number;
}

/** 칭호 — 싼 것부터. 이름은 i18n `cosmetics.titles.<id>`. */
export const TITLES: readonly TitleItem[] = [
  { id: 'rookie', price: 100 },
  { id: 'bugcatcher', price: 200 },
  { id: 'magikarp', price: 400 },
  { id: 'rocket', price: 600 },
  { id: 'eevee', price: 800 },
  { id: 'challenger', price: 1000 },
  { id: 'slowpoke', price: 1200 },
  { id: 'ace', price: 1800 },
  { id: 'tactician', price: 2500 },
  { id: 'elite4', price: 4000 },
  { id: 'champion', price: 7000 },
  { id: 'master', price: 12000 },
];

/** 기본 테두리 — 누구나 가지고 있고, 끼우지 않은 상태와 같다. */
export const DEFAULT_FRAME: WinColor = 'plain';

/** 이름표 테두리 — 싼 것부터. */
export const FRAMES: readonly FrameItem[] = [
  { id: 'plain', price: 0 },
  { id: 'blue', price: 20 },
  { id: 'green', price: 20 },
  { id: 'teal', price: 40 },
  { id: 'cyan', price: 40 },
  { id: 'purple', price: 80 },
  { id: 'red', price: 80 },
  { id: 'gold', price: 200 },
];

/** 50웨이브를 넘긴 뒤의 목표 — 싱글에서 그 웨이브를 막으면 그 자리에서 받는다(살 수 없다). */
export const WAVE_TITLES: readonly { id: string; wave: number }[] = [
  { id: 'wave60', wave: 60 },
  { id: 'wave70', wave: 70 },
  { id: 'wave80', wave: 80 },
];

export const isTitleId = (id: unknown): id is string =>
  typeof id === 'string' && [...TITLES, ...WAVE_TITLES].some(t => t.id === id);
export const isFrameId = (id: unknown): id is WinColor =>
  typeof id === 'string' && FRAMES.some(f => f.id === id);
