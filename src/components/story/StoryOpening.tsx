// src/components/story/StoryOpening.tsx
// 챕터 시작 화면 — 장 제목을 보여 준 뒤 오프닝 대사로 넘어간다.
import React, { useCallback, useEffect, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { sunken, pixelText, pixelBold } from '../../styles/pixel';
import type { StoryChapter } from '../../data/storyChapters';
import { mapBackgroundById } from '../../data/maps';
import { dialogueSpriteUrl } from '../../utils/storySprite';
import { useTranslation } from '../../i18n';
import { useImmersive } from '../ui/FloatingSettings';
import { DialogueView, SkipBtn, StoryBackdrop, StoryRoot, useAdvanceKeys, useDialogue } from './dialogue';

interface StoryOpeningProps {
  chapter: StoryChapter;
  onComplete: () => void;
  onSkip: () => void;
}

/** 제목을 보여 주는 시간(ms). 그림도 이때 받는다. */
const TITLE_MS = 2800;
/** 그림이 다 오지 않아도 이만큼 기다렸으면 대사를 시작한다. */
const LOAD_LIMIT_MS = 5000;

export const StoryOpening: React.FC<StoryOpeningProps> = ({ chapter, onComplete, onSkip }) => {
  const { t, language } = useTranslation();
  useImmersive();
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [waited, setWaited] = useState(false);
  const [phase, setPhase] = useState<'title' | 'dialogue'>('title');
  const bgSrc = mapBackgroundById(chapter.mapId);
  const en = language === 'en';
  const no = `CHAPTER ${String(chapter.chapterNumber).padStart(2, '0')}`;

  // 그림은 제목이 떠 있는 동안 뒤에서 받는다 — 늦어지면 기다리지 않고 넘어간다.
  useEffect(() => {
    let alive = true, loaded = 0;
    const lines = [...chapter.openingDialogue, ...(chapter.crashDialogue ?? []), ...chapter.endingDialogue];
    const urls = [...new Set([bgSrc, ...lines.map(dialogueSpriteUrl)].filter((u): u is string => !!u))];
    for (const url of urls) {
      const img = new Image();
      img.onload = img.onerror = () => { if (alive) setProgress(Math.round((++loaded / urls.length) * 100)); };
      img.src = url;
    }
    const show = setTimeout(() => setVisible(true), 50);
    const title = setTimeout(() => setWaited(true), TITLE_MS);
    const limit = setTimeout(() => setPhase('dialogue'), LOAD_LIMIT_MS);
    return () => { alive = false; clearTimeout(show); clearTimeout(title); clearTimeout(limit); };
  }, [chapter, bgSrc]);

  useEffect(() => { if (waited && progress >= 100) setPhase('dialogue'); }, [waited, progress]);

  const talk = useDialogue(chapter.openingDialogue, phase === 'dialogue', onComplete);
  const advance = useCallback(() => (phase === 'title' ? setPhase('dialogue') : talk.advance()), [phase, talk]);
  useAdvanceKeys(advance);

  return (
    <StoryRoot $visible={visible} onClick={phase === 'title' ? advance : undefined}>
      <StoryBackdrop src={bgSrc} />

      {phase === 'dialogue' && (
        <TopInfo>
          <ChapterBadge>{no}</ChapterBadge>
          <LocationText>{en && chapter.locationEn ? chapter.locationEn : chapter.location}</LocationText>
        </TopInfo>
      )}

      <SkipBtn onClick={e => { e.stopPropagation(); onSkip(); }}>{t('storyUI.skip')} ▶</SkipBtn>

      {phase === 'title' ? (
        <TitleScreen>
          <ChapterBadge>{no}</ChapterBadge>
          <TitleName>{en && chapter.titleEn ? chapter.titleEn : chapter.title}</TitleName>
          <TitleSub>{en && chapter.subtitleEn ? chapter.subtitleEn : chapter.subtitle}</TitleSub>
          <LoadingBar role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label={t('storyUI.loadingImages', { progress })}>
            <LoadingFill $pct={progress} $accent={chapter.theme.primary} />
          </LoadingBar>
          <TitleCue>{t('storyUI.clickToContinue')}</TitleCue>
        </TitleScreen>
      ) : (
        <DialogueView lines={chapter.openingDialogue} talk={talk} lastCue={t('storyUI.begin')} />
      )}
    </StoryRoot>
  );
};

const reveal = keyframes`from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}`;

const TopInfo = styled.div`position:absolute; top:28px; left:36px; pointer-events:none;`;
const ChapterBadge = styled.div`
  ${pixelBold}
  font-size:${FONT.sm}; color:${C.gold};
  text-shadow:1px 1px 0 ${C.ink};
`;
const LocationText = styled.div`
  ${pixelText}
  font-size:${FONT.sm}; color:${C.textSub};
  text-shadow:1px 1px 0 ${C.ink};
`;
const TitleScreen = styled.div`
  position:absolute; inset:0; cursor:pointer; padding:0 ${SP.lg};
  display:flex; flex-direction:column; align-items:center; justify-content:center; gap:${SP.md};
  text-align:center;
  animation:${reveal} 0.6s ease-out both;
`;
const TitleName = styled.h1`
  ${pixelBold}
  font-size:clamp(28px,6vw,56px); color:${C.text}; margin:0;
  text-shadow:${SCALE}px ${SCALE}px 0 ${C.textShadow};
  word-break:keep-all;
`;
const TitleSub = styled.div`${pixelText} font-size:${FONT.md}; color:${C.textSub};`;
/** 진행 게이지 — 파인 트랙 + 각진 단색 막대. */
const LoadingBar = styled.div`
  ${sunken()}
  width:280px; max-width:70vw; height:12px; padding:0; overflow:hidden; margin-top:${SP.lg};
`;
const LoadingFill = styled.div<{ $pct: number; $accent: string }>`height:100%; width:${p => p.$pct}%; background:${p => p.$accent};`;
const TitleCue = styled.div`${pixelText} font-size:${FONT.sm}; color:${C.textDim};`;
