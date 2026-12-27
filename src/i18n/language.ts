// src/i18n/language.ts — 지원하는 언어. 하나를 더하면 빠진 곳이 모두 타입에서 걸린다.
export const LANGUAGES = ['ko', 'en', 'ja'] as const;
export type Language = (typeof LANGUAGES)[number];

/** 번역 표가 아니라 자료에 직접 적는 글(스토리 대본). 세 언어를 함께 적는다. */
export type Localized = Record<Language, string>;

/** 언어를 고르는 자리에 쓰는 이름. 각 언어로 적는다. */
export const LANGUAGE_NAMES: Localized = { ko: '한국어', en: 'English', ja: '日本語' };

/** 날짜와 시각을 적는 꼴. */
export const LOCALE: Localized = { ko: 'ko-KR', en: 'en-US', ja: 'ja-JP' };

export const isLanguage = (v: unknown): v is Language => (LANGUAGES as readonly unknown[]).includes(v);

/** 저장된 언어. 고른 적이 없거나 저장소가 막혔으면 null. */
export const savedLanguage = (): Language | null => {
  let v: string | null = null;
  try { v = localStorage.getItem('language'); } catch { /* 저장소 차단 */ }
  return isLanguage(v) ? v : null;
};

/** 고른 적이 없을 때 — 한국어와 일본어 브라우저는 그 언어로, 나머지는 영어로 연다. */
export const browserLanguage = (tag: string | undefined): Language => {
  const head = (tag ?? '').toLowerCase().split('-')[0];
  return head === 'ko' || head === 'ja' ? head : 'en';
};
