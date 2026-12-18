// src/components/ui/SynergyBar.tsx
//
// 게임 화면 맵 위 띠의 시너지 한 줄.
//
// 「시너지」 글자 + 「풀 (2)」 칸들. 아이콘·설명은 빼고 이름(개수)만 둔다 — 좁은 띠에 많이 들어가게.
// 칸은 강한 순서(등급 → 개수)로 늘어서고, 띠 폭에 다 안 들어가면 들어가는 만큼만 보이고 끝에 「+N」.
// 「시너지」·칸·「+N」 어느 것을 눌러도 전체 목록 창이 열린다(설명 포함). 바깥을 누르거나 ESC 로 닫힌다.
// 칸에 마우스를 올리면 SynergyDetails 가 그 시너지의 포켓몬을 띄운다 — 위치는 CSS 변수
// --syn-detail-left/top 으로 여기서 정해 준다(띠 아래, 목록 창이 열려 있으면 그 오른쪽).

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { useTranslation } from '../../i18n';
import { useGameStore } from '../../store/gameStore';
import { useShallow } from 'zustand/react/shallow';
import { useModalEscape } from '../../hooks/useModalEscape';
import { getSynergyDescription } from '../../utils/synergyManager';
import { lMedia } from '../../utils/responsive.utils';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { win, winThin, pixelText, pixelBold } from '../../styles/pixel';
import { getSynergyStyle, levelColor, SynItem, SynInfo, SynName, SynDesc } from './SynergyTracker';

const MORE_W = 44; // 「+N」 칸 자리
const CHIP_GAP = 4;

/** 맵 위 띠의 칸 높이 — 시너지 칸·수치·시계·버튼·시설 모두 이 높이로 맞춘다(GameLayout 도 쓴다). */
export const BAR_ITEM_H = 38;
export const BAR_ITEM_H_COMPACT = 30;
const barItem = `
  box-sizing: border-box;
  height: ${BAR_ITEM_H}px; min-height: 0;
  padding-top: 0; padding-bottom: 0;
  display: inline-flex; align-items: center;
`;
const barItemCompact = `height: ${BAR_ITEM_H_COMPACT}px;`;

