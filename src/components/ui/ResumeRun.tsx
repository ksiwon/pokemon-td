// src/components/ui/ResumeRun.tsx — 「이어하기」 한 줄. 메인 메뉴·맵 선택·스토리 화면이 같이 쓴다.
import React from 'react';
import styled from 'styled-components';
import { Play } from 'lucide-react';
import { useTranslation } from '../../i18n';
import { useSavedRun } from '../../hooks/useSavedRun';
import type { RunKind, SavedRun } from '../../services/RunSaveService';
import { AEGIS_STORY_CHAPTERS } from '../../data/storyChapters';
import { C, FONT, ICON, SP } from '../../styles/tokens';
import { btn, pixelBold, focusRing } from '../../styles/pixel';
import { lMedia } from '../../utils/responsive.utils';

interface Props { kind: RunKind; onResume: (run: SavedRun) => void; /** 새 판을 고르는 화면에서만 — 저장이 언제 지워지는지 알린다. */ note?: boolean }

export const ResumeRun: React.FC<Props> = ({ kind, onResume, note }) => {
  const { t, language } = useTranslation();
  const run = useSavedRun(kind);
  if (!run) return null;
  const { wave, lives, currentMap } = run.state;
  const ch = kind === 'story' ? AEGIS_STORY_CHAPTERS.find(c => c.id === run.story?.chapterId) : null;
  const where = ch
    ? `${t('storyUI.chapterShort', { n: ch.chapterNumber })} · ${ch.title[language]}`
    : t(`mapData.${currentMap}.name`);
  return (
    <Wrap>
      <ResumeBtn type="button" onClick={() => onResume(run)}>
        <Play size={ICON.md} aria-hidden />
        <Label>{t('resume.button')}</Label>
        <Info><Where>{where}</Where><State>{` · ${t('resume.info', { wave, lives })}`}</State></Info>
      </ResumeBtn>
      {note && <Note>{t('resume.overwriteNote')}</Note>}
    </Wrap>
  );
};

const Wrap = styled.div`display: flex; flex-direction: column; gap: ${SP.xs}; width: 100%; min-width: 0;`;
const ResumeBtn = styled.button`
  ${btn('green')}
  width: 100%; min-width: 0;
  display: flex; align-items: center; gap: ${SP.sm};
  padding: ${SP.sm} ${SP.md};
  color: ${C.text}; text-align: left;
  ${focusRing}
  ${lMedia.phoneSm} { padding: ${SP.xs} ${SP.sm}; }
`;
const Label = styled.span`${pixelBold} font-size: ${FONT.md}; flex-shrink: 0; ${lMedia.phoneSm} { font-size: ${FONT.sm}; }`;
const Info = styled.span`display: flex; min-width: 0; font-size: ${FONT.sm}; white-space: pre;`;
/* 자리가 모자라면 이름만 줄고, 웨이브와 라이프는 늘 다 보인다 */
const Where = styled.span`min-width: 0; overflow: hidden; text-overflow: ellipsis;`;
const State = styled.span`flex-shrink: 0;`;
const Note = styled.p`margin: 0; font-size: ${FONT.sm}; color: ${C.textSub}; word-break: var(--word-break);`;
