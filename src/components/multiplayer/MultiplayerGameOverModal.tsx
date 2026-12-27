// src/components/multiplayer/MultiplayerGameOverModal.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import styled, { css } from 'styled-components';
import { Coins, Sparkles } from 'lucide-react';
import { Emoji } from '../shared/Emoji';
import { lMedia} from '../../utils/responsive.utils';
import { PlayerGameState } from '../../types/multiplayer';
import { useTranslation } from '../../i18n';
import { C, FONT, SP, SCALE, ICON } from '../../styles/tokens';
import { winThin, btn, sunken, pixelBold, shadowLg, focusRing } from '../../styles/pixel';
import { ModalOverlay, MODAL_ACCENT, ModalBody, ModalPlainBox, ModalPlainHeader } from '../shared/modal.styles';
import { walletService } from '../../services/WalletService';
import { achievementService } from '../../services/AchievementService';
import { authService } from '../../services/AuthService';
import { multiplayerService } from '../../services/MultiplayerService';
import { matchEndReward, PVE_REWARD_RATE } from '../../services/battleRewards';
import { isAIPlayerId, seatName } from '../../utils/aiSeat';
import { NamePlate } from '../shared/NamePlate';
import { sanitizeLook } from '../../services/CosmeticsService';
import { claimMatchReward } from '../../services/matchRewardMemory';

interface MultiplayerGameOverModalProps {
  /** 이 판의 방 id — 보상을 방 단위로 한 번만 주는 데 쓴다. */
  roomId: string;
  players: PlayerGameState[];
  /** 탈락 순서 — 아직 서버에 안 적힌 레이팅 변화량을 미리 계산하는 데 쓴다. */
  rankings?: string[];
  myUserId: string;
  onClose: () => void;
}

