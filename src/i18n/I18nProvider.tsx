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
/** 「리자드(이)가」 → 「리자드가」. 바로 앞이 한글이면 받침을 보고 고르고, 숫자·괄호·영문 뒤는 그대로 둔다. */
export const pickJosa = (s: string): string =>
  s.replace(/([가-힣])((?:<\/\w+>)?)(?:\(이\)가|이\(가\)|을\(를\)|은\(는\))/g, (m, c: string, tag: string) => {
    const closed = (c.charCodeAt(0) - 0xac00) % 28 > 0;
    return c + tag + (m.endsWith('을(를)') ? (closed ? '을' : '를') : m.endsWith('은(는)') ? (closed ? '은' : '는') : closed ? '이' : '가');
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

