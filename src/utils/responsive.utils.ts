// src/utils/responsive.utils.ts
export const breakpoints = {
  mobile: 480,
  tablet: 768,
  desktop: 1024,
  wide: 1440,
};

export const isMobile = () => {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= breakpoints.mobile;
};

export const isTablet = () => {
  if (typeof window === 'undefined') return false;
  return window.innerWidth > breakpoints.mobile && window.innerWidth <= breakpoints.tablet;
};

export const isMobileOrTablet = () => {
  if (typeof window === 'undefined') return false;
  return window.innerWidth <= breakpoints.tablet;
};

export const isTouchDevice = () => {
  if (typeof window === 'undefined') return false;
  return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
};

// ─── Portrait 전용 미디어 쿼리 (메인메뉴·로비 등 세로 화면 OK인 페이지용) ───
export const media = {
  mobile: `@media (max-width: ${breakpoints.mobile}px)`,
  tablet: `@media (max-width: ${breakpoints.tablet}px)`,
  desktop: `@media (min-width: ${breakpoints.desktop}px)`,
  wide: `@media (min-width: ${breakpoints.wide}px)`,
};

// ─── Landscape 전용 미디어 쿼리 (게임 화면은 항상 가로 모드) ────────────────
// 이 게임은 가로(landscape) 전용이므로 모든 인게임 컴포넌트는
// lMedia를 사용해야 한다. media.tablet / media.mobile은 가로 모드에서
// 작동하지 않거나 불일치가 발생한다.
//
//  lMedia.tablet  : iPad/태블릿 가로 (≤1024px landscape)
//  lMedia.phone   : 폰 가로 (≤768px landscape)
//  lMedia.phoneSm : 작은 폰 가로 (세로높이 ≤520px — iPhone SE급 이상 포함)
export const lMedia = {
  /** 태블릿 가로 모드 이하 (≤ 1024px landscape) */
  tablet:  `@media (max-width: 1024px) and (orientation: landscape)`,
  /** 폰 가로 모드 이하 (≤ 768px landscape) */
  phone:   `@media (max-width: 768px) and (orientation: landscape)`,
  /** 폰 가로 모드 — 높이 기준 (세로높이 ≤ 520px, 대부분의 스마트폰 가로) */
  phoneSm: `@media (orientation: landscape) and (max-height: 520px)`,
  /** 넓은 화면. 오른쪽 칸을 300px 로 넓혀도 맵(최대 1440px)이 줄지 않는 크기만 */
  big: `@media (min-width: 1600px) and (min-aspect-ratio: 5/3), (min-width: 1760px)`,
  /** 넓고 높은 화면. 메뉴 화면을 4/3배로 그려도 한 화면에 드는 크기만(pixel.ts menuScale) */
  bigMenu: `@media (min-width: 1600px) and (min-height: 880px)`,
  /**
   * 인게임 촘촘 모드 — 폭(≤768) **또는** 높이(≤520)가 모자란 가로 화면.
   * 요즘 폰은 가로로 눕히면 폭이 812~932px이라 `phone`(폭 기준)에 걸리지 않고 태블릿
   * 단계로 떨어졌다. 그러면 액션 버튼(80px×2)과 HUD(24px 숫자)가 375px 높이를 다 먹어
   * 시너지 목록은 33px, 상점 목록은 101px만 남았다. 세로 공간을 먹는 규칙은 이 쿼리에 건다.
   */
  compact: `@media (max-width: 768px) and (orientation: landscape), (orientation: landscape) and (max-height: 520px)`,
};

// 반응형 값 계산
export const getResponsiveValue = <T,>(mobile: T, tablet: T, desktop: T): T => {
  if (typeof window === 'undefined') return desktop;
  
  if (window.innerWidth <= breakpoints.mobile) return mobile;
  if (window.innerWidth <= breakpoints.tablet) return tablet;
  return desktop;
};

// 패딩 값 계산 (모바일에서 축소)
export const getPadding = (base: number): number => {
  if (isMobile()) return base * 0.4; // 모바일: 40%
  if (isTablet()) return base * 0.6; // 태블릿: 60%
  return base; // 데스크탑: 100%
};

// 폰트 크기 계산
export const getFontSize = (base: number): number => {
  if (isMobile()) return base * 0.75; // 모바일: 75%
  if (isTablet()) return base * 0.85; // 태블릿: 85%
  return base; // 데스크탑: 100%
};