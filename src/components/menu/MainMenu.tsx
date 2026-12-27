// src/components/menu/MainMenu.tsx
// ─────────────────────────────────────────────────────────────────────────────
// 포켓몬 게임 UI 문법(포케로그 참고)으로 재작성한 메인 메뉴.
// 로직·i18n 키·라우팅은 이전과 동일하고 껍데기만 바꿨다.
//
// 걷어낸 것들 (리뷰의 "AI가 디자인한 것 같다"의 직접적 원인):
//   · eyebrow — 11px/700/letter-spacing 0.25em/uppercase 소제목.
//     랜딩페이지 관용구이고, 한글에 자간 0.25em을 주면 "게 임 모 드 선 택"으로
//     벌어져 더 어색해진다.
//   · 기능 카드 — [둥근사각 아이콘칩]+[제목]+[회색 부제]+[→] 조합.
//   · 유리 카드 — rgba(255,255,255,0.03) 배경 + 1px 반투명 테두리 + blur.
//   · Tailwind 기본 팔레트(#3b82f6/#10b981/#f59e0b/#c084fc/#22d3ee).
//   · 별똥별 파티클 배경 — 장식용 웹 이펙트. 실제 게임 맵으로 대체했다.
//
// 대신 쓰는 것:
//   · 나인슬라이스 창틀(도트 PNG) — 모서리가 픽셀 계단이다.
//   · 글자 하드 그림자 — 포켓몬 UI의 필수 요소.
//   · 금색 한 겹(cursorOn) — hover 글로우 대신 선택 표시.
//   · 눌리는 버튼 — 떠오르지 않고 그림자가 사라지며 내려앉는다.
//   · 그리드 — 세로로 길게 늘어놓던 목록을 2열로 접어 가로 공간을 쓴다.
//
// 2026-12: 타워 디펜스만 남겼다(퀴즈 → Pokuiz 독립, 미니 포켓 삭제).
// 2026-12-05: 모드 칸은 「2+3」 — 위 줄 큰 버튼 둘(싱글 · TFT PvE), 아래 줄 작은 버튼 셋
// (TFT PvP · 스토리 · 꾸미기). 멀티의 두 갈래를 고르던 중간 화면(/multi)은 없앴다 —
// 메뉴에서 바로 AI 대전 준비(/multi/ai)나 유저 대전 로비(/lobby)로 간다.
// ─────────────────────────────────────────────────────────────────────────────
import { useEffect, useState } from 'react';
import styled, { css } from 'styled-components';
import { Coins, Sparkles, Settings as SettingsIcon } from 'lucide-react';
import { media, lMedia } from '../../utils/responsive.utils';
import { Screen, ScreenBody, ScreenTopBar } from '../shared/screen';
import { SpriteParade, SpritePortrait } from '../shared/scene';
import { Emoji } from '../shared/Emoji';
import { askConfirm } from '../shared/Confirm';
import { authService } from '../../services/AuthService';
import { multiplayerService } from '../../services/MultiplayerService';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from '../../i18n';
import { AchievementsPanel } from '../modals/Achievements';
import { HallOfFame } from '../modals/HallOfFame';
import { Rankings } from '../modals/Rankings';
import { TutorialModal, hasTowerTutorialSeen, hasMultiTutorialSeen, hasStoryTutorialSeen } from '../modals/TutorialModal';
import { PatchNotes, hasUnreadPatchNotes } from '../modals/PatchNotes';
import { GameDocs, DocsTab } from '../modals/GameDocs';
import { StyleShop } from '../modals/StyleShop';
import { Settings } from '../modals/Settings';
import { NamePlate } from '../shared/NamePlate';
import { useCosmetics } from '../../hooks/useCosmetics';
import { ResumeRun } from '../ui/ResumeRun';
import { useSavedRun } from '../../hooks/useSavedRun';
import type { SavedRun } from '../../services/RunSaveService';
import { showToast } from '../shared/Toast';
import { useWallet } from '../../hooks/useWallet';
import { C, FONT, SP, ICON } from '../../styles/tokens';
import { win, winThin, btn, btnThin, backdrop, LANDING_MAP, pixelBold, cursorMark, cursorOn, BtnColor, pixelText, shadowLg, focusRing } from '../../styles/pixel';