export const MultiplayerGameOverModal = ({
  roomId,
  players,
  rankings,
  myUserId,
  onClose
}: MultiplayerGameOverModalProps) => {
  const { t } = useTranslation();

  // 레이팅 변화량 — 서버에 적힌 값이 없으면 같은 계산식으로 미리 보여 준다(값은 창을 닫을 때 그대로 정산된다).
  const ratingChanges = useMemo(
    () => multiplayerService.ratingChangesForDisplay(players, rankings ?? []),
    [players, rankings],
  );

  /**
   * [V8-FIX-13-2] 순위 결정 (Placement) 로직:
   * 1. 생존자(isAlive: true)가 탈락자보다 높은 순위.
   * 2. 탈락자들끼리는 탈락한 순서(placement 필드)대로 정렬.
   *    (placement는 탈락 시점의 생존자 수로 기록됨)
   * 3. 동일 조건일 경우 도달 웨이브(wave)가 높은 쪽이 우선.
   *
   * 유저 대전에서 중간에 나간 사람(leftGame)은 그 시점의 생존자 수를 placement 로 받고,
   * 자리를 이어받은 AI 는 살아 있는 채로 남는다 → 다음에 탈락하는 사람과 placement 가 겹친다.
   * 먼저 나간 쪽이 아래다.
   */
  const sortedPlayers = useMemo(() => [...players].sort((a, b) => {
    // 생존자가 먼저
    if (a.isAlive && !b.isAlive) return -1;
    if (!a.isAlive && b.isAlive) return 1;
    // 둘 다 탈락했으면 placement로 정렬
    if (!a.isAlive && !b.isAlive) {
      const d = (a.placement || 999) - (b.placement || 999);
      if (d !== 0) return d;
      if (!!a.leftGame !== !!b.leftGame) return a.leftGame ? 1 : -1;
      return b.wave - a.wave;
    }
    // 둘 다 생존이면 웨이브로 정렬
    return b.wave - a.wave;
  }), [players]);

  const myPlayer = sortedPlayers.find(p => p.userId === myUserId);
  const myPlacement = sortedPlayers.findIndex(p => p.userId === myUserId) + 1;

  // AI 대전(이 기기 안에서만 돈 판)인가 — 모달이 뜬 순간의 값으로 굳힌다(나가면 false 로 바뀐다).
  const [isPve] = useState(() => multiplayerService.isLocalMatch());

  // [지갑] 멀티 결과 보상 — 1회만. 순위 비례, 최하위도 위로금(0 방지).
  //   금액은 battleRewards.matchEndReward 한 곳에 있다(자료실의 표도 그걸 읽는다).
  //   AI 대전은 절반 — 레이팅이 걸리지 않고 상대를 내가 고르기 때문이다.
  const rewardGiven = useRef(false);
  const [reward, setReward] = useState<{ coins: number; starShards: number } | null>(null);
  useEffect(() => {
    if (rewardGiven.current || myPlacement < 1) return;
    rewardGiven.current = true;
    // 방 단위로 한 번만 준다(matchRewardMemory.ts). 이미 받았으면 받은 액수만 다시 보여 준다.
    const { reward: r, fresh } = claimMatchReward(roomId, isPve, () => matchEndReward(myPlacement, isPve));
    if (fresh) {
      walletService.grantRewards(r);
      // 승수 업적은 판에서 1위로 끝냈을 때 한 번. AI 대전은 세지 않는다.
      if (!isPve && myPlacement === 1) achievementService.onMultiWin(authService.getCurrentUser()?.rating ?? 1000);
    }
    setReward(r);
  }, [myPlacement, isPve, roomId]);

  return (
    <ModalOverlay>
      <ModalPlainBox $size="lg" $accent={MODAL_ACCENT.blue} $animate="slideUp">
        <Header>
          <Title>{t('multiGameOver.title')}</Title>
          <MyPlacement $placement={myPlacement}>
            <Emoji glyph={myPlacement === 1 ? '🏆' : myPlacement === 2 ? '🥈' : myPlacement === 3 ? '🥉' : '📊'} size={18} />{' '}
            {t('multiGameOver.placement', { rank: myPlacement })}
          </MyPlacement>
        </Header>

        {/* 순위표와 내 전적만 밀리고 「메인 메뉴로」는 늘 아래에 보인다. */}
        <ModalBody>
        <ResultsTable>
          <TableHeader $pve={isPve}>
            <HeaderCell>{t('multiGameOver.colRank')}</HeaderCell>
            <HeaderCell>{t('multiGameOver.colPlayer')}</HeaderCell>
            <HeaderCell>{t('multiGameOver.colWave')}</HeaderCell>
            {!isPve && <RatingHeaderCell>{t('multiGameOver.colRating')}</RatingHeaderCell>}
            {!isPve && <RatingHeaderCell>{t('multiGameOver.colChange')}</RatingHeaderCell>}
          </TableHeader>

          {sortedPlayers.map((player, index) => {
            const isMe = player.userId === myUserId;
            const placement = index + 1;
            const isAI = isAIPlayerId(player.userId);
            // 레이팅은 사람만 오르내린다. AI 칸은 0 이 아니라 '없음'이다.
            const ratingChange = player.ratingChange ?? ratingChanges.get(player.userId);

            return (
              <PlayerRow key={player.userId} $isMe={isMe} $pve={isPve}>
                <Cell>
                  <Rank $placement={placement}>
                  {placement <= 3
                    ? <Emoji glyph={placement === 1 ? '🏆' : placement === 2 ? '🥈' : '🥉'} size={16} />
                    : t('multiGameOver.rankSuffix', { rank: placement })}
                  </Rank>
                </Cell>
                {/* 이름 칸 — 사람은 이름표(칭호·테두리)로, AI는 글자만. 값은 남이 쓴 것이라 sanitizeLook 으로 거른다. */}
                <NameCell>
                  {isAI
                    ? <PlayerName>{seatName(player.userName, t)}</PlayerName>
                    : <NamePlate name={player.userName} {...sanitizeLook(player)} maxNameWidth={120} />}
                  {isAI && <Tag $c={C.purple}>{player.subOf ? t('multiGameOver.tagSub') : 'AI'}</Tag>}
                  {player.leftGame && <Tag $c={C.orange}>{t('multiGameOver.tagLeft')}</Tag>}
                </NameCell>
                <Cell>
                  <Wave>{player.wave}</Wave>
                </Cell>
                {!isPve && (
                  <RatingCell>
                    <Rating>{isAI ? '—' : player.rating}</Rating>
                  </RatingCell>
                )}
                {!isPve && (
                  <RatingCell>
                    {isAI || ratingChange === undefined
                      ? <Rating>—</Rating>
                      : (
                        <RatingChange $positive={ratingChange >= 0}>
                          {ratingChange >= 0 ? '+' : ''}{ratingChange}
                        </RatingChange>
                      )}
                  </RatingCell>
                )}
              </PlayerRow>
            );
          })}
        </ResultsTable>

        {myPlayer && (
          <Summary>
            <SummaryTitle>{t('multiGameOver.myStats')}</SummaryTitle>
            <SummaryStats>
              <SummaryStat>
                <StatLabel>{t('multiGameOver.finalWave')}</StatLabel>
                <StatValue>{myPlayer.wave}</StatValue>
              </SummaryStat>
              <SummaryStat>
                <StatLabel>{t('multiGameOver.livesLeft')}</StatLabel>
                <StatValue>{myPlayer.lives}</StatValue>
              </SummaryStat>
              <SummaryStat>
                <StatLabel>{t('multiGameOver.towersPlaced')}</StatLabel>
                <StatValue>{myPlayer.towers}</StatValue>
              </SummaryStat>
              <SummaryStat>
                <StatLabel>{t('multiGameOver.goldLeft')}</StatLabel>
                <StatValue>{myPlayer.money}</StatValue>
              </SummaryStat>
            </SummaryStats>
            {reward && (
              <RewardRow>
                <RewardLabel>{t('multiGameOver.reward')}</RewardLabel>
                <RewardAmount $c={C.gold}><Coins size={ICON.sm} aria-hidden /> +{reward.coins}</RewardAmount>
                <RewardAmount $c={C.purple}><Sparkles size={ICON.sm} aria-hidden /> +{reward.starShards}</RewardAmount>
                {isPve && (
                  <RewardNote>{t('multiGameOver.pveNote', { pct: Math.round(PVE_REWARD_RATE * 100) })}</RewardNote>
                )}
              </RewardRow>
            )}
          </Summary>
        )}
        </ModalBody>

        <ButtonRow>
          <BackButton onClick={onClose}>
            {t('multiGameOver.backToMenu')}
          </BackButton>
        </ButtonRow>
      </ModalPlainBox>
    </ModalOverlay>
  );
};


// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.
// 걷어낸 것: 유리 행, 그라디언트 버튼·행, 글로우 그림자, 둥근 모서리,
//           hover 떠오름, rem 단위 글자.

/** 순위 색 — 1~3위 메달, 그 외 파랑. */
const rankColor = (placement: number) =>
  placement === 1 ? C.gold :
  placement === 2 ? '#c5cbd8' :
  placement === 3 ? '#c08a4a' : C.blue;

const Header = styled(ModalPlainHeader)`
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: ${SP.md};
  ${lMedia.phoneSm} { padding-top: ${SP.sm}; padding-bottom: ${SP.sm}; }
`;

const Title = styled.h2`
  ${pixelBold}
  font-size: ${FONT.xl};
  color: ${C.text};
  margin: 0;
  ${shadowLg}
  ${lMedia.phoneSm} { font-size: ${FONT.sm}; }
`;

const MyPlacement = styled.div<{ $placement: number }>`
  ${pixelBold}
  font-size: ${FONT.xl};
  color: ${props => rankColor(props.$placement)};
  ${shadowLg}
  ${lMedia.phoneSm} { font-size: ${FONT.sm}; }
`;

const ResultsTable = styled.div`
  margin-bottom: ${SP.lg};
  ${lMedia.phoneSm} { margin-bottom: ${SP.sm}; }
  border: ${SCALE}px solid ${C.ink};
`;

/**
 * 표 한 줄의 칸 나눔 — 머리줄과 본문 줄이 같이 쓴다.
 * AI 대전($pve)은 레이팅 두 칸이 아예 없다(0 을 채워 두면 '변동 없음'으로 읽힌다).
 * 폰 가로(phoneSm)는 원래도 레이팅 칸을 숨겨 세 칸이다.
 */
const rowGrid = css<{ $pve: boolean }>`
  display: grid;
  grid-template-columns: ${p => (p.$pve ? '1fr 3fr 1.5fr' : '1fr 2fr 1.5fr 1.5fr 1.5fr')};
  gap: ${SP.md};
  ${lMedia.phone} {
    grid-template-columns: ${p => (p.$pve ? '0.8fr 3fr 1.2fr' : '0.8fr 2fr 1.2fr 1.2fr 1.2fr')};
    gap: ${SP.sm};
  }
  ${lMedia.phoneSm} {
    grid-template-columns: 0.6fr 2fr 1fr;
    gap: ${SP.xs};
  }
`;

const TableHeader = styled.div<{ $pve: boolean }>`
  ${pixelBold}
  ${rowGrid}
  padding: ${SP.sm} ${SP.md};
  background: ${C.panelSunk};
  border-bottom: ${SCALE}px solid ${C.ink};
  ${lMedia.phoneSm} { padding-top: 2px; padding-bottom: 2px; }
`;

const HeaderCell = styled.div`
  font-size: ${FONT.sm};
  color: ${C.gold};
  text-shadow: 1px 1px 0 ${C.textShadow};
  text-align: center;
`;

