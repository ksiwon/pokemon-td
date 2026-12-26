// src/components/story/dialogue.tsx
// 스토리 대사 한 벌 — 오프닝·엔딩·난입 장면이 함께 쓴다. 타자 효과, 말하는 두 사람, 진행 점.
// 규칙: 글자가 다 나오기 전의 누름은 남은 글자를 마저 띄우고, 다 나온 뒤의 누름만 다음 줄로 간다.
import React, { useCallback, useEffect, useState } from 'react';
import styled, { keyframes } from 'styled-components';
import { C, FONT, SP } from '../../styles/tokens';
import { btnThin, pixelText, pixelBold, shadowLg, focusRing } from '../../styles/pixel';
import type { DialogueLine } from '../../data/storyChapters';
import { dialogueSpriteUrl } from '../../utils/storySprite';
import { useTranslation } from '../../i18n';
import { StoryProp } from './StoryProp';

const CHAR_MS = 28;

/** 지금 화면에 선 두 사람(왼쪽, 오른쪽). 새로 말하는 이는 더 오래전에 말한 자리에 들어온다. 그림이 없는 화자는 세우지 않는다. */
export function stageAt(lines: DialogueLine[], idx: number): [DialogueLine | null, DialogueLine | null] {
  const at: [DialogueLine | null, DialogueLine | null] = [null, null];
  let last = 1;
  for (const line of lines.slice(0, idx + 1)) {
    if (!line.pokemonId) continue;
    const seat = at.findIndex(l => l?.pokemonId === line.pokemonId);
    last = seat >= 0 ? seat : 1 - last;
    at[last] = line;
  }
  return at;
}

export function useDialogue(lines: DialogueLine[], active: boolean, onDone: () => void) {
  const { language } = useTranslation();
  const [idx, setIdx] = useState(0);
  const [shown, setShown] = useState(0);
  const line = lines[idx] as DialogueLine | undefined;
  const text = line ? (language === 'en' && line.textEn ? line.textEn : line.text) : '';
  const typing = shown < text.length;

  useEffect(() => {
    if (!active) return;
    setShown(0);
    const id = setInterval(() => setShown(n => { if (n + 1 >= text.length) clearInterval(id); return n + 1; }), CHAR_MS);
    return () => clearInterval(id);
  }, [active, idx, text]);

  const advance = useCallback(() => {
    if (!active) return;
    if (typing) setShown(text.length);
    else if (idx < lines.length - 1) { setShown(0); setIdx(idx + 1); }
    else onDone();
  }, [active, typing, text, idx, lines.length, onDone]);

  return { idx, line, typing, advance, text: text.slice(0, shown), name: line ? (language === 'en' ? line.speakerEn : line.speaker) : '' };
}

/** 스페이스·엔터로 넘긴다. 단추에 초점이 있으면 그 단추가 먼저다. */
export function useAdvanceKeys(advance: () => void): void {
  // 장면을 연 단추(「시작하기」 등)가 아래에 남아 초점을 쥐고 있으면 키가 그리로 간다 — 열릴 때 한 번 놓아준다.
  useEffect(() => { (document.activeElement as HTMLElement | null)?.blur?.(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.key !== ' ' && e.key !== 'Enter') || (e.target as HTMLElement | null)?.closest?.('button')) return;
      e.preventDefault();
      advance();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [advance]);
}

interface DialogueViewProps {
  lines: DialogueLine[];
  talk: ReturnType<typeof useDialogue>;
  /** 마지막 줄의 안내 글. */
  lastCue: string;
  /** 물건 그림을 여기서 그리지 않는다. 끝 장면은 제목 아래에 따로 놓는다. */
  hideProp?: boolean;
}

export const DialogueView: React.FC<DialogueViewProps> = ({ lines, talk, lastCue, hideProp }) => {
  const { t } = useTranslation();
  if (!talk.line) return null;
  return (
    <>
      {talk.line.prop && !hideProp && <StoryProp key={talk.idx} spec={talk.line.prop} />}
      <TextBox onClick={e => { e.stopPropagation(); talk.advance(); }}>
        <Cast aria-hidden>
        {stageAt(lines, talk.idx).map((who, seat) => {
          const src = dialogueSpriteUrl(who ?? undefined);
          return <Seat key={seat}>{src && <Actor key={who!.pokemonId} src={src} alt="" $left={seat === 0} $talking={who!.pokemonId === talk.line!.pokemonId} onError={e => { e.currentTarget.style.display = 'none'; }} />}</Seat>;
        })}
      </Cast>
        <Inner>
          <Speaker>{talk.name}</Speaker>
          <Words>{talk.text}{talk.typing && <Caret />}</Words>
        </Inner>
        <Progress>
          {lines.map((_, i) => <Dot key={i} $active={i === talk.idx} $past={i < talk.idx} />)}
          <Cue $visible={!talk.typing}>{talk.idx === lines.length - 1 ? lastCue : t('storyUI.next')}</Cue>
        </Progress>
      </TextBox>
    </>
  );
};

const blink = keyframes`0%,100%{opacity:1}50%{opacity:0}`;
const enter = keyframes`from{opacity:0;translate:0 12px}to{opacity:1;translate:0 0}`;

