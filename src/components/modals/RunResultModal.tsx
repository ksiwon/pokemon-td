// src/components/modals/RunResultModal.tsx — 싱글·스토리에서 졌을 때의 결과 화면.
// 다시 할 까닭을 준다: 지난 기록과의 차이, 가장 많이 잡은 포켓몬, 라이프를 많이 깎은 적.
import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import { useGameStore } from '../../store/gameStore';
import { pokeAPI } from '../../api/pokeapi';
import { saveService } from '../../services/SaveService';
import { useTranslation } from '../../i18n';
import { frontSprite } from '../shared/scene';
import { LiveSprite } from '../shared/LiveSprite';
import { runResult } from '../../game/runLog';
import { C, FONT, SP } from '../../styles/tokens';
import { btn, focusRing, pixelBold, pixelText, shadowLg, sunken, win } from '../../styles/pixel';
import { lMedia } from '../../utils/responsive.utils';

export const RunResultModal: React.FC<{ story: boolean; onRetry: () => void; onLeave: () => void }> = ({ story, onRetry, onLeave }) => {
  const { t } = useTranslation();
  // 판은 이미 끝났다 — 열릴 때 한 번만 읽는다.
  const [r] = useState(() => {
    const s = useGameStore.getState();
    const best = story ? null : (saveService.load().stats.mapBest ?? {})[s.currentMap] ?? 0;
    return runResult(s.wave, s.towers, s.runLog, best);
  });
  // 적은 영어 이름으로 태어난다(능력치 표가 그렇다) — 화면 언어의 이름을 받아 바꿔 단다. 못 받으면 그대로 둔다.
  const [names, setNames] = useState<Record<number, string>>({});
  useEffect(() => {
    let on = true;
    for (const l of r.leaks) pokeAPI.getPokemon(l.id).then(p => { if (on) setNames(n => ({ ...n, [l.id]: p.displayName })); }).catch(() => {});
    return () => { on = false; };
  }, [r]);
  // autoFocus 는 단추까지 화면을 굴려 폰에서 제목을 가린다
  const focusNoScroll = useCallback((el: HTMLButtonElement | null) => el?.focus({ preventScroll: true }), []);

  return (
    <Overlay>
      <Box role="dialog" aria-modal="true" aria-labelledby="run-result-title">
        <Title id="run-result-title">{t('gameLayout.gameOverTitle')}</Title>
        <Reached>{t('gameLayout.waveReached', { wave: r.wave })}</Reached>
        {r.prev !== null && (
          <Record $good={r.cleared > r.prev}>
            {r.cleared > r.prev
              ? r.prev === 0 ? t('gameLayout.resultFirst', { wave: r.cleared }) : t('gameLayout.resultNewBest', { prev: r.prev, wave: r.cleared })
              : r.prev > 0 ? t('gameLayout.resultBest', { prev: r.prev, wave: r.cleared }) : t('gameLayout.resultNone')}
          </Record>
        )}
        <Panels>
          {r.ace && (
            <Panel>
              <Label>{t('gameLayout.resultAce')}</Label>
              <Row><Face src={r.ace.sprite} /><Name>{r.ace.name}</Name><Num>{t('gameLayout.resultKills', { n: r.ace.kills })}</Num></Row>
            </Panel>
          )}
          {r.leaks.length > 0 && (
            <Panel>
              <Label>{t('gameLayout.resultLeaks')}</Label>
              {r.leaks.map(l => (
                <Row key={l.id}><Face src={frontSprite(l.id)} /><Name>{names[l.id] ?? l.name}</Name><Num>{t('gameLayout.resultLives', { n: l.lives })}</Num></Row>
              ))}
            </Panel>
          )}
        </Panels>
        <Buttons>
          <Btn $c="blue" ref={focusNoScroll} onClick={onRetry}>{t(story ? 'gameLayout.retryChapter' : 'gameLayout.retryMap')}</Btn>
          <Btn $c="plain" onClick={onLeave}>{t(story ? 'gameLayout.toChapters' : 'gameLayout.toMaps')}</Btn>
        </Buttons>
      </Box>
    </Overlay>
  );
};

const Overlay = styled.div`
  position: fixed; inset: 0; z-index: 9999;
  display: flex; justify-content: center; align-items: center;
  background: rgba(20, 16, 26, 0.86);
`;
const Box = styled.div`
  ${win('red')}
  ${pixelText}
  width: min(560px, 94vw); max-height: 96vh; overflow-y: auto;
  padding: ${SP.xl};
  text-align: center; color: ${C.text}; font-size: ${FONT.sm};
  ${lMedia.compact} { padding: 0 ${SP.md}; }
`;
const Title = styled.h2`
  ${pixelBold}
  ${shadowLg}
  margin: 0 0 ${SP.sm};
  font-size: ${FONT.display}; color: ${C.text};
  ${lMedia.compact} { margin: 0; font-size: ${FONT.xl}; }
`;
const Reached = styled.p`${pixelBold} margin: 0; font-size: ${FONT.lg};`;
const Record = styled.p<{ $good: boolean }>`
  margin: ${SP.xs} 0 0;
  color: ${p => (p.$good ? C.gold : C.textSub)};
`;
const Panels = styled.div`
  display: flex; flex-wrap: wrap; align-items: stretch; gap: ${SP.md};
  margin-top: ${SP.lg};
  ${lMedia.compact} { gap: ${SP.sm}; margin-top: ${SP.sm}; }
`;
const Panel = styled.div`
  ${sunken()}
  flex: 1 1 200px; min-width: 0;
  padding: ${SP.sm} ${SP.md};
  text-align: left;
`;
const Label = styled.div`color: ${C.textSub}; font-size: ${FONT.sm}; margin-bottom: ${SP.xs};`;
const Row = styled.div`display: flex; align-items: center; gap: ${SP.sm};`;
const Face = styled(LiveSprite)`width: 48px; height: 48px; margin: 0; ${lMedia.compact} { width: 28px; height: 28px; }`;
const Name = styled.span`flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`;
const Num = styled.span`${pixelBold} flex-shrink: 0;`;
const Buttons = styled.div`
  display: flex; justify-content: center; flex-wrap: wrap; gap: ${SP.md};
  margin-top: ${SP.lg};
  ${lMedia.compact} { margin-top: ${SP.sm}; }
`;
const Btn = styled.button<{ $c: 'blue' | 'plain' }>`
  ${p => btn(p.$c)}
  ${pixelBold}
  ${focusRing}
  min-width: 160px; min-height: 44px;
  padding: ${SP.sm} ${SP.lg};
  font-size: ${FONT.sm}; color: ${C.text};
`;
