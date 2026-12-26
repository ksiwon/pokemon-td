// src/game/pokemonDraw.ts
// 뽑기 세 장의 도감번호 — 화면(PokemonPicker)과 봇(ai/brain/policy)이 같은 함수를 쓴다. 따로 두면 밸런스 측정이 실제 게임과 어긋난다.
import { pokeAPI } from '../api/pokeapi';
import { rarityBoostFromWaves } from '../data/heldItems';
import { facilityTilesOfMap } from '../utils/facility.utils';
import { useGameStore } from '../store/gameStore';
import { multiplayerService } from '../services/MultiplayerService';
import { getEnemyBaseStats } from './enemyStatTable';

/**
 * 혼자서도 첫 웨이브를 맡길 만한가 — 공격 쪽 능력치 하나가 65 이상이고 체력과 방어의 합이 100 이상.
 * 첫 세 장이 전부 이 아래면 무엇을 골라도 첫 보스 전에 무너져, 판의 승패가 첫 뽑기에서 갈렸다.
 */
export function isSolidOpener(id: number): boolean {
  const s = getEnemyBaseStats(id);
  return !!s && Math.max(s.attack, s.specialAttack) >= 65 && s.hp + s.defense >= 100;
}

export async function drawPokemonIds(): Promise<number[]> {
  const st = useGameStore.getState();
  // 콘테스트 홀에 포켓몬을 내보냈으면 근무 누적 웨이브만큼 고레어 등장 확률을 끌어올린다.
  const { contestTiles } = facilityTilesOfMap(st.currentMap);
  const scout = st.towers.find(t =>
    contestTiles.some(s => s.x === Math.floor(t.position.x / 64) && s.y === Math.floor(t.position.y / 64)));
  const boost = scout ? rarityBoostFromWaves(scout.shopWavesHeld ?? 0) : 0;
  const draw = () => pokeAPI.getRandomPokemonIdWithRarity(boost);

  const ids = await Promise.all([draw(), draw(), draw()]);
  // 첫 포켓몬을 고를 때만 — 셋 중 하나는 앞에 세울 만한 것으로 채운다. 대전은 서로 같은 확률로 뽑아야 하니 그대로 둔다.
  if (!multiplayerService.getCurrentRoomId() && st.towers.length === 0) {
    for (let i = 0; i < 20 && !ids.some(isSolidOpener); i++) ids[2] = await draw();
  }
  return ids;
}
