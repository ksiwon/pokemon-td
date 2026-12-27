// src/styles/pixel.ts
// ─────────────────────────────────────────────────────────────────────────────
// 포켓몬 게임 UI 문법을 styled-components 믹스인으로 옮긴 것.
//
// 창틀은 CSS가 아니라 PNG다. border-radius로 흉내내면 모서리가 안티에일리어싱된
// 곡선이 되어 즉시 "웹 카드"로 읽힌다. 창틀의 정체성은 모서리가 픽셀 계단이라는
// 점이다. 원본은 scripts/genUiFrames.mjs 가 생성한다.
// ─────────────────────────────────────────────────────────────────────────────

import { css, keyframes } from 'styled-components';
import { C, SCALE, SP, FONT_STACK } from './tokens';
import { lMedia } from '../utils/responsive.utils';
import { mapBackgroundById } from '../data/maps';

/** 창틀 PNG의 나인슬라이스 모서리 크기(art px). 생성기의 NORMAL/THIN과 맞춘다. */
const SLICE = 4;
const SLICE_THIN = 2;
/** 테두리가 화면에서 차지하는 CSS px */
export const FRAME_W = SLICE * SCALE;           // 12px
export const FRAME_W_THIN = SLICE_THIN * SCALE; //  6px

export type WinColor =
  | 'plain' | 'red' | 'teal' | 'gold' | 'blue' | 'purple' | 'green' | 'cyan' | 'navy';
export type BtnColor = WinColor;

/**
 * 창틀 안쪽 바탕 — PNG 의 채움과 같은 색을 테두리 **안쪽에만** 한 겹 더 깐다.
 *
 * PNG 가 늦게 오거나 못 오는 동안에도 창이 불투명해야 뒤의 글과 겹치지 않는다. padding-box 로
 * 자르는 것이 핵심이다. 테두리 밑까지 칠하면 PNG 에서 깎아낸 둥근 모서리 바깥으로 네모난 색이
 * 삐져나온다. PNG 가 오면 fill 이 같은 색으로 위를 덮어 그림은 달라지지 않는다.
 */
const backing = (fill: string) => css`background: ${fill} padding-box;`;

/**
 * 넓은 화면(lMedia.bigMenu)에서 메뉴 화면의 덩어리를 4/3배로 그린다.
 *
 * 12px 글자가 16px, 24px 제목이 32px, 창틀 도트 3px 가 4px 로 떨어진다. 1280px 화면과 비슷한 비율이 된다.
 * 값이 4/3보다 조금 큰 것은 테두리 두께가 내림되기 때문이다(3.9999px 는 3px 로 그려진다).
 * 바탕(맵)에는 걸지 않는다. 메뉴에서 여는 창은 ModalBox 의 $menu 로 켠다. 안쪽의 vh·vw 도 함께 커지므로 쓰는 자리는 나눠 준다.
 * 1배로 두어야 하는 스프라이트에는 unscale 을 건다.
 */
export const MENU_ZOOM = 1.3334;
export const menuScale = css`${lMedia.bigMenu} { zoom: ${MENU_ZOOM}; --text-md: 15px; }`;
export const unscale = css`${lMedia.bigMenu} { zoom: 0.75; }`;

const FRAME_COLORS: WinColor[] = ['plain', 'red', 'teal', 'gold', 'blue', 'purple', 'green', 'cyan', 'navy'];
/** 브라우저가 받은 그림을 버리지 않게 붙들어 둔다. */
const frames: HTMLImageElement[] = [];
/**
 * 창틀을 미리 받는다(36장, 합쳐 4KB 남짓). 창틀은 그 창이 처음 뜰 때에야 받기 시작해서,
 * 느린 회선에서는 잠깐 떴다 사라지는 알림이 테두리 없이 보였다.
 */
export const preloadFrames = () => {
  if (frames.length) return;
  for (const kind of ['win', 'btn']) for (const color of FRAME_COLORS) for (const thin of ['', '-thin']) {
    const img = new Image();
    img.src = `/images/ui/${kind}-${color}${thin}.png`;
    frames.push(img);
  }
};

/**
 * 창·패널 — 검은 외곽선 + 액센트 띠 2겹 + 안쪽 그림자 + 보라회색 채움.
 *
 * slice에 fill 키워드를 붙여 가운데까지 PNG로 그린다(바탕 한 겹은 위 backing).
 */