export const SkipBtn = styled.button`
  ${btnThin('plain')}
  ${pixelBold}
  position:absolute; top:24px; right:32px; z-index:10;
  color:${C.textSub};
  padding:${SP.xs} ${SP.sm}; font-size:${FONT.sm};
  text-shadow:1px 1px 0 ${C.textShadow};
  ${focusRing}
`;

/** 말 상자 윗변에 선다. 말이 길어 상자가 높아지면 함께 올라가 글과 겹치지 않는다. */
const Cast = styled.div`
  position:absolute; bottom:calc(100% - 25px); left:50%; transform:translateX(-50%);
  width:min(900px, 92vw);
  display:flex; align-items:flex-end; justify-content:space-between; pointer-events:none;
  @media(max-width:600px){bottom:calc(100% - 9px);}
  @media(max-height:600px){bottom:calc(100% - 3px);}
`;
const Seat = styled.div`flex:0 1 46%; display:flex; justify-content:center; min-width:0;`;
/** 원화는 대개 왼쪽을 본다 — 왼쪽에 선 이는 뒤집어 서로 마주 보게 한다. 듣는 쪽은 어둡게 물러난다. */
const Actor = styled.img<{ $left: boolean; $talking: boolean }>`
  height:clamp(140px,32vh,340px); max-width:100%; object-fit:contain;
  transform:scaleX(${p => (p.$left ? -1 : 1)}) scale(${p => (p.$talking ? 1 : 0.88)});
  transform-origin:bottom center;
  filter:brightness(${p => (p.$talking ? 1 : 0.42)});
  transition:transform 0.2s ease, filter 0.2s ease;
  animation:${enter} 0.35s ease-out both;
`;

const TextBox = styled.div`
  position:absolute; bottom:0; left:0; right:0;
  background:linear-gradient(180deg,rgba(5,8,16,0.0) 0%,rgba(5,8,16,0.97) 12%);
  padding:20px 0 0; cursor:pointer; user-select:none;
`;
const Inner = styled.div`
  max-width:900px; margin:0 auto; padding:24px 48px 20px;
  border-top:1px solid rgba(255,255,255,0.07);
  @media(max-width:600px){padding:18px 24px 16px;}
  @media(max-height:600px){padding:12px 32px 4px;}
`;
const Speaker = styled.div`
  ${pixelBold}
  font-size:${FONT.sm};
  color:${C.gold};
  text-shadow:1px 1px 0 ${C.textShadow};
  margin-bottom:${SP.sm};
`;
const Words = styled.p`
  ${pixelText}
  ${shadowLg}
  font-size:${FONT.xl};
  color:${C.text}; margin:0;
  min-height:3.5em;
  word-break:keep-all;
  @media(max-height:600px){font-size:${FONT.md};}
`;
/** 타이핑 커서 — 각진 블록. */
const Caret = styled.span`
  display:inline-block; width:8px; height:1em;
  background:${C.gold};
  vertical-align:text-bottom; margin-left:${SP.xs};
  animation:${blink} 0.55s step-end infinite;
`;
const Progress = styled.div`
  display:flex; align-items:center; gap:6px;
  max-width:900px; margin:0 auto; padding:12px 48px 20px;
  @media(max-width:600px){padding:10px 24px 16px;}
  @media(max-height:600px){padding:4px 32px 12px;}
`;
/** 진행 표시 — 원이 아니라 네모. */
const Dot = styled.div<{ $active: boolean; $past: boolean }>`
  width:8px; height:8px;
  border:1px solid ${C.ink};
  background:${p => (p.$active ? C.gold : p.$past ? C.divider : C.panelSunk)};
`;
const Cue = styled.div<{ $visible: boolean }>`
  ${pixelBold}
  margin-left:auto; font-size:${FONT.sm};
  color:${C.textSub};
  text-shadow:1px 1px 0 ${C.ink};
  opacity:${p => (p.$visible ? 1 : 0)}; transition:opacity 0.3s;
`;

// ─── 전체 화면 무대(오프닝·엔딩) ───────────────────────────────────────────────

const pan = keyframes`from{transform:scale(1.08)}to{transform:scale(1.0)}`;

export const StoryRoot = styled.div<{ $visible: boolean }>`
  position:fixed; inset:0; z-index:3000;
  /* 불투명 베이스 — 가로형 배경이 세로 화면을 못 덮을 때 뒤 화면 비침 방지 */
  background:${C.ink};
  user-select:none; overflow:hidden;
  opacity:${p => (p.$visible ? 1 : 0)};
  transition:opacity 0.6s ease;
`;
export const StoryBackdrop: React.FC<{ src?: string }> = ({ src }) => (<>{src && <BgImg src={src} alt="" />}<BgShade /></>);
const BgImg = styled.img`
  position:absolute; inset:0; width:100%; height:100%;
  object-fit:cover; opacity:0.5;
  animation:${pan} 20s ease-out both; pointer-events:none;
`;
const BgShade = styled.div`
  position:absolute; inset:0; pointer-events:none;
  background:radial-gradient(ellipse at center,rgba(0,0,0,0.55) 38%,rgba(0,0,0,0.92) 100%);
`;