export const MainMenu: React.FC<{ onResume: (run: SavedRun) => void }> = ({ onResume }) => {
  const navigate = useNavigate();
  const user = authService.getCurrentUser();
  const isOffline = authService.isOfflineMode();
  const { t } = useTranslation();
  /** 코인·별조각 — 미니 포켓이 사라져도 재화는 남았다는 걸 여기서 보여 준다. */
  const wallet = useWallet();
  /** 끼운 칭호·테두리 — 상단 이름표에 바로 보인다. */
  const look = useCosmetics();
  const savedSingle = useSavedRun('single'), savedStory = useSavedRun('story');
  const hasRun = !!savedSingle || !!savedStory;
  const [showShop, setShowShop] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showAchievements, setShowAchievements] = useState(false);
  const [showHallOfFame, setShowHallOfFame] = useState(false);
  const [showRankings, setShowRankings] = useState(false);
  const [showPatchNotes, setShowPatchNotes] = useState(false);
  // 안 본 최신 패치가 있으면 버튼에 점 표시. 모달을 열면 읽음 처리되므로 여기서 내린다.
  const [patchUnread, setPatchUnread] = useState(hasUnreadPatchNotes);
  const [tutorial, setTutorial] = useState<'tower' | 'multi' | 'story' | null>(null);
  /** 자료실(수치 문서). 가이드에서 넘어오면 그 모드 탭으로 연다. */
  const [docsTab, setDocsTab] = useState<DocsTab | null>(null);
  const [pendingNav, setPendingNav] = useState<string | null>(null);

  const handleSignOut = async () => {
    if (await askConfirm(t('mainMenu.signOutConfirm'))) await authService.signOut();
  };

  const handleSinglePlay = () => {
    if (!hasTowerTutorialSeen()) { setPendingNav('/map-select'); setTutorial('tower'); }
    else navigate('/map-select');
  };

  const handleStoryPlay = () => {
    if (!hasStoryTutorialSeen()) { setPendingNav('/story'); setTutorial('story'); }
    else navigate('/story');
  };

  useFoldLingeringLocalMatch();

  /** 멀티 두 갈래의 공통 입구 — 처음이면 멀티 가이드를 먼저 보여 주고, 닫으면 고른 곳으로 간다. */
  const goMulti = (dest: '/multi/ai' | '/lobby') => {
    if (!hasMultiTutorialSeen()) { setPendingNav(dest); setTutorial('multi'); }
    else navigate(dest);
  };

  /** TFT PvE(AI 대전) — 이 기기 안에서만 돈다. 서버가 없어 오프라인에서도 된다. */
  const handlePvePlay = () => goMulti('/multi/ai');

  /** TFT PvP(유저 대전) — 서버가 있어야 한다. 버튼을 죽여 두지 않고, 눌렀을 때 이유를 말해 준다. */
  const handlePvpPlay = () => {
    if (isOffline) { showToast(t('multiMode.pvpOffline')); return; }
    goMulti('/lobby');
  };

  // [FREE-TIER] 오프라인 모드: 서버 의존 기능(랭킹/전당) 차단
  const handleRankings = () => {
    if (isOffline) { showToast(t('mainMenu.offlineRankingBlocked')); return; }
    setShowRankings(true);
  };
  const handleHallOfFame = () => {
    if (isOffline) { showToast(t('mainMenu.offlineRankingBlocked')); return; }
    setShowHallOfFame(true);
  };

  const handleProceed = () => {
    const dest = pendingNav; setTutorial(null); setPendingNav(null);
    if (dest) navigate(dest);
  };

  const handleClose = () => { setTutorial(null); setPendingNav(null); };

  const avatarInitial = (user?.displayName || '?').charAt(0).toUpperCase();
  const [avatarError, setAvatarError] = useState(false);

  return (
    <>
      <Root>
        {/* ── 상단 바 ── */}
        <TopBar>
          {/* 왼쪽은 플레이어 — 게임 HUD의 자리. 엠블럼은 아래 타이틀에 크게 있으므로
              타이틀이 숨는 폰 가로에서만 여기 작게 둔다. */}
          <TopBarLeft>
            <LogoImg src="/images/pokemon-aegis.webp" alt="" />
            <UserChip>
              {!avatarError && user?.photoURL ? (
                <Avatar
                  src={user.photoURL}
                  alt={user.displayName || ''}
                  onError={() => setAvatarError(true)}
                />
              ) : (
                <AvatarFallback>{avatarInitial}</AvatarFallback>
              )}
              <UserName><NamePlate name={user?.displayName ?? ''} title={look.title} frame={look.frame} /></UserName>
              <RatingChip>★{user?.rating ?? 0}</RatingChip>
              {/* 지갑 — 오프라인에서도 보인다(로컬 저장) */}
              <WalletChip $c={C.gold} title={t('mainMenu.walletCoins')}>
                <Coins size={ICON.sm} aria-hidden /> {wallet.coins.toLocaleString()}
              </WalletChip>
              <WalletChip $c={C.purple} title={t('mainMenu.walletShards')}>
                <Sparkles size={ICON.sm} aria-hidden /> {wallet.starShards.toLocaleString()}
              </WalletChip>
            </UserChip>
          </TopBarLeft>
          <TopBarRight>
            {/* 설정 — 화면 구석에 떠 있던 톱니를 상단 바로 옮겼다(떠 있으면 아래쪽 버튼을 가린다). */}
            <GearBtn onClick={() => setShowSettings(true)} title={t('settings.title')} aria-label={t('settings.title')}>
              <SettingsIcon size={ICON.md} aria-hidden />
            </GearBtn>
            <SignOutBtn onClick={handleSignOut}>{t('mainMenu.signOut')}</SignOutBtn>
          </TopBarRight>
        </TopBar>

        {/* ── 본문 ── */}
        <Main $tight={hasRun}>
          {/* [FREE-TIER] 오프라인 안내 — 상태 알림이지 화면의 주인공이 아니다. 얇은 띠 한 줄로 둔다. */}
          {isOffline && (
            <OfflineStrip>
              <OfflineBadge>{t('mainMenu.offlineBadge')}</OfflineBadge>
              <OfflineDesc>{t('mainMenu.offlineBannerDesc')}</OfflineDesc>
            </OfflineStrip>
          )}

          {/* 타이틀 — 엠블럼(그림 안에 게임 이름이 있다)과 한 줄 소개. 랜딩이 '게임의 첫 화면'으로
              읽히게 하는 자리다. 상단 바의 글자 로고는 뺐다 — 같은 이름이 두 번 나오면 둘 다 장식이 된다. */}
          <Hero data-hero>
            <HeroEmblem src="/images/pokemon-aegis.webp" alt="" />
            <HeroText>
              <HeroTagline>{t('login.brandTagline')}</HeroTagline>
              <HeroSub>{t('login.feat1')}</HeroSub>
            </HeroText>
          </Hero>

          {/* 위계는 두 단 — 위 줄(큰 버튼·금색 창틀)이 타워 디펜스의 두 주력 모드, 아래 줄(작은 버튼·파랑 창틀)이
              나머지 셋. 색은 '어느 단인가'만 말한다 — 같은 줄 안에서 색을 갈라 쓰면 다섯이 다섯 가지 무게로 읽힌다. */}
          <ResumeRow>
            <ResumeRun kind="single" onResume={onResume} />
            <ResumeRun kind="story" onResume={onResume} />
          </ResumeRow>
          <TopGrid>
            <PrimaryBtn $c="gold" onClick={handleSinglePlay}>
              <SpritePortrait id={FACE.single} size="lg" />
              <ModeText>
                <ModeName $big>{t('mainMenu.singlePlay')}</ModeName>
                <ModeDesc>{t('mainMenu.singlePlayDesc')}</ModeDesc>
              </ModeText>
            </PrimaryBtn>
            {/* AI 대전은 이 기기 안에서만 돈다 — 오프라인에서도 열린다 */}
            <PrimaryBtn $c="gold" onClick={handlePvePlay}>
              <SpritePortrait id={FACE.pve} size="lg" />
              <ModeText>
                <ModeName $big>{t('mainMenu.pvePlay')}</ModeName>
                <ModeDesc>{t('mainMenu.pvePlayDesc')}</ModeDesc>
              </ModeText>
            </PrimaryBtn>
          </TopGrid>

          <SecondaryGrid>
            {/* 유저 대전 — 오프라인에서는 흐리게. 누를 수는 있다(눌러야 이유가 토스트로 뜬다). */}
            <ModeBtn $c="blue" $dim={isOffline} aria-disabled={isOffline || undefined} onClick={handlePvpPlay}>
              <SpritePortrait id={FACE.pvp} size="md" />
              <ModeText>
                <ModeName>{t('mainMenu.pvpPlay')}</ModeName>
                {isOffline ? (
                  <ModeDesc data-note>
                    <Emoji glyph="⚠️" size={ICON.sm} color={C.orange} />
                    {t('mainMenu.pvpPlayDescOffline')}
                  </ModeDesc>
                ) : (
                  <ModeDesc>{t('mainMenu.pvpPlayDesc')}</ModeDesc>
                )}
              </ModeText>
            </ModeBtn>
            <ModeBtn $c="blue" onClick={handleStoryPlay}>
              <SpritePortrait id={FACE.story} size="md" />
              <ModeText>
                <ModeName>{t('mainMenu.storyPlay')}</ModeName>
                <ModeDesc>{t('mainMenu.storyPlayDesc')}</ModeDesc>
              </ModeText>
            </ModeBtn>
            {/* 꾸미기 상점 — 서버를 쓰지 않아 오프라인에서도 열린다 */}
            <ModeBtn $c="blue" onClick={() => setShowShop(true)}>
              <SpritePortrait id={FACE.shop} size="md" />
              <ModeText>
                <ModeName>{t('mainMenu.shop')}</ModeName>
                <ModeDesc>{t('mainMenu.shopDesc')}</ModeDesc>
              </ModeText>
            </ModeBtn>
          </SecondaryGrid>

          {/* 아래 두 줄은 '들여다보는 것'과 '배우는 것' — 전부 같은 얇은 창틀로 한 단 더 낮춘다.
              예전엔 파랑·회색·금색 창틀이 섞여 모드 버튼과 같은 무게로 보였다. */}
          <Shelf>
            <ShelfRow>
              <ShelfLabel>{t('mainMenu.myInfo')}</ShelfLabel>
              <ShelfBtns>
                <UtilBtn onClick={() => setShowAchievements(true)}>{t('mainMenu.achievements')}</UtilBtn>
                <UtilBtn onClick={handleHallOfFame} disabled={isOffline}>{t('mainMenu.hallOfFame')}</UtilBtn>
                <UtilBtn onClick={handleRankings} disabled={isOffline}>{t('mainMenu.rankings')}</UtilBtn>
                {/* 패치노트·자료실은 서버를 쓰지 않는다 → 오프라인에서도 열린다 */}
                <UtilBtn onClick={() => { setShowPatchNotes(true); setPatchUnread(false); }}>
                  {t('mainMenu.patchNotes')}
                  {patchUnread && <UnreadDot />}
                </UtilBtn>
                <UtilBtn onClick={() => setDocsTab('single')}>{t('mainMenu.helpDocs')}</UtilBtn>
              </ShelfBtns>
            </ShelfRow>
            <ShelfRow>
              <ShelfLabel>{t('mainMenu.help')}</ShelfLabel>
              <ShelfBtns>
                <UtilBtn onClick={() => { setPendingNav(null); setTutorial('tower'); }}>{t('mainMenu.helpSingle')}</UtilBtn>
                <UtilBtn onClick={() => { setPendingNav(null); setTutorial('story'); }}>{t('mainMenu.helpStory')}</UtilBtn>
                <UtilBtn onClick={() => { setPendingNav(null); setTutorial('multi'); }}>{t('mainMenu.helpMulti')}</UtilBtn>
                {/* 이것만 게임 밖으로 나가는 길이라 창틀 색을 달리한다 */}
                <OtherGamesBtn as="a" href={OTHER_GAMES_URL} target="_blank" rel="noopener noreferrer"
                  title={t('mainMenu.otherGamesSub')}>
                  {t('mainMenu.otherGames')}
                </OtherGamesBtn>
              </ShelfBtns>
            </ShelfRow>
          </Shelf>
        </Main>
        <SpriteParade />
      </Root>

      {showAchievements && <AchievementsPanel onClose={() => setShowAchievements(false)} />}
      {showHallOfFame   && <HallOfFame        onClose={() => setShowHallOfFame(false)} />}
      {showRankings     && <Rankings          onClose={() => setShowRankings(false)} />}
      {showPatchNotes   && <PatchNotes        onClose={() => setShowPatchNotes(false)} />}
      {tutorial && (
        <TutorialModal mode={tutorial} onClose={handleClose}
          onProceed={pendingNav ? handleProceed : undefined}
          onOpenDocs={tab => { setTutorial(null); setPendingNav(null); setDocsTab(tab); }} />
      )}
      {docsTab && <GameDocs initialTab={docsTab} onClose={() => setDocsTab(null)} />}
      {showShop && <StyleShop onClose={() => setShowShop(false)} />}
      {showSettings && <Settings onClose={() => setShowSettings(false)} />}
    </>
  );
};