/** 레이팅 머리칸 — 본문의 레이팅 칸이 숨는 곳(폰 가로)에서 같이 숨는다. */
const RatingHeaderCell = styled(HeaderCell)`
  ${lMedia.phoneSm} { display: none; }
`;

// 스타일 전용 값은 전부 $ 접두(transient) — 안 붙이면 DOM 까지 내려가 React 가
// "isMe prop 을 모른다"는 콘솔 오류를 낸다(결과 화면이 뜰 때마다 나오던 것).
const PlayerRow = styled.div<{ $isMe: boolean; $pve: boolean }>`
  ${rowGrid}
  padding: ${SP.sm} ${SP.md};
  background: ${props => (props.$isMe ? C.panelSunk : 'transparent')};
  border-bottom: 2px solid ${C.ink};
  &:last-child { border-bottom: none; }
  ${lMedia.phoneSm} { padding-top: 2px; padding-bottom: 2px; }
`;

const Cell = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

/** 레이팅 칸 — 폰 가로에서는 칸째로 숨는다(안의 글자만 숨기면 빈 줄이 한 줄 남는다). */
const RatingCell = styled(Cell)`
  ${lMedia.phoneSm} { display: none; }
`;

/** 이름 칸 — 이름 + 꼬리표(AI·대체 AI·이탈). 꾸미기(칭호·테두리)가 붙을 자리. */
const NameCell = styled.div`
  display: flex; align-items: center; justify-content: center;
  flex-wrap: wrap; gap: ${SP.xs}; min-width: 0;
`;

/** 꼬리표 — 로비의 HOST/AI 배지와 같은 모양. */
const Tag = styled.span<{ $c: string }>`
  ${pixelBold}
  font-size: ${FONT.sm}; line-height: 1.3;
  padding: 0 ${SP.xs};
  background: ${C.panelSunk};
  border: 2px solid ${C.ink};
  color: ${p => p.$c};
  text-shadow: 1px 1px 0 ${C.textShadow};
  white-space: nowrap;
`;

const Rank = styled.div<{ $placement: number }>`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${props => (props.$placement <= 3 ? rankColor(props.$placement) : C.text)};
`;

const PlayerName = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
`;

const Wave = styled.div`
  font-size: ${FONT.sm};
  color: ${C.textSub};
`;

const Rating = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.gold};
  ${lMedia.phoneSm} { display: none; }
`;

const RatingChange = styled.div<{ $positive: boolean }>`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${props => (props.$positive ? C.green : C.text)};
  ${lMedia.phoneSm} { display: none; }
`;

const Summary = styled.div`
  ${winThin('blue')}
  padding: ${SP.md};
  ${lMedia.phoneSm} { padding: ${SP.xs} ${SP.sm}; }
`;

const SummaryTitle = styled.h3`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
  margin: 0 0 ${SP.md};
  ${lMedia.phoneSm} { margin-bottom: ${SP.xs}; }
`;

const SummaryStats = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: ${SP.md};
  ${lMedia.phone}   { grid-template-columns: repeat(2, 1fr); }
  ${lMedia.phoneSm} { grid-template-columns: repeat(4, 1fr); gap: ${SP.sm}; }
`;

const SummaryStat = styled.div`
  ${sunken()}
  text-align: center;
  padding: ${SP.md};
  ${lMedia.phoneSm} { padding: ${SP.xs}; }
`;

const StatLabel = styled.div`
  font-size: ${FONT.sm};
  color: ${C.textDim};
  margin-bottom: ${SP.xs};
`;

const StatValue = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.text};
`;

/** 이번 판 보상 한 줄. */
const RewardRow = styled.div`
  display: flex; align-items: center; flex-wrap: wrap; gap: ${SP.sm} ${SP.md};
  margin-top: ${SP.md};
`;

const RewardLabel = styled.span`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.textSub};
`;

const RewardAmount = styled.span<{ $c: string }>`
  ${pixelBold}
  display: inline-flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm}; color: ${p => p.$c};
`;

const RewardNote = styled.span`
  font-size: ${FONT.sm}; color: ${C.textDim}; word-break: var(--word-break);
`;

const ButtonRow = styled.div`
  display: flex; flex-shrink: 0;
  justify-content: center;
  gap: ${SP.md}; margin-top: ${SP.lg};
  ${lMedia.phoneSm} { margin-top: ${SP.sm}; }
`;

const BackButton = styled.button`
  ${btn('green')}
  ${pixelBold}
  padding: ${SP.sm} ${SP.xxl};
  font-size: ${FONT.sm};
  color: ${C.text};
  ${focusRing}
`;