/**
 * 여백 하한.
 *
 * 12px 글자에 행간 1.5(=18px)가 붙으므로, 가로와 같은 값을 세로에 주면 글자가
 * 칸을 꽉 채워 답답해 보인다. 창틀·버튼 믹스인이 세로 여백의 바닥을 깔아 두고,
 * 필요하면 호출부가 padding을 다시 줘서 덮어쓴다.
 */
const PAD_WIN  = css`padding: ${SP.md};`;              // 12px
const PAD_BTN  = css`padding: ${SP.sm} ${SP.md};`;     //  8 / 12
const PAD_THIN = css`padding: ${SP.xs} ${SP.sm};`;     //  4 /  8

export const win = (color: WinColor = 'plain') => css`
  border: ${FRAME_W}px solid transparent;
  --frame-w: ${FRAME_W}px;
  border-image-source: url('/images/ui/win-${color}.png');
  border-image-slice: ${SLICE} fill;
  border-image-repeat: stretch;
  ${backing(C.panel)}
  ${PAD_WIN}
`;

/**
 * 키보드 포커스 표시.
 *
 * 브라우저 기본 링은 둥근 파란 테두리라 도트 창틀과 충돌한다. 그래서 예전에는
 * 호출부마다 `outline: none` 만 쓰고 끝냈는데(130곳), **지운 자리에 아무것도
 * 넣지 않아** 키보드로 도는 사람이 자기 위치를 볼 수 없었다. 지우는 건 맞고,
 * 바꿔 끼우는 게 빠져 있었다.
 *
 * `outline` 을 그대로 쓰되 색과 모양만 우리 것으로 바꾼다. box-shadow 가 아니라
 * outline 인 이유는 호출부가 이미 box-shadow 를 쓰는 곳이 많아 충돌하기 때문이고,
 * `border-radius: 0` 이라 outline 도 각진 사각형으로 그려진다.
 *
 * `-SCALE` 오프셋으로 안쪽에 붙여 창틀 PNG를 덮지 않게 한다.
 *
 * `:focus` 가 아니라 `:focus-visible` 에 건다 — `:focus` 에 걸면 마우스로 누른
 * 뒤에도 표시가 남아 눌린 버튼이 계속 선택된 것처럼 보인다.
 */
export const focusRing = css`
  &:focus { outline: none; }
  &:focus-visible {
    outline: ${SCALE}px solid ${C.gold};
    outline-offset: -${SCALE}px;
  }
`;

/**
 * 버튼 — 창과 같은 띠에 한 톤 밝은 채움.
 *
 * 게임 버튼은 눌리지, 떠오르지 않는다. 기존 전역 규칙(index.css)은 모든 버튼을
 * translateY(-3px) + 파란 글로우로 띄우고 있었고, 그게 이 UI가 웹앱으로 읽히는
 * 큰 이유였다. 여기서는 누르면 그림자가 사라지며 내려앉고 띠 명암이 뒤집힌다.
 */
export const btn = (color: BtnColor = 'plain') => css`
  border: ${FRAME_W}px solid transparent;
  --frame-w: ${FRAME_W}px;
  border-image-source: url('/images/ui/btn-${color}.png');
  border-image-slice: ${SLICE} fill;
  border-image-repeat: stretch;
  ${backing(C.panelBtn)}
  cursor: pointer;
  transition: none;
  ${PAD_BTN}

  /* 눌림은 테두리 명암이 뒤집히는 것으로만 알린다.
     예전에는 아래에 box-shadow로 검은 줄을 깔아 입체를 냈는데, 도트 테두리
     아래에 생짜 검은 선이 하나 더 그어져 그림자가 아니라 오류처럼 보였다.
     띠 자체가 이미 윗면/아랫면 명암을 갖고 있어 그림자가 필요 없다. */
  &:active:not(:disabled) {
    border-image-source: url('/images/ui/btn-${color}-in.png');
    ${backing(C.panelSunk)}
  }

  &:disabled {
    cursor: not-allowed;
    filter: grayscale(0.75) brightness(0.7);
  }

  /* 창틀 버튼은 전부 여기서 포커스 표시를 받는다. 호출부에서 다시 쓸 필요가
     없고, 호출부가 outline 을 손대지 않아도 브라우저 기본 링이 뜨지 않는다. */
  ${focusRing}
`;