// ═══════════════════════════════════════════════════════════════════════════════
// 뼈대
// ═══════════════════════════════════════════════════════════════════════════════

const Root = styled(Screen)`
  ${backdrop(LANDING_MAP, 'scene')}
  position: relative;
`;

// ── 상단 바 ───────────────────────────────────────────────────────────────────
// 반투명 유리 내비바(backdrop-filter)를 걷어내고, 창과 같은 면에 위아래만
// 액센트/외곽선으로 마감한 게임 HUD 바로 바꿨다.


/** 메뉴에는 제목이 없다 — 두 칸을 양 끝에 둔다. */
const TopBar = styled(ScreenTopBar)`display: flex; justify-content: space-between;`;
const TopBarLeft = styled.div`display: flex; align-items: center; gap: ${SP.sm}; min-width: 0;`;

const LogoImg = styled.img`
  display: none;
  height: 28px; object-fit: contain; flex-shrink: 0;
  ${lMedia.phoneSm} { display: block; }
`;

const TopBarRight = styled.div`display: flex; align-items: center; gap: ${SP.xs}; flex-shrink: 0;`;

/** 설정 — 얇은 창틀의 정사각 버튼. 로그아웃(글자만)보다는 한 단 위, 모드 버튼보다는 한참 아래. */
const GearBtn = styled.button`
  ${btnThin('plain')}
  width: 32px; height: 32px; padding: 0;
  display: flex; align-items: center; justify-content: center;
  color: ${C.text};
  ${focusRing}
`;

