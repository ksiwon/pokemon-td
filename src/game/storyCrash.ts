// src/game/storyCrash.ts
// 스토리 3·5·7장 최종 보스전의 난입 장면 — 언제 시작하고, 누가 어떤 힘으로 돕는지.
// 대사는 data/storyChapters.ts 의 crashDialogue, 화면은 components/story/StoryCrash.tsx.
import { useGameStore } from '../store/gameStore';
import { pokeAPI, type PokemonData } from '../api/pokeapi';
import { getBuildableTiles, getFacilityTiles, getMapById } from '../data/maps';
import type { Enemy, GameMove, GamePokemon } from '../types/game';
import { combatFx } from './combatFx';
import { computePokemonCost, growStatsToLevel, pickRandomAbility, statTotalOf, toEquippedMove } from './towerFactory';

interface CrashPlan {
  /** 뛰어드는 포켓몬과, 뽑기 풀에 적힌 그 기본형. */
  ally: number; base: number;
  /** 들고 오는 기술. */
  move: string;
  /** boss = 보스를 붙잡는다 / blind = 보스가 치지 못한다 / all = 나와 있는 적을 전부 붙잡는다. */
  effect: 'boss' | 'blind' | 'all';
  /** 이 장에서 처음 만나는 동료인가 — 그렇다면 장을 깨기 전에는 뽑기에 나오지 않는다. */
  firstMeeting: boolean;
}

const PLANS: Record<number, CrashPlan> = {
  3: { ally: 677, base: 677, move: 'psychic', effect: 'boss', firstMeeting: true },
  5: { ally: 224, base: 223, move: 'hydro-pump', effect: 'blind', firstMeeting: true },
  7: { ally: 417, base: 417, move: 'discharge', effect: 'all', firstMeeting: false },
};

/** 붙잡아 두는 시간(게임 초). */
export const CRASH_SECONDS = 8;
const MIN_LEVEL = 15;
const T = 64;

/** 아직 만나지 않은 동료를 뺀 그 장의 뽑기 풀. */
export function crashPool(chapter: number, heroPool: number[], cleared: boolean): number[] {
  const plan = PLANS[chapter];
  return plan?.firstMeeting && !cleared ? heroPool.filter(id => id !== plan.base) : heroPool;
}

/** 이 판에서 난입 장면을 볼 차례인가. 이미 판에 나와 있는 동료가 「처음 뵙는」 장면은 건너뛴다. */
export function crashDue(chapter: number | null, towers: Pick<GamePokemon, 'pokemonId' | 'basePokemonId'>[]): boolean {
  const plan = chapter === null ? undefined : PLANS[chapter];
  return !!plan && !(plan.firstMeeting && towers.some(t => (t.basePokemonId ?? t.pokemonId) === plan.base));
}

/** 보스가 길의 이만큼을 지났거나 체력이 이만큼 깎이면 시작한다. */
export function crashReady(boss: Enemy): boolean {
  if (boss.hp / boss.maxHp <= 0.7) return true;
  const leg = (i: number) => Math.hypot(boss.path[i].x - boss.path[i - 1].x, boss.path[i].y - boss.path[i - 1].y);
  let total = 0, done = 0;
  for (let i = 1; i < boss.path.length; i++) { total += leg(i); if (i <= boss.pathIndex) done += leg(i); }
  const at = boss.path[Math.min(boss.pathIndex, boss.path.length - 1)];
  return total > 0 && (done + Math.hypot(boss.position.x - at.x, boss.position.y - at.y)) / total >= 0.3;
}

export interface CrashAlly { data: PokemonData; move: GameMove }

/** 뛰어들 동료의 자료를 미리 받아 둔다. 못 받으면 null — 그때는 붙잡는 효과만 난다. */
export async function loadCrashAlly(chapter: number): Promise<CrashAlly | null> {
  const plan = PLANS[chapter];
  if (!plan) return null;
  try {
    const [data, move] = await Promise.all([pokeAPI.getPokemon(plan.ally), pokeAPI.getMove(plan.move)]);
    return { data, move: toEquippedMove(move) };
  } catch (err) {
    console.warn('[storyCrash] 난입 동료를 불러오지 못했습니다:', err);
    return null;
  }
}