/**
 * 얇은 버튼 — X 닫기, 로그아웃처럼 작은 컨트롤용.
 *
 * btn()의 창틀은 사방 12px을 먹는다. 44×36 짜리 버튼에 씌우면 가로 44 중 24가
 * 테두리라, 납작한 컨트롤이 아니라 부풀어 오른 덩어리로 보인다. 이쪽은 띠가
 * 2겹(6px)뿐이고 하드 그림자도 빼서 평평하게 앉는다.
 */
export const btnThin = (color: BtnColor = 'plain') => css`
  border: ${FRAME_W_THIN}px solid transparent;
  --frame-w: ${FRAME_W_THIN}px;
  border-image-source: url('/images/ui/btn-${color}-thin.png');
  border-image-slice: ${SLICE_THIN} fill;
  border-image-repeat: stretch;
  ${backing(C.panelBtn)}
  cursor: pointer;
  transition: none;
  ${PAD_THIN}

  &:active:not(:disabled) {
    border-image-source: url('/images/ui/btn-${color}-thin-in.png');
    ${backing(C.panelSunk)}
  }

  &:disabled {
    cursor: not-allowed;
    filter: grayscale(0.75) brightness(0.7);
  }

  /* 창틀 버튼은 전부 여기서 포커스 표시를 받는다. 호출부에서 다시 쓸 필요가
     없고, 호출부가 outline 을 손대지 않아도 브라우저 기본 링이 뜨지 않는다. */
  ${focusRing}
`;

/** 얇은 창 — 배지, 작은 정보 칸용. */
export const winThin = (color: WinColor = 'plain') => css`
  border: ${FRAME_W_THIN}px solid transparent;
  --frame-w: ${FRAME_W_THIN}px;
  border-image-source: url('/images/ui/win-${color}-thin.png');
  border-image-slice: ${SLICE_THIN} fill;
  border-image-repeat: stretch;
  ${backing(C.panel)}
  ${PAD_THIN}
`;

/**
 * 스크림 세기 — 맵이 얼마나 비치는가.
 *  · scene : 랜딩(로그인·메인 메뉴). 맵이 '장면'으로 읽혀야 한다.
 *  · quiet : 목록·설정처럼 글이 많은 화면. 맵은 배경 그림으로만 남는다.
 */
export type BackdropTone = 'scene' | 'quiet';
const VEIL: Record<BackdropTone, number> = { scene: 52, quiet: 74 };

/** 원본 맵의 크기(px). 배경은 이 그림을 1배로 깐다. */
// 맵 배경 원본 크기(v2 = 1536×1024). 1배로 깔아야 도트가 고르게 보인다 — 아래 backdrop 머리말.
const MAP_W = 1440;
const MAP_H = 960;
/** 카메라가 한쪽으로 움직이는 거리(px). */
const PAN = 48;

/** 맵의 어디를 비출지 — background-position 의 x·y. 좁은 화면용을 따로 줄 수 있다. */
export interface BackdropFocus { x: string; y: string; mobileX?: string; mobileY?: string }

/**
 * 어느 화면에나 기본으로 까는 장면 — 야자수 해변.
 * 맵 여덟 장 가운데 한 화면에 물·모래·풀이 다 들어오는 유일한 그림이고, 남색 창틀과 물색이 한 계열이다.
 * 아래쪽 풀밭을 비춘다: 랜딩에서 화면 밑으로 지나가는 야생 포켓몬 행렬이 그 풀 위를 걷게 된다.
 *
 * 랜딩과 나머지 화면이 **같은 그림·같은 자리**를 쓴다. 화면을 넘겨도 장면은 그대로 있고 스크림만
 * 짙어진다 — 다른 곳으로 옮겨 간 게 아니라 같은 세계 안에서 창을 하나 더 연 것으로 읽힌다.
 * 파일도 하나만 받는다.
 */
export const LANDING_MAP = 'extreme_aggro_shortcut';

/**
 * 메뉴 뒤에 까는 맵은 **길을 지운 풍경판**을 따로 쓴다(scripts/genMaps.mjs 가 맵과 함께 그린다).
 * v2 맵은 길이 그림에 박혀 있고 가장자리 윤곽선이 굵어서, 메뉴 뒤에 2배로 깔면 길 테두리가 카드 뒤를
 * 가로지르는 UI 구분선처럼 읽혔다. 여기 없는 맵은 게임 배경을 그대로 쓴다.
 * 경로는 조립하지 말고 통째로 적는다(빌드가 못 찾는 404를 SPA 폴백이 숨긴다).
 */
