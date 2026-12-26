// src/components/story/StoryCrash.tsx
// 최종 보스전 도중의 난입 장면. 게임을 세우고 판 위에 대사만 얹는다. 시점과 효과는 game/storyCrash.ts.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { useGameStore } from '../../store/gameStore';
import { GameManager } from '../../game/GameManager';
import { applyCrash, crashDue, crashReady, loadCrashAlly, type CrashAlly } from '../../game/storyCrash';
import type { StoryChapter } from '../../data/storyChapters';
import { useTranslation } from '../../i18n';
import { useImmersive } from '../ui/FloatingSettings';
import { DialogueView, SkipBtn, useAdvanceKeys, useDialogue } from './dialogue';

/** 보스 등장 연출(BossCutIn)이 끝날 때까지 기다리는 시간(ms) — 두 장면이 겹치지 않게. */
const CUT_IN_MS = 3600;

export const StoryCrash: React.FC<{ chapter: StoryChapter; onSeen: () => void }> = ({ chapter, onSeen }) => {
  const [open, setOpen] = useState(false);
  const seen = useRef(false);
  const ally = useRef<CrashAlly | null>(null);
  const no = chapter.chapterNumber;

  useEffect(() => { void loadCrashAlly(no).then(a => { ally.current = a; }); }, [no]);

  // 적은 매 프레임 바뀐다 — 리액트로 구독하지 않고 스토어에서 바로 본다.
  useEffect(() => {
    let bossAt = 0;
    return useGameStore.subscribe(s => {
      if (seen.current || s.wave !== chapter.totalWaves || !s.isWaveActive) return;
      const boss = s.enemies.find(e => e.isBoss);
      if (!boss) return;
      const now = performance.now();
      bossAt ||= now;
      if (now - bossAt < CUT_IN_MS || s.skillChoiceQueue.length > 0 || !crashReady(boss) || !crashDue(no, s.towers)) return;
      seen.current = true;
      setOpen(true);
    });
  }, [no, chapter.totalWaves]);

  useEffect(() => {
    GameManager.getInstance().setHold('crash', open);
    return () => GameManager.getInstance().setHold('crash', false);
  }, [open]);

  const finish = useCallback(() => {
    applyCrash(no, ally.current);
    onSeen();
    setOpen(false);
  }, [no, onSeen]);

  return open ? <Scene chapter={chapter} onDone={finish} /> : null;
};

const Scene: React.FC<{ chapter: StoryChapter; onDone: () => void }> = ({ chapter, onDone }) => {
  const { t } = useTranslation();
  const lines = chapter.crashDialogue!;
  useImmersive();
  const talk = useDialogue(lines, true, onDone);
  useAdvanceKeys(talk.advance);
  return (
    <Root role="dialog" aria-modal="true" onClick={talk.advance}>
      <SkipBtn onClick={e => { e.stopPropagation(); onDone(); }}>{t('storyUI.skip')} ▶</SkipBtn>
      <DialogueView lines={lines} talk={talk} lastCue={t('storyUI.backToFight')} />
    </Root>
  );
};

/** 판이 비쳐 보여야 싸우는 도중의 장면으로 읽힌다. */
const Root = styled.div`
  position:fixed; inset:0; z-index:1450;
  background:rgba(5,8,16,0.55);
  user-select:none; overflow:hidden;
`;
