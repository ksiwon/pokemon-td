// src/components/shared/Confirm.tsx
// 되묻는 창 — 브라우저 window.confirm 의 대체재. 창틀이 게임과 같고, 게임 화면을 얼리지 않는다.
// 컴포넌트 안팎 어디서나 `if (!(await askConfirm(문구))) return;` 으로 쓴다. 호스트는 App 최상단에 하나(Toast 와 같은 구조).
import { useEffect, useSyncExternalStore } from 'react';
import styled from 'styled-components';
import { C, FONT, SP } from '../../styles/tokens';
import { btn, pixelText, pixelBold, focusRing } from '../../styles/pixel';
import { MODAL_ACCENT, ModalOverlay, ModalPlainBox } from './modal.styles';
import { useTranslation } from '../../i18n';

interface Ask { message: string; ok?: string; resolve: (yes: boolean) => void }

let current: Ask | null = null;
const listeners = new Set<() => void>();
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const show = (next: Ask | null) => { current = next; listeners.forEach(l => l()); };

/** @param ok 확인 단추에 적을 말(기본 「확인」). @returns 확인을 눌렀으면 true. */
export function askConfirm(message: string, ok?: string): Promise<boolean> {
  current?.resolve(false); // 앞의 물음은 답하지 않은 것으로 닫는다
  return new Promise(resolve => show({ message, ok, resolve }));
}

export function ConfirmHost() {
  const { t } = useTranslation();
  const ask = useSyncExternalStore(subscribe, () => current, () => current);

  useEffect(() => {
    if (!ask) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault(); e.stopImmediatePropagation();
      answer(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [ask]);

  if (!ask) return null;
  return (
    <ModalOverlay $zIndex={5000}>
      <ModalPlainBox $menu $size="sm" $accent={MODAL_ACCENT.gold} style={{ margin: 'auto' }} role="alertdialog" aria-modal="true" aria-describedby="confirm-message">
        <Message id="confirm-message">{ask.message}</Message>
        <Row>
          <Button $v="plain" autoFocus onClick={() => answer(false)}>{t('common.cancel')}</Button>
          <Button $v="gold" onClick={() => answer(true)}>{ask.ok ?? t('common.confirm')}</Button>
        </Row>
      </ModalPlainBox>
    </ModalOverlay>
  );
}

function answer(yes: boolean): void {
  const a = current;
  show(null);
  a?.resolve(yes);
}

const Message = styled.p`
  ${pixelText}
  margin: 0 0 ${SP.lg}; font-size: ${FONT.md}; color: ${C.text};
  text-align: center; white-space: pre-line; word-break: var(--word-break);
`;
const Row = styled.div`display: flex; gap: ${SP.sm}; justify-content: center;`;
const Button = styled.button<{ $v: 'plain' | 'gold' }>`
  ${p => btn(p.$v)}
  ${pixelBold}
  flex: 1; max-width: 180px; min-height: 44px;
  padding: ${SP.sm} ${SP.md}; font-size: ${FONT.sm}; color: ${C.text};
  ${focusRing}
`;