const BACKDROP_SCENERY: Record<string, string> = {
  extreme_aggro_shortcut: '/images/backdrops/extreme_aggro_shortcut-v2.svg',
  medium_merge: '/images/backdrops/medium_merge-v2.svg',
  medium_multi_s: '/images/backdrops/medium_multi_s-v2.svg',
};
const backdropImage = (map: string) => BACKDROP_SCENERY[map] ?? mapBackgroundById(map);
export const LANDING_FOCUS: BackdropFocus = { x: '50%', y: '100%', mobileX: '36%', mobileY: '100%' };

/**
 * 카메라가 맵 위를 천천히 훑는다. 부드럽게 미끄러진다 — 도트 단위로 딱딱 끊어 옮기던 때(steps)는
 * 화면이 1.5초마다 툭툭 튀어서 오히려 렉처럼 보였다. 양 끝에서는 천천히 멈췄다 돌아선다.
 * 기준 위치는 변수(--bx, --by)로 받는다 — 화면마다·폭마다 맵의 어디를 비출지가 다르다.
 */
const backdropPan = keyframes`
  from { background-position: calc(var(--bx, 50%) - ${PAN}px) var(--by, 50%); }
  to   { background-position: calc(var(--bx, 50%) + ${PAN}px) var(--by, 50%); }
`;

/**
 * 페이지 배경 — 게임 맵을 깔고 그 위에 스크림을 덮는다.
 *
 * 장식용 파티클(별똥별) 대신 실제 게임 자산을 쓴다. 포케로그도 메뉴 뒤에 게임 화면을 보여준다.
 *
 * 그림은 480×320 도트 SVG 를 **정수 배(3·4·6배)로만** 깐다. `cover` 로 깔면 어중간한 배율이 되어
 * 도트가 칸마다 다른 굵기로 뭉개진다. 길 없는 풍경판(BACKDROP_SCENERY)이 있으면 그걸 깐다.
 *
 * 화면 Root에 붙여 쓴다. `focus` 를 안 주면 기본 장면은 LANDING_FOCUS, 다른 맵은 한가운데.
 */
export const backdrop = (map = LANDING_MAP, tone: BackdropTone = 'quiet', focus?: BackdropFocus) => {
  const f = focus ?? (map === LANDING_MAP ? LANDING_FOCUS : { x: '50%', y: '50%' });
  return css`
  /* 화면 자신의 배경을 비운다. 아래 두 겹은 z-index 음수라 화면의 불투명 배경 **뒤로** 숨는다 —
     메인 메뉴가 그래서 한동안 단색이었다.
     여기서 쌓임 맥락(isolation·z-index)을 만들어 풀지 않는다: 그러면 화면 안의 모달·스토리 연출
     (z-index 2000~3000)이 그 맥락에 갇혀, 화면 밖에 뜨는 창(1000)이 그 위로 올라온다.
     맥락이 없으면 두 겹은 문서 바탕(body) 바로 위, 모든 본문 아래에 깔린다. */
  background: none;
  &::before {
    content: '';
    position: fixed;
    inset: 0;
    z-index: -3;
    --bx: ${f.x};
    --by: ${f.y};
    @media (max-width: 640px) {
      --bx: ${f.mobileX ?? f.x};
      --by: ${f.mobileY ?? f.y};
    }
    background: ${C.bg} url('${backdropImage(map)}') var(--bx) var(--by) no-repeat;
    background-size: ${MAP_W}px auto;
    @media (min-width: ${MAP_W - PAN * 2 + 1}px), (min-height: ${MAP_H + 1}px) { background-size: ${MAP_W / 3 * 4}px auto; }
    @media (min-width: ${MAP_W / 3 * 4 - PAN * 2 + 1}px), (min-height: ${MAP_H / 3 * 4 + 1}px) { background-size: ${MAP_W * 2}px auto; }
    image-rendering: pixelated;
    @media (prefers-reduced-motion: no-preference) {
      animation: ${backdropPan} 64s ease-in-out infinite alternate;
    }
  }
  /* 스크림 — 맵이 UI를 이기지 않게 눌러준다. 바탕색을 섞은 한 겹(색 리터럴 없이 토큰에서). */
  &::after {
    content: '';
    position: fixed;
    inset: 0;
    z-index: -2;
    background: color-mix(in srgb, ${C.bg} ${VEIL[tone]}%, transparent);
  }
`;
};

