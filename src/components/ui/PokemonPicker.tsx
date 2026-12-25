// src/components/ui/PokemonPicker.tsx

import React, { useState, useEffect } from 'react';
import { LiveSprite } from '../shared/LiveSprite';
import styled from 'styled-components';
import { media, lMedia } from '../../utils/responsive.utils';
import { useTranslation } from '../../i18n';
import { C, FONT, SP, SCALE } from '../../styles/tokens';
import { win, btn, pixelText, pixelBold, cursorMark, cursorOn, shadowLg, focusRing } from '../../styles/pixel';
import { pokeAPI, PokemonData } from '../../api/pokeapi';
import { useGameStore } from '../../store/gameStore';
import { useShallow } from 'zustand/react/shallow';
import { GameMove, Gender, PokemonAbility } from '../../types/game';
import { abilityEffectText } from '../../utils/abilities';
import { Rarity, RARITY_COLORS } from '../../data/evolution';
import { facilityTilesOfMap } from '../../utils/facility.utils';
import { rarityBoostFromWaves } from '../../data/heldItems';
import {
  pickUsableMove, toEquippedMove, pickRandomAbility,
  computePokemonCost, statTotalOf,
} from '../../game/towerFactory';
import { ModalOverlay, ModalPlainBox, ModalPlainHeader, ModalCloseBtn, MODAL_ACCENT } from '../shared/modal.styles';
import { Emoji } from '../shared/Emoji';
import { TypeBadge } from '../shared/TypeBadge';
import { showToast } from '../shared/Toast';

const REROLL_COST = 20;

interface PokemonChoice {
  data: PokemonData;
  /** 고르면 그대로 갖고 나가는 기술과 특성 — 값을 치르기 전에 카드에 보여 준다. */
  move: GameMove;
  ability: PokemonAbility | undefined;
  cost: number;
  rarity: Rarity;
  gender: Gender;
}

const determineGender = (pokemonId: number): Gender => {
  const genderlessIds = [
    // Gen 1
    81, 82, 100, 101, 120, 121, 132, 137, 144, 145, 146, 150, 151,

    // Gen 2
    201, 233, 243, 244, 245, 249, 250, 251,

    // Gen 3
    292, 337, 338, 343, 344, 374, 375, 376, 377, 378, 379, 382, 383, 384, 385, 386,

    // Gen 4
    436, 437, 462, 474, 479, 480, 481, 482, 483, 484, 486, 487,
    489, 490, 491, 492, 493,

    // Gen 5
    494, 599, 600, 601, 615, 622, 623, 638, 639, 640,
    643, 644, 646, 647, 648, 649,

    // Gen 6
    703, 716, 717, 718, 719, 720, 721,

    // Gen 7
    772, 773, 774, 781,
    785, 786, 787, 788, 789, 790, 791, 792,
    793, 794, 795, 796, 797, 798, 799,
    800, 801, 802, 803, 804, 805, 806, 807, 808, 809,

    // Gen 8
    854, 855, 870, 880, 881, 882, 883,
    888, 889, 890, 893, 894, 895, 896, 897, 898,

    // Gen 9
    924, 925,                // Tandemaus, Maushold 
    984, 985, 986, 987, 988, 989, // Great Tusk~Sandy Shocks 
    990, 991, 992, 993, 994, 995, // Iron Treads~Iron Thorns 
    999, 1000,                    // Gimmighoul, Gholdengo 
    1001, 1002, 1003, 1004,       // Wo-Chien, Chien-Pao, Ting-Lu, Chi-Yu 
    1005, 1006,                   // Roaring Moon, Iron Valiant
    1007, 1008,                   // Koraidon, Miraidon 
    1009, 1010,                   // Walking Wake, Iron Leaves 
    1012, 1013,                   // Poltchageist, Sinistcha
    1020, 1021, 1022, 1023,       // Gouging Fire, Raging Bolt, Iron Boulder, Iron Crown 
    1025                          // Pecharunt 
  ];

  if (genderlessIds.includes(pokemonId)) {
    return 'genderless';
  }
  
  return Math.random() < 0.5 ? 'male' : 'female';
};

const getGenderIcon = (gender: Gender) => {
  if (gender === 'male') return '♂';
  if (gender === 'female') return '♀';
  return '⚪';
};

const getGenderColor = (gender: Gender) => {
  if (gender === 'male') return '#4A90E2';
  if (gender === 'female') return '#E91E63';
  return '#999';
};

