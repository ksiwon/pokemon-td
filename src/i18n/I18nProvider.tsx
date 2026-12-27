// src/i18n/I18nProvider.tsx
import React, { createContext, useState, useEffect, ReactNode } from 'react';
import ko from './translations/ko.json';
import en from './translations/en.json';

type Language = 'ko' | 'en';

interface TranslationContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: (key: string, params?: Record<string, string | number>) => string;
}

export const TranslationContext = createContext<TranslationContextType | undefined>(undefined);

const translations = { ko, en };

/**
 * **지정한 언어로** 번역한다(UI 언어와 무관).
 *
 * 왜 필요한가: 퀴즈 속도전은 방을 만들 때 언어를 고르고, 호스트 한 명이 전원에게 나갈
 * 문제를 만든다. 호스트의 UI가 한국어인데 영어 방을 열었다면 지문이 영어로 나가야 한다 —
 * useTranslation의 t는 UI 언어에 묶여 있어 쓸 수 없다.
 */
/** 소리 내어 읽었을 때 끝소리가 받침인가. ㄹ 받침은 「로」를 고를 때만 따로 본다(「서울로」 · 「7로」). */
const finalSound = (c: string): 'none' | 'rieul' | 'other' => {
  if (/[0-9]/.test(c)) return '178'.includes(c) ? 'rieul' : '036'.includes(c) ? 'other' : 'none'; // 일·칠·팔 / 영(십)·삼·육
  if (/[a-z]/i.test(c)) return /[lr]/i.test(c) ? 'rieul' : /[mn]/i.test(c) ? 'other' : 'none';    // 엘·알 / 엠·엔
  const jong = (c.charCodeAt(0) - 0xac00) % 28;
  return jong === 0 ? 'none' : jong === 8 ? 'rieul' : 'other';
};

/** 원문에 적는 두 꼴 표기 → [받침 있을 때, 없을 때]. */
const JOSA: Record<string, [string, string]> = {
  '(이)가': ['이', '가'], '이(가)': ['이', '가'], '을(를)': ['을', '를'], '은(는)': ['은', '는'],
  '와(과)': ['과', '와'], '과(와)': ['과', '와'], '(으)로': ['으로', '로'],
};

/**
 * 「리자드(이)가」 → 「리자드가」. 바로 앞 글자의 받침을 보고 고른다. 숫자와 영문은 읽는 소리로 본다.
 * 성별 기호 · 닫는 낫표 · 닫는 태그는 건너뛰고 그 앞 글자를 본다. 그 밖의 글자 뒤는 그대로 둔다.
 */
export const pickJosa = (s: string): string =>
  s.replace(/([가-힣0-9A-Za-z])([♂♀」』]*(?:<\/\w+>)?)(\(이\)가|이\(가\)|을\(를\)|은\(는\)|와\(과\)|과\(와\)|\(으\)로)/g,
    (_, c: string, skip: string, form: string) => {
      const end = finalSound(c);
      const closed = form === '(으)로' ? end === 'other' : end !== 'none';
      return c + skip + JOSA[form][closed ? 0 : 1];
    });

export const translateIn = (
  lang: Language, key: string, params?: Record<string, string | number>,
): string => {
  let value: unknown = translations[lang];
  for (const k of key.split('.')) value = (value as Record<string, unknown> | undefined)?.[k];

  if (typeof value !== 'string') {
    console.warn(`Translation missing for key: ${key} (${lang})`);
    return key;
  }
  if (!params) return value;
  const out = value.replace(/\{(\w+)\}/g, (m, p) => params[p]?.toString() ?? m);
  return lang === 'ko' ? pickJosa(out) : out;
};

export const I18nProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [language, setLanguageState] = useState<Language>(() => {
    // 쿠키·저장소를 막은 브라우저는 읽기만 해도 throw — 여기서 던지면 앱 전체가 오류 화면이 된다.
    let saved: string | null = null;
    try { saved = localStorage.getItem('language'); } catch { /* 브라우저 언어로 */ }
    if (saved === 'en' || saved === 'ko') return saved;
    const browserLang = navigator.language || (navigator as any).userLanguage;
    return browserLang && browserLang.toLowerCase().startsWith('ko') ? 'ko' : 'en';
  });

  useEffect(() => {
    document.documentElement.lang = language; // 화면 낭독기와 브라우저 번역이 이 값을 본다
    try { localStorage.setItem('language', language); } catch { /* 저장소 차단 — 이 탭에서만 유지 */ }
  }, [language]);

  const setLanguage = (lang: Language) => {
    setLanguageState(lang);
  };

  const t = (key: string, params?: Record<string, string | number>): string =>
    translateIn(language, key, params);

  return (
    <TranslationContext.Provider value={{ language, setLanguage, t }}>
      {children}
    </TranslationContext.Provider>
  );
};