// ─── 폼 컨트롤 ───────────────────────────────────────────────────────────────
// 슬라이더·체크박스·선택 상자를 브라우저 기본 모양으로 두면(둥근 파란 손잡이, 둥근 체크박스,
// OS 화살표) 도트 창틀 안에서 그 칸만 웹 양식으로 돌아간다. 전부 각지게 다시 그린다.

/** 작은 도트 그림을 SVG data URI 로. 색은 토큰에서 받는다(색 리터럴 없이). */
const dotArt = (rows: string[], color: string): string => {
  const rects = rows.flatMap((row, y) => [...row].map((ch, x) =>
    ch === 'X' ? `<rect x='${x}' y='${y}' width='1' height='1'/>` : '')).join('');
  const svg = `<svg xmlns='http://www.w3.org/2000/svg' width='${rows[0].length}' height='${rows.length}' shape-rendering='crispEdges' fill='${color}'>${rects}</svg>`;
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
};

const CHECK_ART = ['......X', '.....XX', 'X...XX.', 'XX.XX..', '.XXX...', '..X....'];
const CARET_ART = ['XXXXXXX', '.XXXXX.', '..XXX..', '...X...'];

/**
 * 슬라이더 — 파인 홈 + 각진 손잡이. 채워진 구간은 `--pct`(0%~100%)로 받는다:
 * 크롬은 지나온 구간을 따로 칠할 방법이 없어, 호출부가 style 로 넘긴다.
 */
export const pixelRange = (fill: string = C.blue) => css`
  -webkit-appearance: none; appearance: none;
  width: 100%; height: ${SCALE * 4}px; margin: ${SCALE * 2}px 0;
  background: linear-gradient(to right, ${fill} 0 var(--pct, 0%), ${C.panelSunk} var(--pct, 0%) 100%);
  border: ${SCALE}px solid ${C.ink};
  cursor: pointer;
  &::-webkit-slider-thumb {
    -webkit-appearance: none; appearance: none;
    width: ${SCALE * 4}px; height: ${SCALE * 8}px;
    background: ${C.text};
    border: ${SCALE}px solid ${C.ink};
  }
  &::-moz-range-thumb {
    width: ${SCALE * 2}px; height: ${SCALE * 6}px;
    background: ${C.text};
    border: ${SCALE}px solid ${C.ink};
    border-radius: 0;
  }
  &::-moz-range-track { background: none; }
  ${focusRing}
`;

/** 체크박스 — 파인 네모. 켜면 금색 면에 먹색 체크. */
export const pixelCheckbox = css`
  -webkit-appearance: none; appearance: none;
  width: 18px; height: 18px; margin: 0; flex-shrink: 0;
  background: ${C.panelSunk} center / 14px 12px no-repeat;
  border: ${SCALE}px solid ${C.ink};
  image-rendering: pixelated;
  cursor: pointer;
  &:checked {
    background-color: ${C.gold};
    background-image: ${dotArt(CHECK_ART, C.ink)};
  }
  ${focusRing}
`;

/** 선택 상자 — 파인 면 + 도트 화살표. OS 기본 화살표를 걷어낸다. */
export const pixelSelect = css`
  -webkit-appearance: none; appearance: none;
  background: ${C.panelSunk} ${dotArt(CARET_ART, C.gold)} right ${SCALE * 3}px center / 14px 8px no-repeat;
  border: ${SCALE}px solid ${C.ink};
  image-rendering: pixelated;
  padding: ${SP.xs} ${SCALE * 3 + 14 + SCALE * 3}px ${SP.xs} ${SP.sm};
  cursor: pointer;
  ${focusRing}
`;

/** 화면 상단 HUD 바 — 창과 같은 면에 위아래만 액센트/외곽선으로 마감한다. */
export const hudBar = css`
  background: ${C.panel};
  border-top: ${SCALE}px solid ${C.divider};
  border-bottom: ${SCALE}px solid ${C.ink};
`;

/** 한 단 파인 영역 — 목록 행 배경, 입력칸, 게이지 트랙. 그림자에 블러가 없다. */
export const sunken = (fill: string = C.panelSunk) => css`
  background: ${fill};
  border: ${SCALE}px solid ${C.ink};
  --frame-w: ${SCALE}px;
  box-shadow: inset 0 ${SCALE}px 0 rgba(0, 0, 0, 0.28);
  ${PAD_THIN}
`;

