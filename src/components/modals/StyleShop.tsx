// src/components/modals/StyleShop.tsx
//
// 꾸미기 상점 — 코인으로 칭호, 별조각으로 이름표 테두리를 산다.
// (게임 안에서 포켓몬·도구를 사는 상점은 components/ui 의 Shop 이다 — 이름이 겹치지 않게 StyleShop.)
// 미니 포켓을 지우면서 남긴 두 재화의 쓰임새다. **전투력에 영향을 주는 것은 팔지 않는다.**
//
// 화면 구성: 맨 위에 잔액과 '지금 내 이름표' 미리보기 → 탭(칭호 / 테두리) → 품목 줄.
// 품목 줄의 버튼은 상태에 따라 하나만 보인다: 사기 / 끼우기 / 끼움.
// 사면 바로 끼워진다 — 사 놓고 어디서 끼우는지 찾게 만들지 않는다(CosmeticsService).
//
// 오프라인에서도 열린다. 구매는 기기 안에서 끝나고(지갑·꾸미기 모두 localStorage),
// 아래쪽 백업 줄만 로그인이 필요하다.

import React, { useState } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import styled from 'styled-components';
import { Coins, Sparkles, Check, Lock } from 'lucide-react';
import {
  ModalOverlay, ModalBox, ModalHeader, ModalTitle, ModalCloseBtn, ModalScrollBody, ModalTabBtn, MODAL_ACCENT,
} from '../shared/modal.styles';
import { Emoji } from '../shared/Emoji';
import { NamePlate } from '../shared/NamePlate';
import { showToast } from '../shared/Toast';
import { useTranslation } from '../../i18n';
import { useWallet } from '../../hooks/useWallet';
import { useCosmetics } from '../../hooks/useCosmetics';
import { cosmeticsService, BuyResult } from '../../services/CosmeticsService';
import { databaseService } from '../../services/DatabaseService';
import { authService } from '../../services/AuthService';
import { TITLES, WAVE_TITLES, FRAMES } from '../../data/cosmetics';
import { C, FONT, SP, ICON } from '../../styles/tokens';
import { btnThin, sunken, pixelText, pixelBold, focusRing } from '../../styles/pixel';
import { media } from '../../utils/responsive.utils';

type Tab = 'titles' | 'frames';

interface StyleShopProps { onClose: () => void; }

