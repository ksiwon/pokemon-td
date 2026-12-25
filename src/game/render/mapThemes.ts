// src/game/render/mapThemes.ts
// 맵마다 '무엇이 살아 움직이는가' — 물이 있는 곳, 스스로 빛나는 것, 날씨. 좌표는 월드 px(960×640).
// 그림은 scripts/genMaps.mjs 가 그린다 — 거기서 화로·수정·물 자리를 옮기면 여기도 옮긴다.

export type Weather = 'forest' | 'garden' | 'beach' | 'cave' | 'desert' | 'snow' | 'ruins';
export interface StaticLight { x: number; y: number; r: number; color: string; /** 불꽃 = 일렁이고 불똥이 튄다 */ flame?: boolean }
export interface MapTheme {
  weather: Weather;
  /** 구름 그림자 세기(실내 0) */
  cloud: number;
  /** 한낮에도 깔리는 어두움(동굴·유적) */
  gloom: number;
  /** 바닥과 길이 모두 밝은 맵 — 둘 사이의 밝기(0~1). 밤에 이 값을 기준으로 둘을 벌려 길이 보이게 한다. */
  nightSplit?: number;
  /** 물 칸을 찾을 네모들 [x0,y0,x1,y1] — 밖의 파란 칸(하늘색 꽃·눈 그늘)은 물로 보지 않는다 */
  water: [number, number, number, number][];
  lights: StaticLight[];
  /** 유닛 발판 색 [밝은, 본색, 어두운] */
  plate: [string, string, string];
}

const GRASS: [string, string, string] = ['#b4e49c', '#74ba68', '#3f7a4a'];
/** 칸 한가운데(물건의 빛나는 높이) */
const at = (tx: number, ty: number, y = 28) => ({ x: tx * 64 + 32, y: ty * 64 + y });
const BLUE = '#4aa8ff', VIOLET = '#d070ff', FIRE = '#ff8a2a';
export const MAP_THEMES: Record<string, MapTheme> = {
  easiest_straight: { weather: 'forest', cloud: 1, gloom: 0, water: [], lights: [], plate: GRASS },
  easy_loop: { weather: 'garden', cloud: 1, gloom: 0, water: [[400, 262, 560, 380]], lights: [], plate: GRASS },
  extreme_aggro_shortcut: { weather: 'beach', cloud: 0.8, gloom: 0, water: [[0, 0, 960, 56], [380, 180, 580, 330]], lights: [], plate: GRASS },
  medium_multi_s: {
    weather: 'cave', cloud: 0, gloom: 0.16, water: [[440, 570, 584, 640]],
    lights: [
      { ...at(2, 0), r: 130, color: BLUE }, { ...at(10, 0), r: 130, color: VIOLET }, { ...at(14, 1), r: 130, color: BLUE },
      { ...at(0, 5), r: 130, color: VIOLET }, { ...at(14, 6), r: 130, color: VIOLET }, { ...at(0, 8), r: 130, color: BLUE }, { ...at(10, 8), r: 110, color: BLUE },
    ],
    plate: ['#c8b4a4', '#8c7468', '#4c3c44'],
  },
  medium_merge: { weather: 'desert', cloud: 0.55, gloom: 0, nightSplit: 0.8, water: [[570, 60, 772, 196]], lights: [], plate: ['#ffe6b0', '#dcb070', '#9c6c3c'] },
  hard_straight_wide: { weather: 'forest', cloud: 1, gloom: 0, water: [], lights: [], plate: GRASS },
  hard_dual_path: { weather: 'snow', cloud: 0.6, gloom: 0, nightSplit: 0.82, water: [], lights: [], plate: ['#ffffff', '#b4c8e0', '#7088ac'] },
  extreme_central: {
    weather: 'ruins', cloud: 0, gloom: 0.14, water: [],
    lights: [[2, 1], [12, 1], [2, 8], [12, 8]].map(([x, y]) => ({ ...at(x, y, 22), r: 160, color: FIRE, flame: true })),
    plate: ['#c4b8d8', '#7e7096', '#4a3f62'],
  },
};
export const themeOf = (id?: string): MapTheme => MAP_THEMES[id ?? ''] ?? MAP_THEMES.easiest_straight;