// 플레이어 정보 — 테두리 없이 그냥 얹는다.
// 누를 수도 없고 열 수도 없는 표시용이라 칸을 두를 이유가 없다. 창틀을 두르면
// 옆의 로그아웃 버튼과 같은 무게로 보여 눌러야 할 것처럼 읽힌다.
const UserChip = styled.div`
  display: flex; align-items: center; gap: ${SP.sm};
  min-width: 0;
`;

const Avatar = styled.img`
  width: 30px; height: 30px; flex-shrink: 0;
  object-fit: cover;
  border: 3px solid ${C.ink};
`;

const AvatarFallback = styled.div`
  ${pixelBold}
  width: 30px; height: 30px; flex-shrink: 0;
  background: ${C.panelBtn}; color: ${C.text};
  display: flex; align-items: center; justify-content: center;
  font-size: ${FONT.sm};
  border: 3px solid ${C.ink};
  pointer-events: none;
`;

/* 이름표(NamePlate)가 칭호·테두리까지 그린다. 여기서는 자리만 잡는다. */
const UserName = styled.span`
  display: inline-flex; align-items: center; min-width: 0;
  ${lMedia.phoneSm} { display: none; }
`;

const RatingChip = styled.span`
  ${pixelText}
  font-weight: 700;
  font-size: ${FONT.sm}; color: ${C.gold};
  flex-shrink: 0; white-space: nowrap;
`;