/** 지금 보스에게 닿는 칸 가운데 앞길을 가장 많이 덮는 빈칸(닿는 칸이 없으면 앞길만 본다). 배치 규칙(길·장애물·입출구·일직선 셋 금지·알바 칸)은 손으로 놓을 때와 같다. */
function crashTile(boss: Enemy | undefined): { x: number; y: number } | null {
  const { currentMap, towers } = useGameStore.getState();
  const map = getMapById(currentMap);
  if (!map) return null;
  const occ = new Set(towers.map(t => `${Math.floor(t.position.x / T)}-${Math.floor(t.position.y / T)}`));
  const fac = getFacilityTiles(map), work = new Set([...fac.shopTiles, ...fac.contestTiles].map(t => `${t.x}-${t.y}`));
  const run = (x: number, y: number, dx: number, dy: number) => { let n = 0; while (occ.has(`${x + dx * (n + 1)}-${y + dy * (n + 1)}`)) n++; return n; };
  const line = (x: number, y: number) => run(x, y, 1, 0) + run(x, y, -1, 0) >= 2 || run(x, y, 0, 1) + run(x, y, 0, -1) >= 2;
  const ahead: { x: number; y: number }[] = [];
  const way = boss ? [boss.position, ...boss.path.slice(boss.pathIndex + 1)] : map.paths[0];
  for (let i = 1; i < way.length; i++) {
    const n = Math.max(1, Math.round(Math.hypot(way[i].x - way[i - 1].x, way[i].y - way[i - 1].y) / 32));
    for (let k = 0; k < n; k++) ahead.push({ x: way[i - 1].x + (way[i].x - way[i - 1].x) * k / n, y: way[i - 1].y + (way[i].y - way[i - 1].y) * k / n });
  }
  let best: { x: number; y: number } | null = null, score = -1;
  for (const t of getBuildableTiles(map)) {
    if (occ.has(`${t.x}-${t.y}`) || work.has(`${t.x}-${t.y}`) || line(t.x, t.y)) continue;
    const c = { x: t.x * T + T / 2, y: t.y * T + T / 2 };
    const near = (p: { x: number; y: number }) => Math.hypot(p.x - c.x, p.y - c.y) <= 3 * T;
    const s = ahead.filter(near).length + (boss && near(boss.position) ? 1e4 : 0); // 붙잡힌 보스를 바로 때려야 난입한 보람이 있다
    if (s > score) { score = s; best = c; }
  }
  return best;
}

/**
 * 장면이 끝난 뒤의 효과. 적을 붙잡고, 동료를 팀 평균 레벨로 세운다(값은 받지 않는다).
 * 마지막 웨이브라 여섯 자리가 찼어도 일곱 번째로 선다 — 저장은 웨이브 사이에만 하므로 남지 않는다.
 */
export function applyCrash(chapter: number, ally: CrashAlly | null): void {
  const plan = PLANS[chapter];
  if (!plan) return;
  const st = useGameStore.getState();
  const boss = st.enemies.find(e => e.isBoss);
  for (const e of st.enemies) {
    if (plan.effect !== 'all' && !e.isBoss) continue;
    st.updateEnemy(e.id, {
      stall: plan.effect === 'blind' ? undefined : CRASH_SECONDS,
      statusEffect: { type: 'confusion', duration: CRASH_SECONDS },
    });
  }

  const mine = st.towers.find(t => (t.basePokemonId ?? t.pokemonId) === plan.base);
  if (mine) {
    st.updateTower(mine.id, { isFainted: false, currentHp: mine.maxHp });
    if (boss) combatFx.cast(mine.id, mine.position, boss.position, mine.types[0], 'special');
  } else if (ally) {
    const at = crashTile(boss);
    const p = ally.data;
    const level = Math.max(MIN_LEVEL, Math.round(st.towers.reduce((s, t) => s + t.level, 0) / Math.max(1, st.towers.length)));
    const g = growStatsToLevel(p.stats, level);
    if (at) {
      st.addTower({
        id: `tower-crash-${plan.ally}`, pokemonId: p.id, basePokemonId: plan.base, name: p.name, displayName: p.displayName,
        level, experience: 0, currentHp: g.hp, maxHp: g.hp, baseAttack: g.attack, attack: g.attack, defense: g.defense,
        specialAttack: g.specialAttack, specialDefense: g.specialDefense, speed: g.speed,
        types: p.types, position: at, equippedMoves: [ally.move], rejectedMoves: [], isFainted: false, sprite: p.sprite, range: 3,
        sellValue: Math.floor(computePokemonCost(statTotalOf(p)) * 0.5), kills: 0, damageDealt: 0,
        ability: pickRandomAbility(p), targetEnemyId: null,
      });
      if (boss) combatFx.cast(`tower-crash-${plan.ally}`, at, boss.position, ally.move.type, 'special');
    }
  }
  if (boss) {
    combatFx.impact(boss.position, ally?.move.type ?? 'psychic', 'special', { scale: 1.6 });
    combatFx.shake(6, undefined, true);
  }
}
