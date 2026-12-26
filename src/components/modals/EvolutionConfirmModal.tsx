// src/components/modals/EvolutionConfirmModal.tsx

import React from 'react';
import { LiveSprite } from '../shared/LiveSprite';
import styled from 'styled-components';
import { lMedia } from '../../utils/responsive.utils';
import { Emoji } from '../shared/Emoji';
import { useTranslation, pickJosa } from '../../i18n';
import { C, FONT, SP } from '../../styles/tokens';
import { btn, pixelBold, shadowLg, focusRing } from '../../styles/pixel';
import { useGameStore } from '../../store/gameStore';
import { ModalOverlay, MODAL_ACCENT, ModalBody, ModalPlainBox, ModalPlainHeader } from '../shared/modal.styles';

// ─── 반응형 헬퍼 ──────────────────────────────────────────────────────────────
const LSm   = lMedia.phoneSm;  // landscape + max-height ≤520px

/** 빈 큐의 공용 참조 — `|| []` 는 셀렉터를 부를 때마다 새 배열이라 스토어가 바뀔 때마다 다시 그리게 된다. */
const EMPTY_QUEUE: never[] = [];

export const EvolutionConfirmModal: React.FC = () => {
  const { t } = useTranslation();
  const evolutionConfirmQueue = useGameStore(state => state.evolutionConfirmQueue || EMPTY_QUEUE);
  const towers = useGameStore(state => state.towers);
  const evolvePokemon = useGameStore(state => state.evolvePokemon);

  if (evolutionConfirmQueue.length === 0) return null;

  const current = evolutionConfirmQueue[0];
  const tower = towers.find(t => t.id === current.towerId);

  if (!tower) return null;

  const handleEvolve = async (targetId: number) => {
    await evolvePokemon(current.towerId, undefined, targetId);
  };

  const handleCancel = () => {
    useGameStore.setState(state => ({
      evolutionConfirmQueue: state.evolutionConfirmQueue.slice(1)
    }));
  };

  return (
    <ModalOverlay>
      <ModalPlainBox $size="sm" $accent={MODAL_ACCENT.gold} $animate="slideUp">
        <Title><Emoji glyph="✨" size={16} /> {t('evoConfirm.title')}</Title>
        <ModalBody>
        <Sprite src={tower.sprite} alt={tower.displayName} />
        <Message>
          <strong>{tower.displayName}</strong>{pickJosa(tower.displayName + t('evoConfirm.messageSuffix')).slice(tower.displayName.length)}
        </Message>

        <Options>
          {current.evolutionOptions.map((option) => (
            <EvolveBtn
              key={option.targetId}
              onClick={() => handleEvolve(option.targetId)}
            >
              <EvolveBtnContent>
                <EvolveBtnTitle><Emoji glyph="✨" size={13} /> {t('evoConfirm.evolveTo', { name: option.targetName })}</EvolveBtnTitle>
                <EvolveBtnMethod>{option.method}</EvolveBtnMethod>
              </EvolveBtnContent>
            </EvolveBtn>
          ))}
        </Options>
        </ModalBody>

        <CancelBtn onClick={handleCancel}>
          <Emoji glyph="❌" size={13} /> {t('evoConfirm.cancel')}
        </CancelBtn>
      </ModalPlainBox>
    </ModalOverlay>
  );
};

// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.

/** 이 창은 Header가 따로 없어 제목이 그대로 띠가 된다. */
const Title = styled(ModalPlainHeader).attrs({ as: 'h2' })`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl};
  text-align: center;
  color: ${C.gold};

  ${lMedia.phone} { font-size: ${FONT.sm}; }
  ${LSm}  { font-size: ${FONT.sm}; }
`;

const Sprite = styled(LiveSprite)`
  width: 120px;
  height: 120px;
  display: block;
  margin: 0 auto ${SP.md};
  image-rendering: pixelated;

  ${lMedia.tablet} { width: 96px; height: 96px; }
  ${lMedia.phone}  { width: 80px; height: 80px; }
  ${LSm}   { width: 56px; height: 56px; margin-bottom: ${SP.xs}; }
`;

const Message = styled.p`
  font-size: ${FONT.sm};
  text-align: center;
  margin: 0 0 ${SP.lg};
  color: ${C.textSub};

  strong { color: ${C.text}; font-weight: 700; }

  ${lMedia.phone} { margin: 0 0 ${SP.md}; }
  ${LSm}  { margin: 0 0 ${SP.sm}; }
`;

const Options = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SP.sm};
  margin-bottom: ${SP.lg};

  ${lMedia.phone} { margin-bottom: ${SP.md}; }
  /* 폰 가로와 낮은 창(1024×600)은 키가 모자라 옆으로 놓는다. */
  @media (orientation: landscape) and (max-height: 640px) { margin-bottom: 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); }
`;

const EvolveBtn = styled.button`
  ${btn('gold')}
  ${pixelBold}
  padding: ${SP.sm} ${SP.md};
  font-size: ${FONT.sm};
  color: ${C.text};
  ${focusRing}
`;

const EvolveBtnContent = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SP.xs};
`;

const EvolveBtnTitle = styled.span`
  font-size: ${FONT.sm};
`;

const EvolveBtnMethod = styled.span`
  font-size: ${FONT.sm};
  color: ${C.textSub};
  font-weight: 400;
`;

const CancelBtn = styled.button`
  ${btn('plain')}
  ${pixelBold}
  flex-shrink: 0; margin-top: ${SP.sm};
  width: 100%;
  padding: ${SP.sm} ${SP.md};
  font-size: ${FONT.sm};
  color: ${C.text};
  ${focusRing}
`;