/**
 * 도트 폰트 렌더링.
 *
 * 두 가지가 핵심이다.
 *  ① -webkit-font-smoothing: none — 안티에일리어싱이 켜져 있으면 글자 가장자리에
 *     회색 반픽셀이 생겨 도트가 흐물흐물해진다. 기존 index.css는 antialiased 였다.
 *  ② text-shadow — 블러 0의 하드 그림자. 포켓몬 UI 글자는 예외 없이 이걸 달고
 *     있고, 없으면 도트 폰트를 써도 웹 텍스트로 읽힌다. 배경이 무엇이든 글자가
 *     떠 보이게 만드는 역할도 한다.
 *
 * 그림자 두께는 **글자 크기에 비례**한다. 기본은 1px — 화면 글자의 대부분이
 * 12px이고, 거기에 3px 그림자를 달면 획 사이가 메워져 글자를 먹는다.
 * FONT.xl(24px) 이상에는 `shadowLg` 를 덧씌운다.
 */
export const pixelText = css`
  font-family: ${FONT_STACK};
  -webkit-font-smoothing: none;
  -moz-osx-font-smoothing: unset;
  font-smooth: never;
  letter-spacing: 0;
  font-weight: 400;
  /* 행간. 브라우저 기본(normal)은 Galmuri 메트릭에서 글자 위아래가 잘려 보인다.
     받침 있는 한글과 괄호·슬래시가 특히 눈에 띄게 깎인다. */
  line-height: 1.5;
  text-shadow: 1px 1px 0 ${C.textShadow};
`;

/** 강조 — Galmuri11 Bold. 한글 음절을 커버한다(가나·한자는 미포함, 미사용). */
export const pixelBold = css`
  ${pixelText}
  font-weight: 700;
`;

/**
 * 큰 글자(FONT.xl 이상)용 두꺼운 그림자.
 * 기본 1px은 24px 글자 옆에서 거의 안 보인다 — 그림자가 글자 크기를 따라가야
 * 어느 크기에서든 같은 무게로 읽힌다.
 */
export const shadowLg = css`
  text-shadow: ${SCALE}px ${SCALE}px 0 ${C.textShadow};
`;

/** 도트 이미지가 뭉개지지 않게. 스프라이트·맵·창틀에 공통 적용. */
export const crisp = css`
  image-rendering: pixelated;
`;

/**
 * 선택 표시 — 고르는 중인 칸의 창틀 바로 안쪽에 금색 한 겹. hover 글로우 대신 이걸 쓴다.
 *
 * 예전에는 포켓몬 메뉴의 ▶ 포인터였는데, 커서 자리(24px)를 칸 왼쪽에 늘 비워 둬야 해서
 * 칸 안이 왼쪽만 넓고 좁은 화면에서 글자 자리를 잃었다(2026-12-03, 개발자 지적).
 * 금색 한 겹은 자리를 먹지 않는다 — 호출부는 좌우 여백을 같게 두면 된다.
 * outline 이라 맨 위에 그려진다(inset 그림자는 창틀 PNG 의 fill 에 덮여 안 보였다).
 * 창틀 헬퍼(win·btn·…·sunken)가 --frame-w 에 창틀 두께를 적어 두고, 여기서 그만큼 들여 창틀 바로 안쪽에 긋는다.
 */
export const cursorMark = css`
  position: relative;
`;

/** 위 표시를 드러내는 상태. 부모에서 &:hover, &:focus-visible, &[data-on] 등으로 조합한다. */
export const cursorOn = css`
  outline: ${SCALE}px solid ${C.gold};
  outline-offset: calc(-1 * var(--frame-w, 0px) - ${SCALE}px);
`;


/**
 * 모션 축소 요청을 존중하는 애니메이션 래퍼.
 *
 * 팩 개봉 섬광·보스 컷인·스토리 전환은 전정기관 문제가 있는 사람에게 실제로
 * 어지럼을 유발한다. `prefers-reduced-motion: reduce` 는 "연출을 보기 싫다"가
 * 아니라 "움직임이 몸에 영향을 준다"는 신호다.
 *
 * **중요**: 축소 시 애니메이션만 빠지므로, 감싸지 않은 기본 상태가 곧
 * **최종 상태**여야 한다. 시작 상태(opacity: 0 등)를 기본값으로 두고 애니메이션
 * 으로만 드러내면, 축소 요청한 사람에게는 화면이 비어 버린다. 개봉 결과나 컷인
 * 정보가 사라지면 게임이 안 돌아간다.
 */
export const motionSafe = (styles: ReturnType<typeof css>) => css`
  @media (prefers-reduced-motion: no-preference) { ${styles} }
`;