export const PokemonPicker: React.FC<{ onClose: () => void; storyHeroPool?: number[] | null }> = ({ onClose, storyHeroPool }) => {
  // ESC 로 닫지 않는다 — 입장료(20G)를 낸 뒤의 '반드시 고르는 창'이다. 배치 취소용 ESC 를 누르다 돈만 날리던 것.
  const { t } = useTranslation();
  const [choices, setChoices] = useState<PokemonChoice[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  // 스토리 모드에서 배치 가능한 포켓몬이 모두 배치됐을 때 true
  const [allPlaced, setAllPlaced] = useState(false);
  const setPokemonToPlace = useGameStore(state => state.setPokemonToPlace);
  const { money, spendMoney } = useGameStore(useShallow(state => ({
    money: state.money,
    spendMoney: state.spendMoney,
  })));

  const loadChoices = async () => {
    setIsLoading(true);
    // [OFFLINE-FIX] try/finally로 감싸 어떤 경로로 실패해도 isLoading이 반드시 해제되게 함.
    //   (기존엔 getPokemon/getRarity가 reject하면 로딩 스피너가 영영 멈춰 있었음 — PokeAPI 무응답 시)
    try {
      // 매 호출마다 스토어에서 최신 towers를 읽어 stale closure 방지
      const currentTowers = useGameStore.getState().towers;
      // [DUP-FIX] 진화 후에도 같은 히어로가 다시 뽑히지 않도록 기본형(basePokemonId) 기준 판정
      const placedPokemonIds = new Set(currentTowers.map(t => t.basePokemonId ?? t.pokemonId));

      let ids: number[];

      if (storyHeroPool && storyHeroPool.length > 0) {
        // ── 스토리 모드: heroPool에서 중복 없이 선택 ──────────────────────────
        const available = storyHeroPool.filter(id => !placedPokemonIds.has(id));

        // 배치 가능한 후보가 전혀 없으면 → "모두 배치됨" 상태로 전환
        if (available.length === 0) {
          setAllPlaced(true);
          return;
        }

        setAllPlaced(false);
        // 풀에서 최대 3개 중복 없이 뽑기
        const shuffled = [...available].sort(() => Math.random() - 0.5);
        ids = shuffled.slice(0, 3);
      } else {
        // ── 일반 모드: 기존 랜덤 가중치 방식 ─────────────────────────────────
        // 콘테스트 홀에 포켓몬을 내보냈으면 근무 누적 웨이브만큼 고레어 등장 확률을 끌어올린다.
        const st = useGameStore.getState();
        const contestTiles = facilityTilesOfMap(st.currentMap).contestTiles;
        const scout = st.towers.find(t =>
          contestTiles.some(s => s.x === Math.floor(t.position.x / 64) && s.y === Math.floor(t.position.y / 64)));
        const boost = scout ? rarityBoostFromWaves(scout.shopWavesHeld ?? 0) : 0;
        const [id1, id2, id3] = await Promise.all([
          pokeAPI.getRandomPokemonIdWithRarity(boost),
          pokeAPI.getRandomPokemonIdWithRarity(boost),
          pokeAPI.getRandomPokemonIdWithRarity(boost),
        ]);
        ids = [id1, id2, id3];
      }

      const data = await Promise.all(ids.map(id => pokeAPI.getPokemon(id)));

      const withCostAndRarityAndGender = await Promise.all(data.map(async (p) => {
        const cost = computePokemonCost(statTotalOf(p));
        const rarity = await pokeAPI.getRarity(p.id);
        const gender = determineGender(p.id);
        const move = toEquippedMove(await pickUsableMove(p, t('picker.fallbackMove')));
        return { data: p, cost, rarity, gender, move, ability: pickRandomAbility(p) };
      }));

      setChoices(withCostAndRarityAndGender);
    } catch (e) {
      console.error('[PokemonPicker] 포켓몬 후보 로드 실패', e);
      setChoices([]);
      showToast(t('alerts.skillLoadFailed'));
    } finally {
      setIsLoading(false);
    }
  };
  
  useEffect(() => {
    loadChoices();
  // loadChoices는 항상 useGameStore.getState()로 최신 값을 읽으므로 deps 불필요
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelect = async (choice: PokemonChoice) => {
    if (isLoading) return;

    setIsLoading(true);
    try {
      const poke = choice.data;
      // 기술·특성은 카드를 만들 때 이미 정해졌다(카드에 적힌 그대로 준다).
      const equippedMoves: GameMove[] = [choice.move];
      const ability = choice.ability;

      // [NEW] Pay-on-Pick Logic
      // [SECURITY-FIX] 무한 골드 익스플로잇 차단.
      //   기존: 보유 포켓몬 환불을 '먼저' 하고 결제 실패 시 그냥 return → 환불금은 남고 보유물도 유지
      //   → 못 사는 카드를 반복 클릭할 때마다 +환불금이 무한 누적됐음.
      //   수정: 환불 후 결제가 실패하면 방금 돌려준 환불금을 즉시 회수(롤백)해 순증을 0으로.
      const store = useGameStore.getState();
      const currentHeld = store.pokemonToPlace;
      const refund = (currentHeld && currentHeld.originalCost) ? currentHeld.originalCost : 0;
      if (refund) store.addMoney(refund);

      // Pay for the new pokemon
      if (!store.spendMoney(choice.cost)) {
        if (refund) store.spendMoney(refund); // 롤백: 방금 준 환불 회수(보유물 변경 없음)
        showToast(t('alerts.notEnoughMoneyWithCost', { cost: choice.cost }));
        setIsLoading(false);
        return;
      }

      setPokemonToPlace({
        ...poke,
        equippedMoves: equippedMoves,
        ability: ability,
        cost: 0, // Cost is already paid
        originalCost: choice.cost, // Store for refund/sell logic
        gender: choice.gender,
      });
    } catch (error) {
      console.error("Failed to fetch moves:", error);
      showToast(t('alerts.skillLoadFailed'));
    }

    setIsLoading(false);
    onClose();
  };
  
  const handleReroll = () => {
    if (!spendMoney(REROLL_COST)) {
      showToast(t('alerts.notEnoughMoneyWithCost', { cost: REROLL_COST }));
      return;
    }
    loadChoices();
  };
  
  // ── 모두 배치됨 화면 (스토리 모드 전용) ──────────────────────────────────
  if (allPlaced) {
    return (
      <ModalOverlay>
        <AllPlacedModal>
          <AllPlacedIcon><Emoji glyph="🛡️" size={28} /></AllPlacedIcon>
          <AllPlacedTitle>{t('picker.allPlacedTitle')}</AllPlacedTitle>
          <AllPlacedDesc>
            {t('picker.allPlacedDesc1L1')}<br />
            {t('picker.allPlacedDesc1L2')}
          </AllPlacedDesc>
          <AllPlacedSub>
            {t('picker.allPlacedDesc2L1')}<br />{t('picker.allPlacedDesc2L2')}
          </AllPlacedSub>
          <AllPlacedCloseBtn onClick={onClose}>{t('common.close')}</AllPlacedCloseBtn>
        </AllPlacedModal>
      </ModalOverlay>
    );
  }

  return (
    <ModalOverlay $zIndex={1150 /* 메뉴·설정 단추(1100)보다 위 — 폰에서 세 번째 카드를 덮었다. ✕ 로 닫을 수 있어 가려도 갇히지 않는다 */}>
      <PickerBox $size="xl" $accent={MODAL_ACCENT.blue} $scroll>
        <Header>
          <HeaderText>
            <Title>{isLoading ? t('picker.loading') : t('picker.title')}</Title>
            <Subtitle>{t('picker.subtitle')}</Subtitle>
          </HeaderText>
          <ModalCloseBtn onClick={onClose}>✕</ModalCloseBtn>
        </Header>

        <CardGrid>
           {choices.map((choice, i) => {
            const p = choice.data;
            const statTotal = p.stats.hp + p.stats.attack + p.stats.defense + 
                                p.stats.specialAttack + p.stats.specialDefense + p.stats.speed;
            
            return (
              <Card
                key={i}
                $rarityColor={RARITY_COLORS[choice.rarity] || '#888'}
                onClick={() => handleSelect(choice)}
              >
                <Sprite src={p.sprite} alt={p.displayName} />
                <Info>
                  <NameRow>
                    <Name>{p.displayName}</Name>
                    <GenderIcon $gender={choice.gender}>
                       <Emoji glyph={getGenderIcon(choice.gender)} size={13} />
                    </GenderIcon>
                  </NameRow>
                  
                  <Types>
                    {p.types.map((type: string) => <TypeBadge key={type} type={type} />)}
                  </Types>
                  
                  <Cost>{t('picker.cost', { cost: choice.cost })}</Cost>

                  <Trait>
                    <TraitHead><TraitKey>{t('picker.move')}</TraitKey><TraitName>{choice.move.displayName}</TraitName></TraitHead>
                    <TraitDesc>
                      <TypeBadge type={choice.move.type} variant="inline" />
                      <span>{t('picker.movePower', { power: choice.move.power })}</span>
                      <span>{t(`common.${choice.move.damageClass === 'physical' ? 'physical' : 'special'}`)}</span>
                      {choice.move.isAOE && <span>{t('skillPicker.aoe')}</span>}
                    </TraitDesc>
                  </Trait>
                  {choice.ability && (
                    <Trait>
                      <TraitHead><TraitKey>{t('picker.ability')}</TraitKey><TraitName>{choice.ability.displayName}</TraitName></TraitHead>
                      <TraitDesc>{abilityEffectText(choice.ability, t)}</TraitDesc>
                    </Trait>
                  )}

                  <Stats>
                    <div>{t('picker.hp')}: {p.stats.hp}</div>
                    <div>{t('picker.attack')}: {p.stats.attack}</div>
                    <div>{t('picker.defense')}: {p.stats.defense}</div>
                    <div>{t('picker.spAttack')}: {p.stats.specialAttack}</div>
                    <div>{t('picker.spDefense')}: {p.stats.specialDefense}</div>
                    <div>{t('picker.speed')}: {p.stats.speed}</div>
                    <TotalStats>{t('picker.total')}: {statTotal}</TotalStats>
                  </Stats>
                </Info>
              </Card>
            );
          })}
        </CardGrid>

        <Actions>
          <MoneyDisplay>{t('picker.currentMoney', { money: money })}</MoneyDisplay>
          <RerollBtn onClick={handleReroll} disabled={isLoading}>
            <Emoji glyph="🔄" size={14} /> {t('picker.reroll')}
          </RerollBtn>
        </Actions>
      </PickerBox>
    </ModalOverlay>
  );
};

// ── 반응형 헬퍼 (landscape 전용) ─────────────────────────────────

// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.
// 걷어낸 것: 유리 카드, 그라디언트 버튼, hover 떠오름+글로우, 둥근 모서리,
//           번지는 그림자, 10~13px 미만 글자.

// ── AllPlaced 전용 스타일
const AllPlacedModal = styled.div`
  ${win('green')}
  ${pixelText}
  padding: ${SP.xl};
  max-width: 420px;
  width: 90%;
  text-align: center;
  color: ${C.text};
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: ${SP.md};
`;
const AllPlacedIcon = styled.div`font-size: 48px; line-height: 1;`;
const AllPlacedTitle = styled.h2`
  ${pixelBold}
  font-size: ${FONT.xl}; color: ${C.green}; margin: 0;
  ${shadowLg}
`;
const AllPlacedDesc = styled.p`
  font-size: ${FONT.sm}; color: ${C.text}; margin: 0;
`;
/** 전원 배치 안내창의 닫기 — 여기서는 유일한 동작이라 온전한 버튼으로 둔다. */
const AllPlacedCloseBtn = styled.button`
  ${btn('plain')}
  ${pixelBold}
  margin-top: ${SP.sm};
  padding: ${SP.sm} ${SP.xl};
  font-size: ${FONT.sm};
  color: ${C.text};
  ${focusRing}
`;

const AllPlacedSub = styled.p`
  font-size: ${FONT.sm}; color: ${C.textDim}; margin: 0;
`;

/* 공용 머리띠(ModalPlainHeader) — 띠는 창틀에 붙고, 제목·안내는 본문과 같은 좌변에 선다.
   예전에는 자체 Header 라 제목이 띠 없이 창 바탕에 떠 있었고 안내만 가운데 정렬이었다. */
const Header = styled(ModalPlainHeader)`
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: ${SP.md};
`;

const HeaderText = styled.div`
  display: flex; flex-direction: column; gap: ${SP.xs};
  min-width: 0;
`;

const Title = styled.h2`
  ${pixelBold}
  font-size: ${FONT.xl};
  color: ${C.text};
  margin: 0;
  ${shadowLg}
  ${lMedia.phone} { font-size: ${FONT.md}; text-shadow: 1px 1px 0 ${C.textShadow}; }
`;

const Subtitle = styled.p`
  font-size: ${FONT.sm};
  color: ${C.textSub};
  margin: 0;
  ${lMedia.phoneSm} { display: none; }
`;

const PickerBox = styled(ModalPlainBox)`position: relative;`;

const CardGrid = styled.div`
  /* [FIX] 항상 3장 고정 → repeat(3, 1fr) + 중앙 정렬 */
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: ${SP.md};
  margin-bottom: ${SP.lg};
  justify-items: center;
  ${lMedia.phone} { gap: ${SP.sm}; margin-bottom: ${SP.sm}; }
`;

/** 후보 카드 — 레어도 색이 안쪽 띠로 들어간다. hover에서 떠오르지 않는다. */
const Card = styled.div<{ $rarityColor: string }>`
  ${win('plain')}
  ${cursorMark}
  width: 100%;
  max-width: 260px;
  padding: ${SP.md};
  cursor: pointer;
  box-shadow: inset 0 0 0 ${SCALE}px ${props => props.$rarityColor};
  @media (hover: hover) { &:hover { ${cursorOn} } }
  ${lMedia.tablet} { max-width: 220px; padding: ${SP.sm}; }
  ${lMedia.phone}  { max-width: 180px; padding: ${SP.sm}; }
  ${lMedia.phoneSm} { position: relative; max-width: 250px; padding: ${SP.xs}; }
`;

const Sprite = styled(LiveSprite)`
  width: 120px;
  height: 120px;
  margin: 0 auto ${SP.sm};
  display: block;
  image-rendering: pixelated;
  ${lMedia.tablet} { width: 90px; height: 90px; }
  ${lMedia.phone}  { width: 70px; height: 70px; }
  ${media.mobile} { width: 72px; height: 72px; }
  ${lMedia.phoneSm} { position: absolute; left: ${SP.xs}; top: ${SP.xs}; width: 56px; height: 56px; margin: 0; }
`;

const Info = styled.div`
  margin-top: ${SP.sm};
  ${lMedia.phoneSm} { margin-top: 0; }
`;

const NameRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  gap: ${SP.sm};
  margin-bottom: ${SP.sm};
  flex-wrap: wrap;
  /* 폰 가로 — 그림 오른쪽에 이름·타입·값을 세 줄로 붙여 능력치까지 한 화면에 넣는다. */
  ${lMedia.phoneSm} { justify-content: flex-start; margin: 0 0 2px 60px; flex-wrap: nowrap; }
`;

const Name = styled.h3`
  ${pixelBold}
  font-size: ${FONT.sm};
  margin: 0;
  color: ${C.text};
`;

const GenderIcon = styled.span<{ $gender: Gender }>`
  font-size: ${FONT.sm};
  color: ${props => getGenderColor(props.$gender)};
`;

const Types = styled.div`
  display: flex;
  gap: ${SP.xs};
  justify-content: center;
  margin-bottom: ${SP.sm};
  flex-wrap: wrap;
  min-height: 20px;
  align-items: center;
  ${lMedia.phoneSm} { justify-content: flex-start; margin: 0 0 2px 60px; flex-wrap: nowrap; }
`;

const Stats = styled.div`
  font-size: ${FONT.sm};
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: ${SP.xs} ${SP.sm};
  margin-top: ${SP.sm};
  padding-top: ${SP.sm};
  border-top: ${SCALE}px solid ${C.ink};
  color: ${C.textSub};
  & > div { white-space: nowrap; }
  ${lMedia.phoneSm} { gap: 0 ${SP.sm}; margin-top: ${SP.xs}; padding-top: ${SP.xs}; }
`;

const TotalStats = styled.div`
  ${pixelBold}
  color: ${C.gold};
`;

const Cost = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  text-align: center;
  color: ${C.gold};
  margin-bottom: ${SP.sm};
  ${lMedia.phoneSm} { text-align: left; margin: 0 0 ${SP.xs} 60px; }
`;

/** 기술·특성 — [이름표 이름] 아래에 이 게임에서 하는 일 한 줄. */
const Trait = styled.div`
  font-size: ${FONT.sm};
  & + & { margin-top: ${SP.xs}; }
  ${lMedia.phoneSm} { & + & { margin-top: 0; } }
`;
const TraitHead = styled.div`display: flex; gap: ${SP.sm}; align-items: baseline;`;
const TraitKey = styled.span`color: ${C.textDim}; flex-shrink: 0;`;
const TraitName = styled.span`${pixelBold} color: ${C.text}; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap;`;
const TraitDesc = styled.div`display: flex; flex-wrap: wrap; align-items: center; column-gap: ${SP.sm}; color: ${C.textSub};`;

const Actions = styled.div`
  display: flex;
  justify-content: center;
  align-items: center;
  gap: ${SP.md};
  padding-top: ${SP.xs};
  /* 폰 가로는 높이가 390px 안팎이라 창 아래에 두면 화면 밖이고, 오른쪽 아래에는 메뉴·설정 단추가 떠 있다.
     제목 띠의 빈 자리로 올린다. */
  ${lMedia.phoneSm} { position: absolute; top: ${SP.lg}; right: 64px; padding: 0; }
`;

const MoneyDisplay = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${C.gold};
`;

const RerollBtn = styled.button`
  ${btn('blue')}
  ${pixelBold}
  padding: ${SP.sm} ${SP.xl};
  font-size: ${FONT.sm};
  color: ${C.text};
  ${focusRing}
  ${lMedia.phoneSm} { padding: 0 ${SP.sm}; }
`;