export const SynergyBar: React.FC = () => {
  const { t } = useTranslation();
  const { activeSynergies, setHoveredSynergy } = useGameStore(useShallow(state => ({
    activeSynergies:   state.activeSynergies,
    setHoveredSynergy: state.setHoveredSynergy,
  })));
  const sorted = useMemo(() => [...(activeSynergies ?? [])].sort((a, b) =>
    b.level !== a.level ? b.level - a.level : b.count - a.count
  ), [activeSynergies]);
  const sig = sorted.map(s => `${s.id}:${s.count}:${s.level}`).join('|');

  const barRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState(sorted.length);
  const [open, setOpen] = useState(false);
  useModalEscape(() => setOpen(false), open);

  // 띠 폭에 몇 칸이 들어가나 — 보이지 않는 줄에 전부 그려 폭을 잰다.
  useLayoutEffect(() => {
    const row = rowRef.current, m = measureRef.current;
    if (!row || !m) return;
    const calc = () => {
      const avail = row.clientWidth;
      const ws = Array.from(m.children).map(c => (c as HTMLElement).offsetWidth);
      let used = 0, k = 0;
      for (let i = 0; i < ws.length; i++) {
        const need = used + (i ? CHIP_GAP : 0) + ws[i];
        const reserve = i < ws.length - 1 ? CHIP_GAP + MORE_W : 0;
        if (need + reserve > avail) break;
        used = need; k = i + 1;
      }
      setFit(k);
    };
    calc();
    const ro = new ResizeObserver(calc);
    ro.observe(row);
    return () => ro.disconnect();
  }, [sig]);

  // 목록 창이 닫히면 미리보기(SynergyDetails)도 끈다 — 창이 커서 아래에서 사라지면 mouseleave 가 오지 않아
  // 미리보기가 맵 위에 남아 클릭을 막았다(✕·ESC·터치).
  useEffect(() => {
    if (!open) setHoveredSynergy(null);
  }, [open, setHoveredSynergy]);

  // 바깥을 누르면 닫는다.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (barRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  // 포켓몬 미리보기(SynergyDetails) 자리 — 띠 바로 아래, 목록 창이 열려 있으면 그 오른쪽.
  useLayoutEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const place = () => {
      const host = (bar.closest('[data-game-bar]') as HTMLElement | null) ?? bar;
      const top = host.getBoundingClientRect().bottom + 8;
      const pop = popRef.current?.getBoundingClientRect();
      const root = document.documentElement.style;
      root.setProperty('--syn-detail-top', `${Math.round(top)}px`);
      root.setProperty('--syn-detail-left', `${Math.round(pop ? pop.right + 8 : bar.getBoundingClientRect().left)}px`);
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, sig]);

  const nameOf = (id: string) => getSynergyStyle(id, t).name;
  const hidden = sorted.length - fit;

  return (
    <BarWrap ref={barRef}>
      <BarLabel type="button" onClick={() => setOpen(v => !v)} aria-expanded={open} aria-haspopup="dialog">
        {t('synergy.barLabel')}
      </BarLabel>
      <ChipRow ref={rowRef} onMouseLeave={() => setHoveredSynergy(null)}>
        {sorted.length === 0 ? (
          <BarEmpty>{t('synergy.barEmpty')}</BarEmpty>
        ) : (
          <>
            {sorted.slice(0, fit).map(syn => (
              <Chip key={syn.id} type="button" $level={syn.level} $isSpecial={syn.id.startsWith('special:')}
                onMouseEnter={() => setHoveredSynergy(syn)}
                onClick={() => setOpen(true)}>
                {nameOf(syn.id)} ({syn.count})
              </Chip>
            ))}
            {hidden > 0 && (
              <MoreChip type="button" onClick={() => setOpen(v => !v)} aria-label={t('synergy.barMore', { n: hidden })}>
                +{hidden}
              </MoreChip>
            )}
          </>
        )}
        {/* 폭 재기용(보이지 않음) */}
        <Measure ref={measureRef} aria-hidden="true">
          {sorted.map(syn => (
            <Chip key={syn.id} as="span" $level={syn.level} $isSpecial={syn.id.startsWith('special:')}>
              {nameOf(syn.id)} ({syn.count})
            </Chip>
          ))}
        </Measure>
      </ChipRow>

      {open && (
        <Pop ref={popRef} role="dialog" aria-label={t('synergy.title')} onMouseLeave={() => setHoveredSynergy(null)}>
          <PopHead>
            <span>{t('synergy.title')}{sorted.length > 0 && <PopCount> {sorted.length}</PopCount>}</span>
            <PopClose type="button" onClick={() => setOpen(false)} aria-label={t('common.close')}>✕</PopClose>
          </PopHead>
          {sorted.length === 0 ? (
            <PopEmpty>{t('synergy.emptyHintL1')} {t('synergy.emptyHintL2')}</PopEmpty>
          ) : (
            <PopList>
              {sorted.map(syn => (
                <PopItem key={syn.id} $level={syn.level} $isSpecial={syn.id.startsWith('special:')}
                  onMouseEnter={() => setHoveredSynergy(syn)}>
                  <SynInfo>
                    <SynName>{nameOf(syn.id)} ({syn.count})</SynName>
                    <SynDesc>{getSynergyDescription(syn, t)}</SynDesc>
                  </SynInfo>
                </PopItem>
              ))}
            </PopList>
          )}
        </Pop>
      )}
    </BarWrap>
  );
};

// ─── Styles ─────────────────────────────────────────────────────────

const BarWrap = styled.div`
  position: relative;
  /* 「시너지」 + 칸 하나 또는 「+N」 은 늘 보이게 */
  flex: 1 1 auto; min-width: 112px;
  display: flex; align-items: center; gap: ${SP.sm};
  ${lMedia.compact} { gap: ${SP.xs}; }
`;