export const StyleShop: React.FC<StyleShopProps> = ({ onClose }) => {
  useModalEscape(onClose); // ESC 로 닫기(맨 위 모달만)
  const { t } = useTranslation();
  const wallet = useWallet();
  const mine = useCosmetics();
  const [tab, setTab] = useState<Tab>('titles');
  /** 복원은 지금 기기의 값을 덮어쓴다 — 누르자마자 하지 않고 한 번 더 묻는다. */
  const [restore, setRestore] = useState<null | { coins: number; starShards: number; cosmetics: unknown }>(null);
  const [busy, setBusy] = useState(false);

  const user = authService.getCurrentUser();
  const name = user?.displayName || t('cosmetics.previewName');
  const canBackup = !authService.isOfflineMode() && !!user;

  const report = (result: BuyResult) => {
    if (result === 'ok') {
      showToast(t('cosmetics.bought'), 'success');
      // 산 직후가 백업하기 가장 좋은 때다(30분에 한 번만 실제로 쓴다).
      databaseService.autoBackupWallet();
    } else if (result === 'poor') {
      showToast(t(tab === 'titles' ? 'cosmetics.poorCoins' : 'cosmetics.poorShards'));
    }
  };

  const backupNow = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await databaseService.backupWallet();
    setBusy(false);
    showToast(t(ok ? 'cosmetics.backupDone' : 'cosmetics.backupFailed'), ok ? 'success' : 'error');
  };

  const askRestore = async () => {
    if (busy) return;
    setBusy(true);
    const found = await databaseService.fetchWalletBackup();
    setBusy(false);
    if (!found) { showToast(t('cosmetics.restoreNone')); return; }
    setRestore({ ...found.wallet, cosmetics: found.cosmetics });
  };

  const doRestore = () => {
    if (!restore) return;
    databaseService.applyWalletBackup({ coins: restore.coins, starShards: restore.starShards }, restore.cosmetics);
    setRestore(null);
    showToast(t('cosmetics.restoreDone'), 'success');
  };

  return (
    <ModalOverlay onClick={onClose}>
      <ModalBox $menu $size="md" $accent={MODAL_ACCENT.gold} $animate="slideUp" onClick={e => e.stopPropagation()}>
        <ModalHeader>
          <ModalTitle><Emoji glyph="🛍️" size={ICON.lg} /> {t('cosmetics.title')}</ModalTitle>
          <ModalCloseBtn onClick={onClose}>✕</ModalCloseBtn>
        </ModalHeader>

        <ModalScrollBody>
          {/* 잔액 + 지금 내 이름표 */}
          <Summary>
            <Preview>
              <PreviewLabel>{t('cosmetics.preview')}</PreviewLabel>
              <NamePlate name={name} title={mine.title} frame={mine.frame} maxNameWidth={180} />
            </Preview>
            <Balances>
              <Balance $c={C.gold} title={t('mainMenu.walletCoins')}>
                <Coins size={ICON.md} aria-hidden /> {wallet.coins.toLocaleString()}
              </Balance>
              <Balance $c={C.purple} title={t('mainMenu.walletShards')}>
                <Sparkles size={ICON.md} aria-hidden /> {wallet.starShards.toLocaleString()}
              </Balance>
            </Balances>
          </Summary>

          <Tabs>
            <ModalTabBtn $on={tab === 'titles'} $grow onClick={() => setTab('titles')}>
              <Coins size={ICON.md} aria-hidden /> {t('cosmetics.tabTitles')}
            </ModalTabBtn>
            <ModalTabBtn $on={tab === 'frames'} $grow onClick={() => setTab('frames')}>
              <Sparkles size={ICON.md} aria-hidden /> {t('cosmetics.tabFrames')}
            </ModalTabBtn>
          </Tabs>

          {tab === 'titles' ? (
            <List>
              {/* 칭호 떼기 — 끼운 칭호가 있을 때만 의미가 있다 */}
              <Row>
                <ItemName $dim>{t('cosmetics.noTitle')}</ItemName>
                {mine.title === null
                  ? <Using><Check size={ICON.sm} aria-hidden /> {t('cosmetics.using')}</Using>
                  : <ActBtn onClick={() => cosmeticsService.equipTitle(null)}>{t('cosmetics.unequip')}</ActBtn>}
              </Row>
              {TITLES.map(item => {
                const owned = mine.titles.includes(item.id);
                const on = mine.title === item.id;
                return (
                  <Row key={item.id} $on={on}>
                    <ItemName>{t(`cosmetics.titles.${item.id}`)}</ItemName>
                    {!owned && (
                      <Price $c={C.gold} $short={wallet.coins < item.price}>
                        {wallet.coins < item.price ? <Lock size={ICON.sm} aria-hidden /> : <Coins size={ICON.sm} aria-hidden />} {item.price.toLocaleString()}
                      </Price>
                    )}
                    {on ? <Using><Check size={ICON.sm} aria-hidden /> {t('cosmetics.using')}</Using>
                      : owned ? <ActBtn onClick={() => cosmeticsService.equipTitle(item.id)}>{t('cosmetics.equip')}</ActBtn>
                      : <ActBtn $buy disabled={wallet.coins < item.price} onClick={() => report(cosmeticsService.buyTitle(item.id))}>{t('cosmetics.buy')}</ActBtn>}
                  </Row>
                );
              })}
              {WAVE_TITLES.map(item => {
                const on = mine.title === item.id;
                return (
                  <Row key={item.id} $on={on}>
                    <ItemName>{t(`cosmetics.titles.${item.id}`)}</ItemName>
                    {on ? <Using><Check size={ICON.sm} aria-hidden /> {t('cosmetics.using')}</Using>
                      : mine.titles.includes(item.id) ? <ActBtn onClick={() => cosmeticsService.equipTitle(item.id)}>{t('cosmetics.equip')}</ActBtn>
                      : <Price $c={C.textSub} $short><Lock size={ICON.sm} aria-hidden /> {t('cosmetics.waveTitle', { wave: item.wave })}</Price>}
                  </Row>
                );
              })}
            </List>
          ) : (
            <List>
              {FRAMES.map(item => {
                const owned = mine.frames.includes(item.id);
                const on = mine.frame === item.id;
                return (
                  <Row key={item.id} $on={on}>
                    {/* 테두리는 이름으로 설명하기보다 그 테두리를 두른 이름표를 그대로 보여 준다 */}
                    <FrameSample>
                      <NamePlate name={name} title={mine.title ?? 'rookie'} frame={item.id} maxNameWidth={120} />
                    </FrameSample>
                    {!owned && (
                      <Price $c={C.purple} $short={wallet.starShards < item.price}>
                        {wallet.starShards < item.price ? <Lock size={ICON.sm} aria-hidden /> : <Sparkles size={ICON.sm} aria-hidden />} {item.price.toLocaleString()}
                      </Price>
                    )}
                    {on ? <Using><Check size={ICON.sm} aria-hidden /> {t('cosmetics.using')}</Using>
                      : owned ? <ActBtn onClick={() => cosmeticsService.equipFrame(item.id)}>{t('cosmetics.equip')}</ActBtn>
                      : <ActBtn $buy disabled={wallet.starShards < item.price} onClick={() => report(cosmeticsService.buyFrame(item.id))}>{t('cosmetics.buy')}</ActBtn>}
                  </Row>
                );
              })}
            </List>
          )}

          <Footnote>{t('cosmetics.earnHint')}</Footnote>
          <Footnote>{t('cosmetics.cosmeticOnly')}</Footnote>

          {/* 백업 — 기기를 바꿔도 재화와 산 것이 따라오게. 로그인했을 때만 보인다. */}
          {canBackup && (
            restore ? (
              <BackupRow>
                <BackupText>
                  {t('cosmetics.restoreConfirm', {
                    coins: restore.coins.toLocaleString(), shards: restore.starShards.toLocaleString(),
                  })}
                </BackupText>
                <ActBtn $buy onClick={doRestore}>{t('cosmetics.restoreYes')}</ActBtn>
                <ActBtn onClick={() => setRestore(null)}>{t('cosmetics.restoreNo')}</ActBtn>
              </BackupRow>
            ) : (
              <BackupRow>
                <BackupText>{t('cosmetics.backupHint')}</BackupText>
                <ActBtn disabled={busy} onClick={backupNow}>{t('cosmetics.backup')}</ActBtn>
                <ActBtn disabled={busy} onClick={askRestore}>{t('cosmetics.restore')}</ActBtn>
              </BackupRow>
            )
          )}
        </ModalScrollBody>
      </ModalBox>
    </ModalOverlay>
  );
};

