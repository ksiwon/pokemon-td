// src/hooks/useModalEscape.ts
import { useEffect, useRef } from 'react';

/**
 * ESC 로 모달 닫기 — 열린 모달 중 **맨 위 하나만** 닫는다.
 *
 * 공용 모달은 스타일(ModalOverlay/ModalBox)만 나눠 쓰고 컴포넌트 껍데기가 없어서, 닫을 수 있는
 * 모달마다 이 훅을 한 줄 건다. 바깥 클릭·✕ 로 닫히는 모달에만 쓴다 — 진화 확인·웨이브 보상처럼
 * 반드시 골라야 하는 모달에는 걸지 않는다.
 *
 * 맨 위 판정: 마운트 순서대로 쌓는 스택. 설정 위에 버그 제보를 열면 ESC 는 제보만 닫는다.
 * 판 위 ESC 와의 관계: window **캡처** 단계에서 받아 처리하면 전파를 끊는다. 그래서 모달이 떠 있는
 * 동안엔 GameCanvas 의 배치 취소 ESC(window 버블 단계)가 같이 돌지 않고, 모달이 없을 때만 돈다.
 */
const stack: Array<{ current: () => void }> = [];

const onKeyDown = (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.repeat || e.isComposing) return;
  const top = stack[stack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  top.current();
};

export function useModalEscape(onClose: () => void, enabled = true) {
  const ref = useRef(onClose);
  ref.current = onClose;

  useEffect(() => {
    if (!enabled) return;
    const entry = { current: () => ref.current() };
    if (stack.length === 0) window.addEventListener('keydown', onKeyDown, true);
    stack.push(entry);
    return () => {
      const i = stack.indexOf(entry);
      if (i >= 0) stack.splice(i, 1);
      if (stack.length === 0) window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled]);
}