/** 「시너지」 — 띠 왼쪽 머리말. 누르면 전체 목록. */
const BarLabel = styled.button`
  ${pixelBold}
  flex: 0 0 auto;
  font-size: ${FONT.sm};
  color: ${C.gold};
  background: none; border: none;
  padding: 0;
  ${barItem}
  ${lMedia.compact} { ${barItemCompact} }
  cursor: pointer;
  white-space: nowrap;
  &:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 2px; }
`;

const ChipRow = styled.div`
  position: relative;
  flex: 1 1 auto; min-width: 0;
  display: flex; align-items: center; gap: ${CHIP_GAP}px;
  overflow: hidden;
`;

const Chip = styled.button<{ $level: number; $isSpecial: boolean }>`
  ${p => winThin(levelColor(p.$level, p.$isSpecial))}
  ${pixelBold}
  flex: 0 0 auto;
  font-size: ${FONT.sm};
  color: ${C.text};
  padding: 0 ${SP.sm};
  ${barItem}
  ${lMedia.compact} { ${barItemCompact} }
  white-space: nowrap;
  cursor: pointer;
  /* 1단계는 아직 효과가 약하다는 걸 채도로 알린다(왼쪽 목록과 같은 규칙) */
  opacity: ${p => (p.$level <= 1 ? 0.75 : 1)};
  &:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 1px; }
`;

const MoreChip = styled.button`
  ${winThin('gold')}
  ${pixelBold}
  flex: 0 0 auto;
  min-width: ${MORE_W}px;
  font-size: ${FONT.sm};
  color: ${C.gold};
  padding: 0 ${SP.sm};
  ${barItem}
  justify-content: center;
  ${lMedia.compact} { ${barItemCompact} }
  cursor: pointer;
  &:focus-visible { outline: 2px solid ${C.gold}; outline-offset: 1px; }
`;

const Measure = styled.div`
  position: absolute; left: 0; top: 0;
  display: flex; gap: ${CHIP_GAP}px;
  visibility: hidden; pointer-events: none;
`;

const BarEmpty = styled.span`
  ${pixelText}
  font-size: ${FONT.sm};
  color: ${C.textDim};
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
`;

const Pop = styled.div`
  ${win('blue')}
  ${pixelText}
  position: absolute; left: 0; top: calc(100% + ${SP.sm});
  z-index: 60;
  width: 280px;
  max-height: min(60vh, 420px);
  overflow-y: auto;
  color: ${C.text};
  display: flex; flex-direction: column; gap: ${SP.sm};
  ${lMedia.compact} { width: 240px; max-height: calc(100vh - 72px); max-height: calc(100dvh - 72px); }

  &::-webkit-scrollbar { width: 10px; }
  &::-webkit-scrollbar-track { background: ${C.panelSunk}; border: ${SCALE}px solid ${C.ink}; }
  &::-webkit-scrollbar-thumb { background: ${C.divider}; border: ${SCALE}px solid ${C.ink}; }
`;

const PopHead = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.gold};
  display: flex; align-items: center; justify-content: space-between; gap: ${SP.sm};
  padding-bottom: ${SP.xs};
  border-bottom: ${SCALE}px solid ${C.ink};
`;

const PopCount = styled.span`
  color: ${C.textDim};
`;

const PopClose = styled.button`
  background: none; border: none; color: ${C.textDim};
  font-size: ${FONT.sm}; cursor: pointer; padding: 0 ${SP.xs};
  min-width: 28px; min-height: 28px;
  &:focus-visible { outline: 2px solid ${C.gold}; }
`;

const PopList = styled.div`
  display: flex; flex-direction: column; gap: ${SP.xs};
`;

/** 목록 창의 한 줄 — 왼쪽 아이콘 칸이 없으니 안쪽 여백을 양쪽에 같게. */
const PopItem = styled(SynItem)`
  padding: ${SP.xs} ${SP.sm};
`;

const PopEmpty = styled.p`
  margin: 0;
  font-size: ${FONT.sm};
  color: ${C.textDim};
`;
