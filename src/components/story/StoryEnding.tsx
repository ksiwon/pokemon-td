// src/components/story/StoryEnding.tsx
// 챕터 클리어 뒤의 엔딩 대사. 다 보면 onComplete() — 다음 챕터가 열리고 /story 로 돌아간다.
import React, { useEffect, useMemo, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { pixelBold } from '../../styles/pixel';
import type { StoryChapter } from '../../data/storyChapters';
import { mapBackgroundById } from '../../data/maps';
import { useTranslation } from '../../i18n';
import { StarRating } from './StarRating';
import { StoryProp } from './StoryProp';
import { DialogueView, SkipBtn, StoryBackdrop, StoryRoot, useAdvanceKeys, useDialogue } from './dialogue';

interface StoryEndingProps {
  chapter: StoryChapter;
  /** 이번 판의 별(1~3). */
  stars: number;
  /** 보스를 너무 빨리 잡아 난입 장면을 못 봤으면 그 대사부터 들려준다 — 새 동료가 누구인지 모른 채 끝나지 않게. */
  withCrash: boolean;
  onComplete: () => void;
}

export const StoryEnding: React.FC<StoryEndingProps> = ({ chapter, stars, withCrash, onComplete }) => {
  const { t, language } = useTranslation();
  const [visible, setVisible] = useState(false);
  const before = withCrash ? chapter.crashDialogue?.length ?? 0 : 0;
  const lines = useMemo(
    () => (withCrash ? [...(chapter.crashDialogue ?? []), ...chapter.endingDialogue] : chapter.endingDialogue),
    [chapter, withCrash],
  );
  const talk = useDialogue(lines, true, onComplete);
  useAdvanceKeys(talk.advance);

  useEffect(() => {
    const id = setTimeout(() => setVisible(true), 100);
    return () => clearTimeout(id);
  }, []);

  return (
    <StoryRoot $visible={visible} onClick={talk.advance}>
      <StoryBackdrop src={mapBackgroundById(chapter.mapId)} />
      {talk.idx >= before && (
        <ClearBanner>
          <ClearEyebrow>CHAPTER {String(chapter.chapterNumber).padStart(2, '0')} CLEAR</ClearEyebrow>
          <ClearTitle>{language === 'en' && chapter.titleEn ? chapter.titleEn : chapter.title}</ClearTitle>
          <StarRating stars={stars} />
          {talk.line?.prop && <StoryProp key={talk.idx} spec={talk.line.prop} inline />}
        </ClearBanner>
      )}
      <SkipBtn onClick={e => { e.stopPropagation(); onComplete(); }}>{t('storyUI.skip')} ▶</SkipBtn>
      <DialogueView lines={lines} talk={talk} hideProp={talk.idx >= before} lastCue={chapter.chapterNumber < 8 ? t('storyUI.unlockNext') : t('storyUI.finale')} />
    </StoryRoot>
  );
};

const reveal = keyframes`from{opacity:0;transform:translateY(-12px)}to{opacity:1;transform:none}`;

const ClearBanner = styled.div`
  position:absolute; top:32px; left:0; right:0; padding:0 120px;
  display:flex; flex-direction:column; align-items:center; gap:${SP.xs};
  text-align:center; pointer-events:none;
  animation:${reveal} 0.6s ease 0.3s both;
  @media(max-height:600px){top:12px;}
`;
const ClearEyebrow = styled.div`
  ${pixelBold}
  font-size:${FONT.sm}; color:${C.textSub};
  text-shadow:1px 1px 0 ${C.ink};
`;
const ClearTitle = styled.h1`
  ${pixelBold}
  font-size:clamp(24px,4vw,${FONT.display});
  color:${C.gold}; margin:0;
  text-shadow:${SCALE}px ${SCALE}px 0 ${C.ink};
`;