/** 코인·별조각 — 레이팅과 같은 무게의 표시용 글자(누를 수 없으니 창틀 없이). */
const WalletChip = styled.span<{ $c: string }>`
  ${pixelText}
  font-weight: 700;
  font-size: ${FONT.sm}; color: ${p => p.$c};
  display: inline-flex; align-items: center; gap: ${SP.xs};
  flex-shrink: 0; white-space: nowrap;
  font-variant-numeric: tabular-nums;
`;

/** 로그아웃 — 창틀 없이 글자만. 헤더의 보조 동작이라 테두리를 두르면
    플레이어 이름보다 먼저 눈에 들어온다. */
const SignOutBtn = styled.button`
  ${pixelText}
  background: none; border: none; cursor: pointer;
  min-height: 32px; padding: ${SP.xs} ${SP.sm};
  font-size: ${FONT.sm}; color: ${C.textDim};
  white-space: nowrap; flex-shrink: 0;
  transition: none;
  @media (hover: hover) { &:hover { color: ${C.text}; } }
  ${focusRing}
  ${lMedia.phoneSm} { display: none; }
`;

// ── 본문 ─────────────────────────────────────────────────────────────────────

/**
 * 메뉴는 내용이 짧아 세로 가운데에 놓는다 — 여백 자체는 공용 껍데기 그대로.
 * 좁은 화면에서는 내용이 화면보다 길어질 수 있다. 그때 가운데 정렬을 유지하면
 * 넘친 부분이 위아래로 잘리고 스크롤로도 닿지 못하므로 위 정렬로 되돌린다.
 */
const Main = styled(ScreenBody)<{ $tight: boolean }>`
  justify-content: center;
  ${media.mobile}   { justify-content: flex-start; }
  ${lMedia.phoneSm} { justify-content: flex-start; }
  /* 낮은 데스크톱 창(1280×720) — 위아래 여백을 줄여 책장 맨 아랫줄까지 한 화면에 든다. */
  @media (min-width: 769px) and (max-height: 780px) { padding-top: ${SP.md}; padding-bottom: ${SP.md}; }
  @media (min-width: 1600px) and (min-height: 880px) and (max-height: 1100px) { padding-top: ${SP.sm}; padding-bottom: ${SP.sm}; }
  @media (min-width: 1600px) and (min-height: 880px) and (max-height: 1000px) { gap: ${SP.md}; }
  /* 「이어하기」 줄이 붙은 때 — 글자는 그대로 두고 간격과 엠블럼을 줄여 한 화면에 든다. */
  ${p => p.$tight && css`
    @media (min-width: 769px) and (min-height: 521px) and (max-height: 860px),
           (min-width: 1600px) and (min-height: 880px) and (max-height: 1100px) {
      gap: ${SP.sm}; padding-top: ${SP.xs}; padding-bottom: ${SP.xs};
      > [data-hero] { margin: 0; }
    }
    @media (min-width: 769px) and (min-height: 521px) and (max-height: 860px) { > [data-hero] img { width: 112px; height: 112px; } }
    @media (min-width: 1600px) and (min-height: 880px) and (max-height: 1000px) { > [data-hero] img { width: 88px; height: 88px; } }
  `}
`;

/** 「이어하기」 — 싱글과 스토리가 다 있으면 나란히 놓는다. 좁은 세로 화면에서만 쌓는다. */
const ResumeRow = styled.div`
  display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: ${SP.sm};
  &:empty { display: none; }
  ${media.tablet}   { grid-auto-flow: row; }
  ${lMedia.phoneSm} { grid-auto-flow: column; }
`;

// [FREE-TIER] 오프라인 안내 — 얇은 띠. 두꺼운 빨간 창이던 시절엔 화면에서 가장 먼저 읽혔다.
const OfflineStrip = styled.div`
  ${winThin('red')}
  padding: ${SP.xs} ${SP.md};
  display: flex; align-items: baseline; gap: ${SP.md};
  ${media.tablet} { flex-direction: column; gap: 2px; }
`;

