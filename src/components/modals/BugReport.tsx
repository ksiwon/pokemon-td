// src/components/modals/BugReport.tsx
import React, { useState } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import styled from 'styled-components';
import { useTranslation } from '../../i18n';
import { C, FONT, ICON, SP } from '../../styles/tokens';
import { btn, sunken, pixelText, pixelBold, focusRing } from '../../styles/pixel';
import { Emoji } from '../shared/Emoji';
import { showToast } from '../shared/Toast';
import {
  ModalOverlay, ModalBox, ModalHeader, ModalTitle, ModalCloseBtn,
  ModalScrollBody, ModalFooter, MODAL_ACCENT,
} from '../shared/modal.styles';
import { lMedia, media } from '../../utils/responsive.utils';

// 포케리듬·레디언트와 같은 EmailJS 서비스·서식을 쓴다 — 받는 함이 하나라
// 제목 머리의 [게임 이름]으로 어느 게임 제보인지 가른다. 서식을 바꾸면 셋을 같이 바꿀 것.
// `@emailjs/browser`는 이 fetch 한 번을 감싼 것뿐이라 라이브러리 없이 REST로 부른다(포케리듬과 같음).
// 열쇠는 EmailJS가 공개용으로 준 public key다 — 받는 주소는 EmailJS 쪽 템플릿에 잠겨 있다.
const EMAILJS_API = 'https://api.emailjs.com/api/v1.0/email/send';
const EMAILJS_SERVICE = 'service_ymdrp77';
const EMAILJS_TEMPLATE = 'template_0gc815a';
const EMAILJS_PUBLIC_KEY = 'gjdzeRNJdHhXF2hZu';
const TO = 'getosukuri@gmail.com';

const MAX_TITLE = 60;
const MAX_BODY = 2000;
const MAX_EMAIL = 100;
/** 답장 받을 메일 모양 검사 — 빈 칸은 통과(선택 칸), 적었으면 이 모양이어야 보낸다 */
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * 사람이 안 적어 주는 것들. 개인을 가릴 것은 담지 않는다 — 판·언어·창 크기·브라우저까지.
 * 단 맨 앞의 「답장 받을 메일」은 플레이어가 스스로 적은 경우에만 채워진다.
 */
function machine(language: string, replyTo: string): string {
  return [
    `답장 받을 메일: ${replyTo || '안 적음'}`,
    `판 ${__APP_VERSION__}`,
    `언어 ${language}`,
    `창 ${window.innerWidth}×${window.innerHeight}`,
    navigator.userAgent,
  ].join('\n');
}

interface BugReportProps {
  onClose: () => void;
}