// ─── Styled Components ───────────────────────────────────────────────────────

const Summary = styled.div`
  ${sunken()}
  display: flex; align-items: center; justify-content: space-between; gap: ${SP.md};
  padding: ${SP.sm} ${SP.md};
  margin-bottom: ${SP.md};
  ${media.mobile} { flex-direction: column; align-items: stretch; gap: ${SP.sm}; }
`;

const Preview = styled.div`
  display: flex; flex-direction: column; gap: ${SP.xs};
  min-width: 0;
`;

const PreviewLabel = styled.span`
  ${pixelText}
  font-size: ${FONT.sm}; color: ${C.textDim};
`;

const Balances = styled.div`
  display: flex; gap: ${SP.md}; flex-shrink: 0;
`;

const Balance = styled.span<{ $c: string }>`
  ${pixelBold}
  display: inline-flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.md}; color: ${p => p.$c};
  font-variant-numeric: tabular-nums; white-space: nowrap;
`;

const Tabs = styled.div`
  display: flex; gap: ${SP.sm};
  margin-bottom: ${SP.md};
`;

const List = styled.div`
  display: flex; flex-direction: column; gap: ${SP.xs};
`;

/** 품목 한 줄 — 파인 면. 끼운 줄은 금색 안쪽 선으로 알린다(떠오르거나 빛나지 않는다). */
const Row = styled.div<{ $on?: boolean }>`
  ${sunken()}
  display: flex; align-items: center; gap: ${SP.sm};
  /* 줄 높이는 버튼이 있든 없든 같게(「칭호 없음」 줄 기준 44px) — 버튼(ActBtn)을 그 안에 들어가게 낮췄다 */
  box-sizing: border-box;
  padding: 0 ${SP.md};
  min-height: 44px;
  ${p => (p.$on ? `box-shadow: inset 0 0 0 3px ${C.gold};` : '')}
`;

const ItemName = styled.span<{ $dim?: boolean }>`
  ${pixelBold}
  flex: 1; min-width: 0;
  font-size: ${FONT.md}; color: ${p => (p.$dim ? C.textSub : C.gold)};
  word-break: var(--word-break);
  ${media.mobile} { font-size: ${FONT.sm}; }
`;

const FrameSample = styled.div`
  flex: 1; min-width: 0;
  display: flex; align-items: center;
`;

/** 가격 — 모자라면 자물쇠 + 흐린 글자. 살 수 없다는 걸 버튼을 누르기 전에 알 수 있어야 한다.
    예전엔 빨간 글자였는데 파인 면 위 3.30:1 로 본문 기준을 못 넘었다(DESIGN.md '대비'). */
const Price = styled.span<{ $c: string; $short: boolean }>`
  ${pixelBold}
  flex: 0 0 auto;
  display: inline-flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm}; color: ${p => (p.$short ? C.textDim : p.$c)};
  font-variant-numeric: tabular-nums; white-space: nowrap;
`;

const ActBtn = styled.button<{ $buy?: boolean }>`
  ${p => btnThin(p.$buy ? 'gold' : 'plain')}
  ${pixelBold}
  flex: 0 0 auto; min-width: 64px;
  box-sizing: border-box; height: 30px;
  padding: 0 ${SP.sm};
  font-size: ${FONT.sm}; color: ${C.text};
  white-space: nowrap;
  ${focusRing}
`;

const Using = styled.span`
  ${pixelBold}
  flex: 0 0 auto; min-width: 64px;
  display: inline-flex; align-items: center; justify-content: center; gap: ${SP.xs};
  font-size: ${FONT.sm}; color: ${C.green};
  white-space: nowrap;
`;

const Footnote = styled.p`
  ${pixelText}
  margin: ${SP.md} 0 0;
  font-size: ${FONT.sm}; color: ${C.textDim}; line-height: 1.7;
  word-break: var(--word-break);
  & + & { margin-top: ${SP.xs}; }
`;

const BackupRow = styled.div`
  display: flex; align-items: center; gap: ${SP.sm}; flex-wrap: wrap;
  margin-top: ${SP.md}; padding-top: ${SP.md};
  border-top: 3px solid ${C.divider};
`;

const BackupText = styled.span`
  ${pixelText}
  flex: 1 1 200px; min-width: 0;
  font-size: ${FONT.sm}; color: ${C.textSub}; line-height: 1.6;
  word-break: var(--word-break);
`;