const OfflineBadge = styled.div`
  ${pixelText}
  font-weight: 700; flex-shrink: 0;
  font-size: ${FONT.sm}; color: ${C.text};
`;

const OfflineDesc = styled.div`
  ${pixelText}
  font-size: ${FONT.sm}; color: ${C.textSub}; word-break: var(--word-break); text-wrap: pretty;
`;

// ── 타이틀 ───────────────────────────────────────────────────────────────────

const Hero = styled.div`
  display: flex; align-items: center; gap: ${SP.lg};
  margin: ${SP.sm} 0 ${SP.xs};
  /* 폰 세로: 옆으로 세우면 엠블럼이 88px까지 줄어 글자가 뭉개진다 — 위아래로 쌓아 크게 둔다. */
  ${media.mobile}   { flex-direction: column; gap: ${SP.xs}; margin: 0; text-align: center; }
  /* 폰 가로는 세로가 390px 남짓이다 — 타이틀까지 세우면 버튼이 화면 밖으로 밀린다. */
  ${lMedia.phoneSm} { display: none; }
`;

const HeroEmblem = styled.img`
  width: 168px; height: 168px; object-fit: contain; flex-shrink: 0;
  ${media.tablet} { width: 120px; height: 120px; }
  ${media.mobile} { width: 152px; height: 152px; }
  @media (min-width: 769px) and (max-height: 780px) { width: 136px; height: 136px; }
  @media (min-width: 1600px) and (min-height: 880px) and (max-height: 1000px) { width: 112px; height: 112px; }
`;

const HeroText = styled.div`
  display: flex; flex-direction: column; min-width: 0;
  ${media.mobile} { align-items: center; }
`;

/** 맨바닥(맵) 위에 놓이는 글자라 굵은 글자 + 그림자로 받친다. */
const HeroTagline = styled.div`
  ${pixelBold}
  ${shadowLg}
  font-size: ${FONT.xxl}; color: ${C.gold}; line-height: 1.2;
  word-break: var(--word-break);
  ${media.tablet} { font-size: ${FONT.xl}; }
  ${media.mobile} { font-size: ${FONT.lg}; }
  ${lMedia.bigMenu} { font-size: ${FONT.display}; }
`;

const HeroSub = styled.div`
  ${pixelBold}
  font-size: ${FONT.md}; color: ${C.text};
  margin-top: ${SP.xs};
  word-break: var(--word-break);
  ${media.mobile} { font-size: ${FONT.sm}; }
`;

// ── 모드 선택 ────────────────────────────────────────────────────────────────
// 「2+3」 — 큰 버튼 둘(싱글·TFT PvE) + 한 단 낮은 셋(TFT PvP·스토리·꾸미기). 버튼마다 초상 칸에
// 실제 스프라이트를 세운다 — 글자만 든 상자들은 어느 게임의 메뉴인지 말해 주지 않는다.
//
// 싱글 버튼 오른쪽에 있던 맵 그림 석 장은 뺐다. 본문 최대 폭(928px)에서 큰 버튼이 둘로 나뉘면 한 칸이
// 460px 남짓이라, 초상(96) + 이름(24px 한 줄 약 260px) + 맵(120×3)을 다 담을 수 없다. 싱글에만 두면
// 같은 줄 두 버튼의 생김새가 갈린다.

/**
 * 메인 메뉴에 왔다 = 게임 중이 아니다. AI 대전을 하다 브라우저 '뒤로'로 빠져나오면 게임 화면만
 * 내려가고 판(이 기기 안의 저장소)은 켜진 채 남는다 — 여기서 접는다(AI 정지 · 예약 쓰기 폐기 ·
 * 저장소 복귀). 멱등이라 개발 모드의 이중 마운트에도 안전하다. 예전엔 멀티 두 갈래를 고르는 화면(/multi)이
 * 이 일을 했다 — 그 화면이 없어져 메뉴로 옮겼다. 유저 대전 로비는 들어올 때 스스로 접는다(MultiplayerLobby).
 *
 * ⚠ AI 대전 준비 화면(PveSetup, /multi/ai)에는 달지 않는다. 그 화면이 판을 **시작하는** 곳이라서다:
 *   시작 → 로딩 오버레이 → 게임 화면으로 넘어가는 사이, 라우터의 위치 갱신이 한 박자 늦어 준비 화면이
 *   잠깐 다시 마운트된다. 거기서 접으면 방금 시작한 판이 사라져 게임이 싱글로 떴다(브라우저 구동에서 실제로
 *   났다 — scripts/pveSmoke.mjs). 준비 화면 쪽은 startLocalMatch 가 시작하면서 앞 판을 접는다.
 *
 * 게임에서 '메인 메뉴로' 나와 여기 올 때는 leaveRoom 이 이미 판을 접고 저장소를 진짜로 돌려놓았다 —
 * isLocalMatch() 가 거짓이라 아무것도 하지 않는다(유저 대전의 재접속 기록을 지우지 않는다).
 */