export const BugReport: React.FC<BugReportProps> = ({ onClose }) => {
  useModalEscape(onClose); // ESC 로 닫기(맨 위 모달만)
  const { t, language } = useTranslation();
  const [formData, setFormData] = useState({
    subject: '',
    message: '',
    email: '',
  });
  const [isSending, setIsSending] = useState(false);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
  };

  const replyTo = formData.email.trim();
  const emailInvalid = replyTo !== '' && !EMAIL_RE.test(replyTo);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const subject = formData.subject.trim();
    const message = formData.message.trim();
    if (isSending || !subject || !message || emailInvalid) return;
    setIsSending(true);

    try {
      const res = await fetch(EMAILJS_API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          service_id: EMAILJS_SERVICE,
          template_id: EMAILJS_TEMPLATE,
          user_id: EMAILJS_PUBLIC_KEY,
          template_params: {
            name: '아이기스 플레이어',
            title: `[아이기스] ${subject.slice(0, MAX_TITLE)}`,
            message: `${message.slice(0, MAX_BODY)}\n\n────────\n${machine(language, replyTo)}`,
            to_email: TO,
            reply_to: replyTo,
          },
        }),
      });
      if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);

      showToast(
        replyTo
          ? t('settings.bugReportSuccessEmail', { email: replyTo })
          : t('settings.bugReportSuccess'),
        'success',
      );
      onClose();
    } catch (error) {
      console.error('Email sending failed:', error);
      showToast(t('settings.bugReportFail'));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <ModalOverlay onClick={onClose}>
      <ModalBox $menu $size="sm" $accent={MODAL_ACCENT.cyan} onClick={(e) => e.stopPropagation()}>
        <ModalHeader>
          <ModalTitle><Emoji glyph="🐛" size={16} /> {t('settings.bugReportTitle')}</ModalTitle>
          <ModalCloseBtn onClick={onClose}>✕</ModalCloseBtn>
        </ModalHeader>

        <ModalScrollBody>
          <Form id="bug-report-form" onSubmit={handleSubmit}>
            {/* 보내기 전에 늘 보이게 맨 위에 둔다 — 낮은 창에서는 아래쪽이 스크롤 밖으로 밀린다 */}
            <Notice>{t('settings.bugNotice')}</Notice>

            <FormGroup>
              <Label htmlFor="bug-subject">{t('settings.bugSubject')} *</Label>
              <Input
                type="text"
                id="bug-subject"
                name="subject"
                value={formData.subject}
                onChange={handleChange}
                required
                maxLength={MAX_TITLE}
                placeholder={t('settings.bugSubjectPlaceholder')}
              />
            </FormGroup>

            <FormGroup>
              <Label htmlFor="bug-message">{t('settings.bugMessage')} *</Label>
              <TextArea
                id="bug-message"
                name="message"
                value={formData.message}
                onChange={handleChange}
                required
                maxLength={MAX_BODY}
                rows={6}
                placeholder={t('settings.bugMessagePlaceholder')}
              />
            </FormGroup>

            <FormGroup>
              <Label htmlFor="bug-email">{t('settings.bugEmail')}</Label>
              <Input
                type="email"
                id="bug-email"
                name="email"
                autoComplete="email"
                value={formData.email}
                onChange={handleChange}
                maxLength={MAX_EMAIL}
                placeholder={t('settings.bugEmailPlaceholder')}
                aria-invalid={emailInvalid}
                aria-describedby={emailInvalid ? 'bug-email-error' : undefined}
              />
              {emailInvalid && <FieldError id="bug-email-error"><Emoji glyph="⚠️" size={ICON.sm} color={C.red} /> {t('settings.bugEmailInvalid')}</FieldError>}
            </FormGroup>

          </Form>
        </ModalScrollBody>

        {/* 「제보하기」는 스크롤 밖 바닥 줄 — 낮은 창(1024×600 · 1366×641)에서 본문 아래로 잘려 보이지 않던 것.
            폼 밖에 있어도 form 속성으로 같은 폼을 제출한다 */}
        <ModalFooter>
          <SubmitButton type="submit" form="bug-report-form" disabled={isSending || emailInvalid}>
            {isSending ? t('settings.bugSending') : t('settings.bugSend')}
          </SubmitButton>
        </ModalFooter>
      </ModalBox>
    </ModalOverlay>
  );
};

// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.

const Form = styled.form`
  display: flex;
  flex-direction: column;
  gap: ${SP.md};
  padding: ${SP.sm} ${SP.xs};
`;

const FormGroup = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${SP.xs};
`;

const Label = styled.label`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
`;

/** 입력칸 — 한 단 파인 면. 유리 인풋을 걷어냈다. */
const Input = styled.input`
  ${sunken()}
  ${pixelText}
  width: 100%;
  padding: ${SP.sm} ${SP.md};
  font-size: ${FONT.sm};
  color: ${C.text};
  outline: none;
  ${focusRing}
  box-sizing: border-box;

  ${focusRing}
  /* 폰: 16px 아래 글자의 칸은 아이폰 Safari가 누르는 순간 화면을 확대한다 */
  ${media.mobile} { font-size: 16px; }
  ${lMedia.phone} { font-size: 16px; }
  ${lMedia.phoneSm} { font-size: 16px; }
  &::placeholder { color: ${C.textDim}; }
`;

const TextArea = styled.textarea`
  ${sunken()}
  ${pixelText}
  width: 100%;
  padding: ${SP.sm} ${SP.md};
  font-size: ${FONT.sm};
  color: ${C.text};
  outline: none;
  ${focusRing}
  resize: vertical;
  box-sizing: border-box;

  ${focusRing}
  /* 폰: 16px 아래 글자의 칸은 아이폰 Safari가 누르는 순간 화면을 확대한다 */
  ${media.mobile} { font-size: 16px; }
  ${lMedia.phone} { font-size: 16px; }
  ${lMedia.phoneSm} { font-size: 16px; }
  &::placeholder { color: ${C.textDim}; }
`;

/** 잘못된 메일 — 칸 바로 아래에 작게. 빨강은 아이콘이 진다(DESIGN.md '대비') */
const FieldError = styled.span`
  ${pixelText}
  font-size: ${FONT.sm};
  color: ${C.text};
`;

/** 늦을 수 있다는 안내 — 폼 맨 위, 흐린 글씨로 */
const Notice = styled.p`
  ${pixelText}
  margin: 0;
  font-size: ${FONT.sm};
  line-height: 1.5;
  color: ${C.textDim};
  word-break: var(--word-break);
`;

const SubmitButton = styled.button`
  ${btn('blue')}
  ${pixelBold}
  width: 100%;
  padding: ${SP.sm};
  color: ${C.text};
  font-size: ${FONT.sm};
  ${focusRing}
`;
