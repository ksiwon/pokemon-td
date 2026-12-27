import { useState } from 'react';
import styled from 'styled-components';
import { media, lMedia } from '../../utils/responsive.utils';
import { Screen } from '../shared/screen';
import { SpriteParade } from '../shared/scene';
import { authService } from '../../services/AuthService';
import { Settings } from '../modals/Settings';
import { useTranslation } from '../../i18n';
import { Emoji } from '../shared/Emoji';
import { ChevronLeft, WifiOff } from 'lucide-react';
import { C, FONT, SP, SCALE, ICON } from '../../styles/tokens';
import { win, winThin, btn, btnThin, menuScale, MENU_ZOOM, sunken, backdrop, LANDING_MAP, pixelText, pixelBold, shadowLg, focusRing } from '../../styles/pixel';

export const LoginScreen = () => {
  const { t } = useTranslation();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [guestMode, setGuestMode] = useState(false);
  const [nickname, setNickname] = useState('');
  const [showSettings, setShowSettings] = useState(false);
  // [FREE-TIER] 무료 서버 한계로 로그인 실패 시 오프라인 안내/CTA 노출
  const [serverLimited, setServerLimited] = useState(false);

  const getErrorMessage = (err: any) => {
    const code = err?.code;
    if (code === 'auth/popup-closed-by-user') return t('login.errPopupClosed');
    if (code === 'auth/network-request-failed') return t('login.errNetwork');
    return err?.message || t('login.errDefault');
  };

  // 유저가 직접 팝업을 닫은 경우는 서버 한계가 아님 → 오프라인 안내 띄우지 않음
  const isUserCancellation = (code?: string) =>
    code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request';

  const handleGoogleLogin = async () => {
    setLoading(true); setError('');
    try { await authService.signInWithGoogle(); }
    catch (err: any) {
      setError(getErrorMessage(err));
      if (!isUserCancellation(err?.code)) setServerLimited(true);
    }
    finally { setLoading(false); }
  };

  const handleGuestLogin = async () => {
    if (loading) return; // 단추는 잠기지만 입력 칸의 Enter 는 그대로 들어온다 — 연타로 두 번 가입하지 않게
    const trimmed = nickname.trim();
    if (!trimmed) { setError(t('login.errEmpty')); return; }
    if (trimmed.length < 2 || trimmed.length > 12) { setError(t('login.errLength')); return; }
    setLoading(true); setError('');
    try { await authService.signInAsGuest(trimmed); }
    catch (err: any) {
      setError(getErrorMessage(err));
      if (!isUserCancellation(err?.code)) setServerLimited(true);
    }
    finally { setLoading(false); }
  };

  // [FREE-TIER] 오프라인(로컬 전용) 진입 — Firebase 호출 없음
  const handleOfflinePlay = () => {
    const name = guestMode ? nickname.trim() : '';
    // 기본 닉네임은 UI 언어를 따른다 — AuthService는 언어를 모르므로 여기서 넘긴다.
    authService.enterOfflineMode(name || t('login.defaultOfflineName'), !name);
    // App의 onAuthStateChange 리스너가 원래 가려던 화면(허용 목록) 또는 '/'로 이동시킴
  };

  return (
    <>
      <Root>
        <SettingsBtn onClick={() => setShowSettings(true)}>
          <Emoji glyph="⚙" size={14} /> {t('nav.settings')}
        </SettingsBtn>

        <Layout>
          {/* 타이틀 화면 — 엠블럼 · 글자 로고 · 한 줄 소개. 아래로는 야생 포켓몬이 지나간다. */}
          <BrandPanel>
            <BrandLogo src="/images/pokemon-aegis.webp" alt="Pokemon Aegis" />
            <BrandTagline>{t('login.brandTagline')}</BrandTagline>
            <BrandFeatures>
              <Feature><FeatureDot />{t('login.feat1')}</Feature>
              <Feature><FeatureDot />{t('login.feat2')}</Feature>
              <Feature><FeatureDot />{t('login.feat3')}</Feature>
              <Feature><FeatureDot />{t('login.feat4')}</Feature>
            </BrandFeatures>
            <SpriteParade anchor="parent" count={5} />
          </BrandPanel>

          <FormPanel>
            <FormCard>
              <MobileLogo src="/images/pokemon-aegis.webp" alt="Pokemon Aegis" />
              <FormHeading>{t('login.signInHeading')}</FormHeading>
              <FormSubheading>{t('login.title')}</FormSubheading>

              {!guestMode ? (
                <>
                  <GoogleBtn onClick={handleGoogleLogin} disabled={loading}>
                    <GoogleLetter>G</GoogleLetter>
                    <span>{loading ? t('login.loggingIn') : t('login.google')}</span>
                  </GoogleBtn>
                  <OrRow><OrLine /><OrText>{t('login.or')}</OrText><OrLine /></OrRow>
                  <GhostBtn onClick={() => { setGuestMode(true); setError(''); }} disabled={loading}>
                    <BtnIcon><Emoji glyph="👤" size={16} /></BtnIcon>
                    <span>{t('login.guestBtn')}</span>
                  </GhostBtn>
                </>
              ) : (
                <GuestForm>
                  <GuestInput
                    type="text"
                    placeholder={t('login.guestPlaceholder')}
                    value={nickname}
                    onChange={e => setNickname(e.target.value)}
                    // 한글 조합 중 Enter 는 글자를 확정하는 키다 — 그때 보내면 두 번 불리거나 마지막 글자가 빠진다.
                    onKeyDown={e => e.key === 'Enter' && !e.nativeEvent.isComposing && e.keyCode !== 229 && handleGuestLogin()}
                    maxLength={12}
                    autoFocus
                  />
                  <GuestChars>{nickname.length}/12</GuestChars>
                  <ConfirmBtn onClick={handleGuestLogin} disabled={loading}>
                    {loading ? t('login.guestEntering') : t('login.guestEnter')}
                  </ConfirmBtn>
                  <CancelLink type="button" onClick={() => { setGuestMode(false); setError(''); setNickname(''); }}>
                    <ChevronLeft size={ICON.sm} aria-hidden />{t('login.cancel')}
                  </CancelLink>
                </GuestForm>
              )}

              {error && <ErrorBox>{error}</ErrorBox>}

              {/* [FREE-TIER] 무료 서버 한계 안내 + 오프라인 진입 */}
              {serverLimited && (
                <LimitBox>
                  <LimitTitle>{t('login.serverLimitedTitle')}</LimitTitle>
                  <LimitDesc>{t('login.serverLimitedDesc')}</LimitDesc>
                </LimitBox>
              )}

              <OfflineBtn onClick={handleOfflinePlay} disabled={loading} $highlight={serverLimited}>
                <BtnIcon><WifiOff size={16} aria-hidden /></BtnIcon>
                {/* 괄호 안은 한 덩어리로 접는다 */}
                <span>{t('login.offlinePlay').split(/ (?=[(（])/).map((part, i, all) => <NoBreak key={i}>{part}{i < all.length - 1 ? ' ' : ''}</NoBreak>)}</span>
              </OfflineBtn>

              <Notice>{serverLimited ? t('login.offlineHint') : guestMode ? t('login.noticeGuest') : t('login.noticeDefault')}</Notice>
            </FormCard>
          </FormPanel>
        </Layout>
      </Root>
      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
    </>
  );
};

// ─── styled ──────────────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.
//
// 걷어낸 것: 별똥별 배경(장식용 파티클), eyebrow(letter-spacing 0.4em),
//           유리 카드 + backdrop-filter, 스태거 fadeUp, hover 떠오름+글로우,
//           둥근 모서리, Tailwind 팔레트(#2563eb #10b981 #f59e0b …).
// 배경은 실제 게임 맵을 어둡게 깐다 — backdrop().

const Root = styled(Screen)`
  ${backdrop(LANDING_MAP, 'scene')}
  position: relative; z-index: 10;
`;

const SettingsBtn = styled.button`
  ${btnThin('plain')}
  ${menuScale}
  ${pixelBold}
  position: fixed; top: ${SP.lg}; right: ${SP.lg}; z-index: 100;
  display: flex; align-items: center; gap: ${SP.xs};
  color: ${C.text}; padding: ${SP.xs} ${SP.sm};
  font-size: ${FONT.sm};
  ${focusRing}
  ${media.mobile}   { top: ${SP.md}; right: ${SP.md}; }
  /* 폰 가로에서는 로그인 창이 화면 위끝까지 올라온다 — 오른쪽 위에 두면 창 모서리를 덮는다. 왼쪽 위로 옮긴다. */
  ${lMedia.phoneSm} { top: ${SP.sm}; left: ${SP.sm}; right: auto; }
`;

const Layout = styled.div`
  ${menuScale}
  flex: 1; display: grid; grid-template-columns: 1fr 1fr; min-height: 100vh;
  ${media.tablet} { grid-template-columns: 1fr; }
  /* 폰 가로는 높이가 모자란다. 폭이 좁아도 로고를 왼쪽에 두어 창이 한 화면에 들어오게 한다 */
  ${lMedia.phoneSm} { grid-template-columns: 1fr 1fr; min-height: 100dvh; }
  ${lMedia.bigMenu} { min-height: calc(100vh / ${MENU_ZOOM}); }
`;

/**
 * 타이틀 쪽 — 가운데에 세로로 쌓는다. 예전엔 오른쪽에 먹선 세로줄을 그어 화면을 반으로 갈랐는데,
 * 그 줄 때문에 타이틀 화면이 아니라 '좌우 분할 로그인 폼'으로 읽혔다. 줄을 걷고 한 장면으로 둔다.
 */
const BrandPanel = styled.div`
  display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: ${SP.xs};
  padding: ${SP.xxl} ${SP.xl} ${SP.xxl};
  position: relative; text-align: center;
  ${media.tablet} { display: none; }
  ${lMedia.phoneSm} { display: flex; padding: 44px ${SP.sm} ${SP.sm}; } /* 위는 「설정」 자리 */
`;

const BrandLogo = styled.img`
  /* 엠블럼이 곧 타이틀이다(그림 안에 게임 이름이 들어 있다) — 글자 로고를 따로 겹치지 않는다. */
  height: 300px; object-fit: contain;
  margin-bottom: ${SP.sm};
  ${lMedia.tablet} { height: 200px; }
  ${lMedia.phoneSm} { height: 136px; margin-bottom: 0; }
`;

/** 맨바닥(맵) 위의 글자 — 16px 굵은 글자 + 그림자로 받친다. */
const BrandTagline = styled.div`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl}; color: ${C.gold};
`;

/** 특징 넉 줄은 명패에 담는다. 맵 위에 12px 글자를 그냥 흘리면 풀·나무 무늬에 묻힌다. */
const BrandFeatures = styled.div`
  ${winThin('plain')}
  display: grid; grid-template-columns: repeat(2, auto); gap: ${SP.xs} ${SP.lg};
  padding: ${SP.sm} ${SP.md};
  margin-top: ${SP.lg};
  text-align: left;
  ${lMedia.phoneSm} { grid-template-columns: auto; gap: 0; margin-top: ${SP.xs}; padding: ${SP.xs} ${SP.sm}; }
`;

const Feature = styled.div`
  display: flex; align-items: center; gap: ${SP.sm};
  font-size: ${FONT.sm}; color: ${C.textSub};
  white-space: nowrap;
`;

/** 목록 점 — 원이 아니라 네모. */
const FeatureDot = styled.div`
  width: 6px; height: 6px; background: ${C.gold}; flex-shrink: 0;
`;

const FormPanel = styled.div`
  display: flex; align-items: center; justify-content: center;
  padding: ${SP.xxl} ${SP.lg};
  ${media.tablet}   { padding: ${SP.xxl} ${SP.lg}; }
  /* 키가 작은 폰에서는 창이 화면 위끝까지 온다. 오른쪽 위 「설정」의 자리를 비운다 */
  ${media.mobile}   { padding-top: 56px; }
  ${lMedia.phoneSm} { padding: ${SP.sm}; }
  ${lMedia.phone}   { padding: ${SP.xs} ${SP.sm}; }
`;

/** 로그인 창 — 창틀 안에 담는다. */
const FormCard = styled.div`
  word-break: var(--word-break); text-wrap: pretty; /* 「기기 / 에선」처럼 낱말 가운데서 접히지 않게 */
  ${win('gold')}
  width: 100%; max-width: 400px;
  padding: ${SP.xl};
  ${lMedia.phoneSm} { padding: 0 ${SP.sm} ${SP.sm}; }
`;

const MobileLogo = styled.img`
  /* 좁은 화면에서는 왼쪽 타이틀이 통째로 숨는다 — 창 안의 엠블럼이 유일한 타이틀이라 작게 두지 않는다. */
  display: none; height: 120px; object-fit: contain;
  margin: 0 auto ${SP.lg};
  ${media.tablet}   { display: block; }
  ${lMedia.phoneSm} { display: none; }
`;

const FormHeading = styled.h2`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xl}; color: ${C.text};
  margin: 0 0 ${SP.xs};
`;

const FormSubheading = styled.p`
  font-size: ${FONT.sm}; color: ${C.textSub};
  margin: 0 0 ${SP.xl};
  ${lMedia.phoneSm} { margin-bottom: ${SP.sm}; }
  ${lMedia.phone}   { display: none; } /* 로고가 바로 옆에 있다. 게스트 이름 칸까지 한 화면에 */
`;

const GoogleBtn = styled.button`
  ${btn('blue')}
  ${pixelBold}
  width: 100%; display: flex; align-items: center; gap: ${SP.md};
  padding: ${SP.sm} ${SP.md};
  color: ${C.text}; font-size: ${FONT.sm};
  margin-bottom: ${SP.md};
  ${focusRing}
  ${lMedia.phoneSm} { ${btnThin('blue')} min-height: 44px; margin-bottom: 0; }
`;

const GoogleLetter = styled.div`
  width: 24px; height: 24px;
  background: ${C.panelSunk};
  border: 2px solid ${C.ink};
  display: flex; align-items: center; justify-content: center;
  font-size: ${FONT.sm}; flex-shrink: 0;
  text-shadow: none;
`;

const OrRow = styled.div`display: flex; align-items: center; gap: ${SP.md}; margin: ${SP.md} 0; ${lMedia.phoneSm} { margin: ${SP.xs} 0; }`;
const OrLine = styled.div`flex: 1; height: ${SCALE}px; background: ${C.divider};`;
/** uppercase 를 걷어낸 자리 — 번역된 '또는' 그대로. */
const NoBreak = styled.span`display: inline-block; white-space: pre-wrap;`;

const OrText = styled.span`font-size: ${FONT.sm}; color: ${C.textDim};`;

const GhostBtn = styled(GoogleBtn)`
  ${btn('plain')}
  margin-bottom: 0;
  ${lMedia.phoneSm} { ${btnThin('plain')} }
`;

/** 버튼 왼쪽 아이콘 자리 — Google 「G」 칸과 같은 24×24. 세 버튼(구글·게스트·오프라인)의 높이·글자 시작점이 같아진다. */
const BtnIcon = styled.span`
  width: 24px; height: 24px; flex-shrink: 0;
  display: flex; align-items: center; justify-content: center;
  font-size: ${ICON.lg}px; line-height: 1;
`;

const GuestForm = styled.div`display: flex; flex-direction: column; gap: ${SP.xs};`;

const GuestInput = styled.input`
  ${sunken()}
  ${pixelText}
  width: 100%; padding: ${SP.sm} ${SP.md};
  color: ${C.text}; font-size: ${FONT.sm}; outline: none; box-sizing: border-box;
  ${focusRing}
  ${focusRing}
  /* 폰: 16px 아래 글자의 칸은 아이폰 Safari가 누르는 순간 화면을 확대한다(BugReport 입력 칸과 같은 처리) */
  ${media.mobile} { font-size: 16px; }
  ${lMedia.phone} { font-size: 16px; }
  ${lMedia.phoneSm} { font-size: 16px; }
  &::placeholder { color: ${C.textDim}; }
`;

const GuestChars = styled.div`
  text-align: right; font-size: ${FONT.sm}; color: ${C.textDim};
`;

const ConfirmBtn = styled.button`
  ${btn('green')}
  ${pixelBold}
  width: 100%; padding: ${SP.sm};
  color: ${C.text}; font-size: ${FONT.sm};
  ${focusRing}
  ${lMedia.phoneSm} { ${btnThin('green')} min-height: 44px; }
`;

/** 글자 링크 모양의 버튼 — 예전엔 span 이라 키보드로 닿지 않았고, 화살표는 '←' 글자였다. */
const CancelLink = styled.button`
  display: flex; align-items: center; justify-content: center; gap: ${SP.xs};
  margin: ${SP.sm} auto 0; padding: ${SP.xs} ${SP.sm};
  background: none; border: 0; font: inherit;
  font-size: ${FONT.sm}; color: ${C.textDim}; cursor: pointer;
  @media (hover: hover) { &:hover { color: ${C.text}; } }
  ${focusRing}
  ${lMedia.phoneSm} { margin-top: 0; }
`;

const ErrorBox = styled.div`
  ${winThin('red')}
  margin-top: ${SP.md}; padding: ${SP.sm};
  /* 빨강 글자는 어느 면 위에서도 4.5:1 미만 — 위험 표시는 빨간 창틀이 진다(DESIGN.md '대비') */
  color: ${C.text}; font-size: ${FONT.sm};
  text-shadow: 1px 1px 0 ${C.textShadow};
`;

/* [FREE-TIER] 무료 서버 한계 안내 박스 */
const LimitBox = styled.div`
  ${winThin('gold')}
  margin-top: ${SP.md}; padding: ${SP.sm};
`;

const LimitTitle = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.gold}; margin-bottom: ${SP.xs};
`;

const LimitDesc = styled.div`
  font-size: ${FONT.sm}; color: ${C.textSub};
`;

/* [FREE-TIER] 오프라인 플레이 버튼 ($highlight: 서버 한계 시 강조) — 위 두 버튼과 같은 틀(아이콘 칸 + 왼쪽 정렬) */
const OfflineBtn = styled.button<{ $highlight?: boolean }>`
  ${p => btn(p.$highlight ? 'gold' : 'plain')}
  ${pixelBold}
  width: 100%; margin-top: ${SP.md}; padding: ${SP.sm} ${SP.md};
  display: flex; align-items: center; gap: ${SP.md}; text-align: left;
  font-size: ${FONT.sm};
  color: ${p => (p.$highlight ? C.gold : C.text)};
  ${focusRing}
  ${lMedia.phoneSm} { ${p => btnThin(p.$highlight ? 'gold' : 'plain')} min-height: 44px; margin-top: ${SP.sm}; }
`;

const Notice = styled.div`
  margin-top: ${SP.xl}; font-size: ${FONT.sm}; color: ${C.textDim};
  text-align: center;
  ${lMedia.phoneSm} { margin-top: ${SP.sm}; }
`;