function useFoldLingeringLocalMatch(): void {
  useEffect(() => {
    if (multiplayerService.isLocalMatch()) multiplayerService.clearCurrentRoom();
  }, []);
}

/** 모드의 얼굴. 스프라이트는 게임 안에서 쓰는 것과 같은 그림이다. */
const FACE = {
  single: 6,    // 리자몽 — 타워 디펜스의 '타워'
  pve: 137,     // 폴리곤 — 사람이 만든 인공 포켓몬(AI 대전)
  pvp: 68,      // 괴력몬 — 사람끼리 맞대결(유저 대전)
  story: 249,   // 루기아 — 성도지방의 전설(엠블럼의 주인공)
  shop: 352,    // 켈리몬 — 가게 주인
} as const;

const modeBase = css`
  ${cursorMark}
  text-align: left;
  display: flex; align-items: center; gap: ${SP.md};
  /* hover에서 떠오르지 않는다. 금색 한 겹(cursorOn)으로만 알린다. */
  &:hover:not(:disabled)  { ${cursorOn} }
  &:focus-visible         { outline: none; ${cursorOn} }
`;

/**
 * 위 줄 — 큰 버튼 둘을 반씩. 두 줄(위 2칸 · 아래 3칸)은 같은 폭의 같은 간격 격자라 좌우 끝선이 맞는다.
 * 좁은 세로 화면에서는 한 줄에 하나씩 쌓고, 폰 가로는 높이가 없어 둘을 나란히 둔다.
 */
const TopGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: ${SP.sm};
  ${media.tablet}   { grid-template-columns: minmax(0, 1fr); }
  ${lMedia.phoneSm} { grid-template-columns: repeat(2, minmax(0, 1fr)); }
`;

const PrimaryBtn = styled.button<{ $c: BtnColor }>`
  ${p => btn(p.$c)}
  ${modeBase}
  padding: ${SP.md} ${SP.lg};
  ${media.mobile}   { padding: ${SP.sm} ${SP.md}; }
  ${lMedia.phoneSm} {
    padding: ${SP.xs} ${SP.sm};
    > span:first-child { display: none; }
  }
`;

/** 아래 줄 — 셋을 균등 분할한다. 좁아지면 한 줄에 하나씩 쌓는다. */
const SecondaryGrid = styled.div`
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: ${SP.sm};
  ${media.tablet}   { grid-template-columns: minmax(0, 1fr); }
  ${lMedia.phoneSm} { grid-template-columns: repeat(3, minmax(0, 1fr)); }
`;

/**
 * 못 쓰는 갈래($dim — 오프라인의 유저 대전)는 창틀도 무채색이고 초상·이름만 흐리다.
 * 이유를 적은 설명 줄(data-note)은 흐리지 않는다 — 카드째 흐리면 '왜 안 되는지'까지 같이 죽는다.
 */
const ModeBtn = styled.button<{ $c: BtnColor; $dim?: boolean }>`
  ${p => btn(p.$dim ? 'plain' : p.$c)}
  ${modeBase}
  gap: ${SP.sm};
  padding: ${SP.sm};
  ${p => p.$dim && css`
    & > span:first-child, & > span:last-child > :not([data-note]) { opacity: 0.55; }
  `}
  ${lMedia.phoneSm} {
    padding: ${SP.xs} ${SP.sm};
    > span:first-child { display: none; }
  }
`;

const ModeText = styled.span`display: flex; flex-direction: column; gap: 2px; min-width: 0;`;

/**
 * 모드 이름. 위 줄은 24px(+굵은 그림자), 아래 줄은 16px — 크기 차이가 곧 위계다.
 * 본문 최대 폭에서는 둘 다 한 줄에 든다(「타워디펜스 X TFT PvP」 16px ≈ 176px, 칸 안 글자 자리 184px).
 * 칸이 좁아지면 줄이 바뀌는데, 번역문이 띄어쓰기 대신 줄바꿈 없는 공백(U+00A0)을 넣어
 * 「타워디펜스 / X TFT PvE」처럼 정해 둔 자리에서만 꺾인다. keep-all 은 낱말 중간에서 끊지 않게 한다.
 */
const ModeName = styled.span<{ $big?: boolean }>`
  ${pixelBold}
  ${p => p.$big && shadowLg}
  font-size: ${p => (p.$big ? FONT.xl : FONT.md)}; color: ${C.text}; line-height: 1.2;
  word-break: var(--word-break);
  ${lMedia.phoneSm} { font-size: ${p => (p.$big ? FONT.md : FONT.sm)}; text-shadow: 1px 1px 0 ${C.ink}; }
`;

/** 설명 한 줄. 못 쓰는 이유(data-note)는 경고 아이콘을 앞에 단다 — 글자는 흰색 계열, 경고색은 아이콘이 맡는다. */
const ModeDesc = styled.span`
  ${pixelText}
  font-size: ${FONT.sm}; color: ${C.textSub}; line-height: 1.5;
  word-break: var(--word-break);
  &[data-note] { display: flex; align-items: center; gap: ${SP.xs}; color: ${C.text}; }
  &[data-note] svg { flex-shrink: 0; }
  /* 폰 가로는 설명 줄을 모두 뺀다 — 이유 줄도(data-note 의 display 가 더 구체적이라 같이 적는다).
     흐린 창틀과 누르면 뜨는 토스트가 이유를 대신 말한다. */
  ${lMedia.phoneSm} { &, &[data-note] { display: none; } }
`;

// ── 선반 — 내 정보 · 도움말 ──────────────────────────────────────────────────
// 한 창 안에 두 줄. 줄마다 왼쪽에 머리글, 오른쪽에 얇은 버튼들.

const Shelf = styled.div`
  ${win('plain')}
  display: flex; flex-direction: column; gap: ${SP.sm};
  padding: ${SP.sm} ${SP.md};
  ${lMedia.phoneSm} { padding: ${SP.xs} ${SP.sm}; gap: ${SP.xs}; }
`;

const ShelfRow = styled.div`
  display: flex; align-items: center; gap: ${SP.md};
  ${media.tablet} { flex-direction: column; align-items: stretch; gap: ${SP.xs}; }
`;

const ShelfLabel = styled.div`
  ${pixelBold}
  flex: 0 0 64px;
  font-size: ${FONT.sm}; color: ${C.gold};
  white-space: nowrap;
  ${media.tablet} { flex: none; }
`;

/**
 * 두 줄(내 정보 5칸 · 도움말 4칸)이 **같은 세로선**에 서도록 열을 5칸으로 고정한다.
 * 예전엔 줄마다 칸 수로 나눠(grid-auto-columns: 1fr) 두 줄의 버튼 폭이 달랐다 — 위아래
 * 경계가 어긋나 선반이 비뚤어 보였다. 4칸 줄은 마지막 칸(다른 게임)이 두 칸을 차지한다.
 * 좁은 화면은 2열 — 홀수 줄의 마지막 칸이 한 줄을 다 쓴다.
 */
const ShelfBtns = styled.div`
  flex: 1; min-width: 0;
  display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: ${SP.xs};
  & > :nth-child(4):last-child { grid-column: span 2; }
  ${media.tablet} {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    & > :nth-child(4):last-child { grid-column: auto; }
    & > :nth-child(odd):last-child { grid-column: 1 / -1; }
  }
  /* 폰 가로는 폭이 남고 키가 모자란다. 컴퓨터처럼 한 줄에 다섯을 세운다 */
  ${lMedia.phoneSm} {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    & > :nth-child(4):last-child { grid-column: span 2; }
    & > :nth-child(5):last-child { grid-column: auto; }
  }
`;

const UtilBtn = styled.button`
  ${btnThin('plain')}
  ${pixelText}
  position: relative;
  /* 얇은 창틀은 테두리가 6px뿐이라 세로 여백을 직접 줘야 한다. */
  padding: ${SP.xs} ${SP.xs};
  font-size: ${FONT.sm}; color: ${C.text};
  display: flex; align-items: center; justify-content: center; text-align: center; word-break: var(--word-break);
`;

// 패치노트 미확인 표시 — 텍스트 배치를 건드리지 않도록 절대 위치로 띄운다.
// 글로우 없이 각진 점 + 깜빡임으로.
const UnreadDot = styled.span`
  position: absolute; top: -3px; right: -3px;
  width: 8px; height: 8px;
  background: ${C.red};
  border: 3px solid ${C.ink};
  animation: blink 1s steps(1, end) infinite;
`;

/**
 * 교차 홍보 — 만든 사람의 게임 모음. 예전엔 게임 몇 개를 띄우는 창이었는데,
 * 게임이 늘 때마다 저장소마다 목록을 고쳐야 해서 모음 페이지 하나로 보낸다(새 탭).
 * 이것만 게임 밖으로 나가는 길이라, 같은 회색으로 두면 잘못 누른다.
 */
const OTHER_GAMES_URL = 'https://siwon.it.kr/games';

const OtherGamesBtn = styled(UtilBtn)`
  ${btnThin('gold')}
  padding: ${SP.xs} ${SP.xs};
  /* 게임 밖으로 나가는 길이라는 표시는 금색 창틀이 진다. 버튼 면 위 금색 글자는 4.46:1. */
  color: ${C.text};
  /* <a>로 그려지므로 밑줄을 걷고, 버튼과 같은 자리에 같은 모양으로 선다 */
  text-decoration: none;
`;
