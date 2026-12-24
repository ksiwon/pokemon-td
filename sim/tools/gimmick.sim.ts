// sim/tools/gimmick.sim.ts
// 기믹을 다 갖춘 이상적인 팀을 직접 세워 "이 웨이브를 목숨 몇 개로 넘기는가"를 잰다.
// 봇 사다리(sim:single)는 전문가 맵에서 6웨이브쯤 죽어 후반을 한 번도 못 본다 — 그 뒤가 사람에게 가능한지는
// 완성된 팀을 웨이브마다 새로 놓아 봐야 안다. 판 전체가 아니라 한 웨이브짜리 측정이라, 골드로 그 팀을 만들 수 있는지는 답하지 않는다.
//
// 실행: SIM_GIMMICK=ablate|mult|maps|best|gim|savvy|story|early npx vitest run --config vitest.sim.config.ts sim/tools/gimmick.sim.ts
//   ablate — 전문가 맵에서 기믹을 하나씩 켜기 · 다 켜고 하나씩 빼기
//   mult   — 다 켠 팀으로 전문가 배율을 내려 보기
//   maps   — 다 켠 팀으로 맵 비교
//   best   — 후반에 더 강한 팀(타입·세대 겹침)과 골드를 줬을 때 · gim — 여러 맵에서 기믹 빼기 · story — 스토리 8챕터를 봇으로
//   savvy  — 규칙을 다 아는 플레이어가 실제 뽑기·골드로 끝까지(SIM_G_NOBOOM=1 이면 자폭·대폭발 금지)
//   early  — 실제 경제로 도는 봇이 배율·시작 골드에 따라 몇 웨이브까지 가는가
//   SIM_G_SEEDS(기본 6) · SIM_G_WAVES(기본 5,10,15,20,30,40,50) · SIM_G_OUT(결과 JSON 경로)

import { describe, it, vi } from 'vitest';
import * as fs from 'fs';
import { useGameStore } from '../../src/store/gameStore';
import { GameManager } from '../../src/game/GameManager';
import { WaveSystem, STORY_CHAPTER_MULTIPLIERS } from '../../src/game/WaveSystem';
import { rng, setRngSource, mulberry32 } from '../../src/utils/rng';
import { getMapById, activeTeraTiles } from '../../src/data/maps';
import { AEGIS_STORY_CHAPTERS } from '../../src/data/storyChapters';
import { setBalanceOverrides, BalanceOverrides } from '../../src/game/balanceOverrides';
import { humanPolicy, legalPlacementTiles, knobsForSkill, drawCandidates, purchaseAndPlace, Candidate } from '../../src/ai/brain/policy';
import { EVOLUTION_CHAINS } from '../../src/data/evolution';
import { pokeAPI } from '../../src/api/pokeapi';
import { mapAbilityToGameEffect } from '../../src/utils/abilities';
import { growStatsToLevel } from '../../src/game/towerFactory';
import { equipBestMoveForLevel } from '../support/teamBuilder';
import { runOneWave, runSingleGame, flushAsync } from '../single/runner';
import { PERSONAS } from '../single/botPolicies';

const EXP = process.env.SIM_GIMMICK;
const SEEDS = Number(process.env.SIM_G_SEEDS ?? 6);
const WAVES = (process.env.SIM_G_WAVES ?? '5,10,15,20,30,40,50').split(',').map(Number);
const T = 64;

// ── 구조 실험(시뮬 안에서만 바꾼다) ─────────────────────────────────────────
// SIM_G_BATCH=n : 갈래가 여럿인 맵에서 0.8초마다 n마리씩만 나온다(기본은 갈래 수만큼 동시에). 총 마릿수는 같다.
// SIM_G_GATES=a,b : a웨이브 전에는 두 방향, b웨이브 전에는 세 방향만 열린다(전문가 맵).
const BATCH = Number(process.env.SIM_G_BATCH ?? 0), GATES = (process.env.SIM_G_GATES ?? '').split(',').filter(Boolean).map(Number);
if (EXP && (BATCH || GATES.length)) {
  const start = WaveSystem.prototype.startWave;
  WaveSystem.prototype.startWave = function (this: any, wave: number) {
    start.call(this, wave);
    const map = getMapById(useGameStore.getState().currentMap); if (map?.id !== 'extreme_central') return;
    const open = GATES.length ? (wave < GATES[0] ? 2 : wave < (GATES[1] ?? 0) ? 3 : 4) : map.paths.length, per = Math.min(open, BATCH || open);
    let i = 0, last = 0;
    for (const it of this.schedule) {
      if (it.kind === 'enemy') { it.path = map.paths[i % open]; last = it.at = Math.floor(i / per) * 800; i++; }
      else if (it.kind === 'boss') last = it.at = last + 2800; else it.at = last + 500;
    }
  };
}

// SIM_G_RANGE=6-10:150-340 : 그 웨이브 구간의 적 종족값 범위만 바꿔 본다(스토리 제외).
const RANGE = (process.env.SIM_G_RANGE ?? '').match(/^(\d+)-(\d+):(\d+)-(\d+)$/)?.slice(1).map(Number);
if (EXP && RANGE) {
  const orig = (WaveSystem.prototype as any).getEnemyPokemonId;
  (WaveSystem.prototype as any).getEnemyPokemonId = function (w: number) { return w >= RANGE[0] && w <= RANGE[1] ? pokeAPI.getEnemyPokemonIdByStatRange(RANGE[2], RANGE[3]) : orig.call(this, w); };
}

interface Gim { synergy: boolean; tera: boolean; items: boolean; mega: boolean; care: boolean; stack?: boolean; opt?: number; gold?: number }
const NONE: Gim = { synergy: false, tera: false, items: false, mega: false, care: false };
// SIM_G_OPT=545 : 25웨이브부터 종족값 그 이하의 '빠른 광역' 여섯으로 갈아탄 팀 · SIM_G_TEAM=fire : 맵과 상관없이 같은 팀(맵끼리 비교할 때)
const ALL: Gim = { synergy: true, tera: true, items: true, mega: true, care: true, ...(process.env.SIM_G_OPT ? { opt: Number(process.env.SIM_G_OPT) } : {}) };

/** 새는 적이 없을 때 그 웨이브를 시작하는 레벨(킬 XP 10 · 보스 50 · 레벨당 100). */
const levelAt = (w: number) => { let xp = 0; for (let i = 1; i < w; i++) xp += Math.floor(5 + i * 1.5) * 10 + (i % 3 ? 0 : 50); return Math.min(100, 1 + Math.floor(xp / 100)); };

// 맵의 테라 타입 6마리. [기본형, 1차 진화(레벨), 2차 진화(레벨), 메가·거다이]
type Line = [number, [number, number]?, [number, number]?, number?];
const TEAMS: Record<string, Line[]> = {
  fighting: [[447, [448, 25], undefined, 10059], [214, undefined, undefined, 10047], [255, [256, 16], [257, 36], 10050], [66, [67, 28], [68, 40], 10201], [390, [391, 14], [392, 36]], [532, [533, 25], [534, 40]]],
  fire: [[4, [5, 16], [6, 36], 10035], [255, [256, 16], [257, 36], 10050], [390, [391, 14], [392, 36]], [58, [59, 30]], [155, [156, 14], [157, 36]], [240, [126, 30], [467, 45]]],
  water: [[7, [8, 16], [9, 36], 10036], [129, [130, 20], undefined, 10041], [258, [259, 16], [260, 36], 10064], [131, undefined, undefined, 10204], [158, [159, 18], [160, 30]], [393, [394, 16], [395, 36]]],
  electric: [[25, [26, 25]], [179, [180, 15], [181, 30], 10045], [309, [310, 26], undefined, 10055], [239, [125, 30], [466, 45]], [403, [404, 15], [405, 30]], [81, [82, 30], [462, 45]]],
  ground: [[443, [444, 24], [445, 48], 10058], [258, [259, 16], [260, 36], 10064], [328, [329, 35], [330, 45]], [111, [112, 42], [464, 55]], [551, [552, 29], [553, 40]], [529, [530, 31]]],
};
/** 타입 6각과 세대 6각을 겹친 여섯(×1.3 두 번) — 후반에 팔고 새로 사서 맞추는, 시뮬이 아는 가장 강한 구성. */
const STACKED: Record<string, Line[]> = {
  fighting: [[638], [639], [640], [647], [534], [620]], fire: [[6, undefined, undefined, 10035], [59], [38], [78], [136], [146]], water: [[9, undefined, undefined, 10036], [130, undefined, undefined, 10041], [131], [121], [134], [55]],
  electric: [[26], [101], [125], [135], [145], [82]], ground: [[28], [51], [34], [31], [112], [76]],
};
const teamOf = (mapId: string) => process.env.SIM_G_TEAM ?? (getMapById(mapId)?.teraTiles ?? []).map(t => t.type).find(t => TEAMS[t]) ?? 'fighting';

/** 길을 가장 오래 때리는 칸부터 여섯 — near: 바짝, far: 적 사거리(160px) 밖을 먼저. */
function spots(mapId: string, wave: number, tera: boolean, far: boolean) {
  const map = getMapById(mapId)!, pts = map.paths.map(p => { const o: { x: number; y: number }[] = []; for (let i = 0; i < p.length - 1; i++) { const a = p[i], b = p[i + 1], n = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 16); for (let k = 0; k < n; k++) o.push({ x: a.x + (b.x - a.x) * k / n, y: a.y + (b.y - a.y) * k / n }); } return o; });
  const out: { x: number; y: number }[] = tera ? activeTeraTiles(map, wave, true).map(t => ({ x: t.x, y: t.y })) : [];
  const acc = pts.map(() => 0);
  const cover = (q: { x: number; y: number }) => pts.map(p => p.filter(s => Math.hypot(s.x - (q.x * T + 32), s.y - (q.y * T + 32)) <= 192).length);
  const dist = (q: { x: number; y: number }) => Math.min(...pts.flat().map(s => Math.hypot(s.x - (q.x * T + 32), s.y - (q.y * T + 32))));
  out.forEach(q => cover(q).forEach((c, i) => { acc[i] += c; }));
  while (out.length < 6) {
    const legal = legalPlacementTiles(mapId, out.map((q, i) => ({ id: `${i}`, position: { x: q.x * T + 32, y: q.y * T + 32 } })) as any);
    let best = legal[0], bv = -Infinity;
    for (const q of legal) { const c = cover(q); const v = c.reduce((s, n, i) => s + n * (acc[i] === Math.min(...acc) ? 1.5 : 1), 0) - (far && dist(q) <= 160 ? 40 : 0); if (v > bv) { bv = v; best = q; } }
    out.push(best); cover(best).forEach((c, i) => { acc[i] += c; });
  }
  return out.slice(0, 6);
}

const megaCount = (w: number) => (w < 12 ? 0 : w < 20 ? 1 : w < 30 ? 2 : 3); // 웨이브당 10%×대상 수 — 30웨이브면 셋쯤 모인다
const itemOf = (w: number, phys: boolean) => (w < 22 ? undefined : w < 27 ? (phys ? 'muscle-band' : 'wise-glasses') : 'life-orb'); // 알바 12웨이브 시작 → 10·15웨이브 근무

async function place(mapId: string, wave: number, g: Gim, far: boolean, lvAdd = 0) {
  const s = () => useGameStore.getState(), L = Math.min(100, levelAt(wave) + lvAdd), tiles = spots(mapId, wave, g.tera, far);
  let megas = g.mega ? megaCount(wave) : 0;
  for (const [i, line] of (g.opt && wave >= 25 ? await optTeam(g.opt, 100) : (g.stack && wave >= 25 ? STACKED : TEAMS)[teamOf(mapId)]).entries()) {
    let id = line[0]; if (line[1] && L >= line[1][1]) id = line[1][0]; if (line[2] && L >= line[2][1]) id = line[2][0];
    const moveOf = await pokeAPI.getPokemon(id);
    const move = await bestMove(moveOf, L, process.env.SIM_G_MOVE !== 'power');
    const last = !((line[1] && L < line[1][1]) || (line[2] && L < line[2][1]));
    if (megas > 0 && last && line[3]) { id = line[3]; megas--; }
    const p = await pokeAPI.getPokemon(id), st = growStatsToLevel(p.stats, L), q = tiles[i];
    s().addTower({
      id: `g-${i}`, pokemonId: id, basePokemonId: id, name: p.name, displayName: p.displayName, level: L, experience: 0,
      currentHp: st.hp, maxHp: st.hp, baseAttack: st.attack, attack: st.attack, defense: st.defense, specialAttack: st.specialAttack, specialDefense: st.specialDefense, speed: st.speed,
      types: p.types, position: { x: q.x * T + 32, y: q.y * T + 32 }, equippedMoves: [move], rejectedMoves: [],
      ability: p.abilities?.[0] ? mapAbilityToGameEffect(p.abilities[0]) : undefined, sprite: p.sprite, range: 3, attackCooldown: 0, isFainted: false, kills: 0, damageDealt: 0, targetEnemyId: null,
      heldItem: g.items ? process.env.SIM_G_ITEM ?? itemOf(wave, st.attack >= st.specialAttack) : undefined,
    } as any);
  }
}

/** 기술의 실제 값: 위력 × 명중 × 맞는 수(광역은 셋으로 친다) × 자속. 위력만 보면 단일기를 골라 후반을 과소평가한다. */
const worth = (m: any, types: string[]) => (m.power ?? 0) * (m.accuracy ?? 100) / 100 * (m.isAOE ? 3 : 1) * (types.includes(m.type) ? 1.5 : 1);
async function bestMove(p: any, L: number, value: boolean) {
  const first = await equipBestMoveForLevel(p, L); if (!value) return first;
  const off = (m: any) => worth(m, p.types) * (m.damageClass === 'physical' ? p.stats.attack : p.stats.specialAttack);
  let best = first; for (let l = 2; l <= L; l++) for (const m of await pokeAPI.getLearnableMoves(p.id, l)) if (off(m) > off(best)) best = m;
  return best;
}
/** 도감 전체에서 빠르고 광역기가 있는 같은 타입 여섯 — maxBst 로 전설을 뺄 수 있다. */
const optCache = new Map<string, Line[]>();
async function optTeam(maxBst: number, L: number): Promise<Line[]> {
  const key = `${maxBst}`; if (optCache.has(key)) return optCache.get(key)!;
  const dex = JSON.parse(fs.readFileSync('sim/fixtures/stat-cache.json', 'utf8')) as { id: number; statTotal: number; types: string[] }[];
  const rows: { id: number; types: string[]; v: number }[] = [];
  for (const d of dex.filter(d => d.id <= 1025 && d.statTotal >= 440 && d.statTotal <= maxBst)) try {
    const p = await pokeAPI.getPokemon(d.id), m = await bestMove(p, L, true);
    const atk = m.damageClass === 'physical' ? p.stats.attack : p.stats.specialAttack;
    const bulk = Math.sqrt(p.stats.hp * (p.stats.defense + p.stats.specialDefense));
    rows.push({ id: d.id, types: p.types, v: atk * worth(m, p.types) / Math.max(0.2, 1 - p.stats.speed / 300) * Math.pow(bulk / 100, 0.5) });
  } catch { /* 캐시에 없는 종은 건너뛴다 */ }
  let team: number[] = [], bv = 0;
  for (const t of new Set(rows.flatMap(r => r.types))) { const six = rows.filter(r => r.types.includes(t)).sort((a, b) => b.v - a.v).slice(0, 6); const v = six.length < 6 ? 0 : six.reduce((a, r) => a + r.v, 0); if (v > bv) { bv = v; team = six.map(r => r.id); } }
  console.log(`[gim] 최적 팀(종족값 ≤${maxBst}):`, (await Promise.all(team.map(async id => { const p = await pokeAPI.getPokemon(id), m = await bestMove(p, L, true); return `${p.displayName}(${m.displayName ?? m.name}${m.isAOE ? '·광역' : ''})`; }))).join(' '));
  const lines = team.map(id => [id] as Line); optCache.set(key, lines); return lines;
}

// ── 규칙을 다 아는 플레이어 ────────────────────────────────────────────────
// 실제 뽑기(20G·3마리)·실제 가격·실제 경험치로 논다. 봇과 다른 점은 '무엇이 센가'를 안다는 것 하나 —
// 그 레벨까지 진화하고 배운 최선의 기술로 (공격력 × 기술값 ÷ 공격 간격 × 내구의 제곱근)을 계산해 고른다.
const NO_BOOM = !!process.env.SIM_G_NOBOOM; // 1이면 자폭·대폭발을 안 쓴다
const boom = (m: any) => /explosion|self-destruct/.test(m?.name ?? '') || /대폭발|자폭/.test(m?.displayName ?? '');
const lvCache = new Map<string, number>();
async function valueAt(id: number, L: number): Promise<number> {
  for (let k = 0; k < 2; k++) { const c = EVOLUTION_CHAINS.find(c => c.from === id && !c.item && c.level && c.level <= L); if (c) id = c.to; }
  const key = `${id}@${L}`; const hit = lvCache.get(key); if (hit !== undefined) return hit;
  let v = 1; try {
    const p = await pokeAPI.getPokemon(id), first = await equipBestMoveForLevel(p, 1); let best = 0;
    const val = (m: any) => (NO_BOOM && boom(m)) ? 0 : worth({ ...m, power: Math.max(m.power ?? 0, 1) }, p.types) * (m.damageClass === 'physical' ? p.stats.attack : p.stats.specialAttack);
    best = val(first); for (let l = 2; l <= L; l++) for (const m of await pokeAPI.getLearnableMoves(id, l)) best = Math.max(best, val(m));
    v = best / Math.max(0.2, 1 - p.stats.speed / 300) * Math.sqrt(Math.sqrt(p.stats.hp * p.stats.defense) / 100);
  } catch { /* 캐시에 없는 종 */ }
  lvCache.set(key, v); return v;
}
/** 지금(L+3)과 앞으로(L+15, L+40)를 섞은 점수. 초반일수록 '지금'이 무겁다. */
async function score(c: Candidate, L: number): Promise<number> {
  const id = c.data.id, w = L < 12 ? [0.55, 0.3, 0.15] : L < 40 ? [0.3, 0.4, 0.3] : [0.2, 0.3, 0.5], at = [L + 3, L + 15, L + 40].map(x => Math.min(100, x));
  let v = 0; for (let i = 0; i < 3; i++) v += w[i] * Math.log(await valueAt(id, at[i]));
  return v;
}
interface Plan { entries: number; swap: number; saveTo: number; first?: number; early?: number; swapFrom?: number; gold?: number; knobs?: object }
/** 스토리: 지금까지의 챕터 풀에서, 아직 안 놓은 포켓몬만 뽑힌다(PokemonPicker 와 같은 규칙). */
let storyPool: number[] | null = null;
const poolLeft = () => storyPool?.filter(id => !useGameStore.getState().towers.some(t => (t.basePokemonId ?? t.pokemonId) === id)) ?? null;
function savvyPolicy(plan: Plan, seed: number) {
  const s = () => useGameStore.getState(); const seen: number[] = []; // 지금까지 본 점수 — 눈높이를 여기서 정한다
  const avgL = () => { const l = s().towers.map(t => t.level); return l.length ? l.reduce((a, b) => a + b, 0) / l.length : 1; };
  const bar = (q: number) => { const x = [...seen].sort((a, b) => a - b); return x.length < 6 ? -Infinity : x[Math.floor(x.length * q)]; };
  const pick = async (cap: number, q: number) => {
    if (poolLeft()?.length === 0 || !s().spendMoney(20)) return null;
    const cs = await drawCandidates(), sc = await Promise.all(cs.map(async c => ({ c, v: await score(c, avgL()) })));
    sc.forEach(x => seen.push(x.v)); const ok = sc.filter(x => x.c.cost <= cap).sort((a, b) => b.v - a.v)[0];
    return ok && ok.v >= bar(q) ? ok : null;
  };
  const buy = async (n: number, tries: number) => { let q = 0.8; for (let k = 0; k < tries && s().towers.length < n && s().money >= 125; k++) { const x = await pick(s().money, q); if (x) await purchaseAndPlace(x.c, knobsForSkill(1)); q -= 0.1; } };
  void seed;
  const trace = () => { if (process.env.SIM_G_TRACE) console.log(`[tr] w${s().wave + 1} ♥${s().lives} ${s().money}G  ` + s().towers.map(t => `${t.displayName}L${t.level}${t.isFainted ? '✝' : ''}(${t.equippedMoves[0]?.power}${t.equippedMoves[0]?.isAOE ? 'A' : ''} 속${t.speed} 체${t.maxHp} ${Math.floor(t.position.x / T)},${Math.floor(t.position.y / T)} 처치${t.kills})`).join(' ')); };
  const p = humanPolicy({
    name: 'savvy', knobsOverride: { rebuildEntries: 0, ...plan.knobs },
    opening: async () => { if (plan.gold) useGameStore.setState(x => ({ money: x.money + plan.gold! })); await buy(plan.first ?? 4, plan.entries); },
    candyReserve: () => s().wave < (plan.swapFrom ?? 0) ? plan.early ?? 150 : s().wave < 45 ? plan.saveTo : 150,
    extras: async () => {
      if (s().towers.length < 6) await buy(6, 3);
      // 갈아타기: 가장 약한 하나를 팔고 새로 사서 경험사탕으로 레벨을 맞춘다
      if (s().towers.length < 6 || s().wave > 46 || s().wave < (plan.swapFrom ?? 0)) return;
      for (let k = 0; k < plan.swap && s().money > 420 + avgL() * 12; k++) {
        const tw = await Promise.all(s().towers.map(async t => ({ t, v: Math.log(await valueAt(t.pokemonId, Math.min(100, Math.round(avgL()) + 3))) })));
        const worst = tw.sort((a, b) => a.v - b.v)[0], x = await pick(s().money - 250, 0.85);
        if (!x || Math.log(await valueAt(x.c.data.id, Math.min(100, Math.round(avgL()) + 3))) < worst.v + 0.35) continue;
        if (!s().sellTower(worst.t.id) || !(await purchaseAndPlace(x.c, knobsForSkill(1)))) return;
        const id = s().towers[s().towers.length - 1].id;
        for (let j = 0; j < 6; j++) { const me = s().towers.find(t => t.id === id)!, up = s().towers.filter(t => !t.isFainted && t.level > me.level).map(t => t.level).sort((a, b) => a - b)[0]; if (!up || s().money - up * 50 < 100 || !s().useItem('exp_candy', id)) break; }
      }
    },
  }, 1);
  const base = p.acceptMove.bind(p), pickM = p.pickBestMove!.bind(p);
  p.acceptMove = (t, m) => !(NO_BOOM && boom(m)) && base(t, m); p.pickBestMove = (t, ms) => pickM(t, NO_BOOM ? ms.filter(m => !boom(m)) : ms);
  const prep = p.prepare.bind(p); p.prepare = async () => { if (process.env.SIM_G_TRACE) console.log('[tr]   웨이브 끝: 기절 ' + s().towers.filter(t => t.isFainted).length); await prep(); trace(); };
  return p;
}

const realSyn = useGameStore.getState().updateActiveSynergies;
/** 한 웨이브를 목숨 9999로 치르고 잃은 목숨을 돌려준다. */
async function trial(mapId: string, wave: number, g: Gim, seed: number, far: boolean, o: BalanceOverrides, lvAdd: number) {
  setRngSource(mulberry32(seed)); setBalanceOverrides(o); vi.useFakeTimers({ now: 1_760_000_000_000 });
  try {
    const s = () => useGameStore.getState();
    s().reset(); await vi.advanceTimersByTimeAsync(1); await flushAsync();
    GameManager.getInstance().resetState(); WaveSystem.getInstance().cancelPendingSpawns(); s().setMap(mapId);
    const gold = !g.care ? 0 : g.gold ?? Math.floor(5 + wave * 1.5) * 12 * 2; // 두 웨이브치 수입을 물약·부활에 쓴다
    useGameStore.setState({ wave: wave - 1, lives: 9999, money: gold, gameSpeed: 1, isPaused: false, updateActiveSynergies: g.synergy ? realSyn : () => useGameStore.setState({ activeSynergies: [] }) });
    await place(mapId, wave, g, far, lvAdd);
    s().updateActiveSynergies();
    const policy = humanPolicy({ name: 'gimmick', knobsOverride: { candyDuringWave: false } }, 1);
    const r = await runOneWave({ policy: { ...policy, acceptMove: () => false }, noCare: !g.care, stepSec: 0.1, maxSimSecPerWave: 400 } as any);
    return { lost: 9999 - s().lives, ended: r.ended, alive: s().towers.filter(t => !t.isFainted).length };
  } finally { WaveSystem.getInstance().cancelPendingSpawns(); vi.useRealTimers(); setRngSource(null); setBalanceOverrides({}); useGameStore.setState({ updateActiveSynergies: realSyn }); }
}
/** 두 배치(바짝·물러서기) 중 나은 쪽 — 사람은 웨이브를 보고 고른다. */
async function cell(mapId: string, wave: number, g: Gim, o: BalanceOverrides = {}, lvAdd = 0) {
  let best = Infinity;
  for (const far of [false, true]) { let sum = 0; for (let k = 0; k < SEEDS; k++) sum += (await trial(mapId, wave, g, 900_000 + k * 7919, far, o, lvAdd)).lost; best = Math.min(best, sum / SEEDS); }
  return +best.toFixed(1);
}

describe.skipIf(!EXP)(`기믹 총동원 측정 [${EXP}]`, () => {
  it('표', async () => {
    void knobsForSkill;
    const X = 'extreme_central', rows: Record<string, unknown>[] = [];
    const line = async (name: string, mapId: string, g: Gim, o: BalanceOverrides = {}, lvAdd = 0) => {
      const v: Record<string, number> = {}; for (const w of WAVES) v[w] = await cell(mapId, w, g, o, lvAdd);
      rows.push({ name, ...v }); console.log(`[gim] ${name.padEnd(26)} ${WAVES.map(w => `w${w}:${v[w]}`).join('  ')}`);
    };
    if (EXP === 'best') for (const m of (process.env.SIM_G_MAPS ?? X).split(',')) { await line(`${m} 기본`, m, ALL); await line(`${m} 겹침`, m, { ...ALL, stack: true }); await line(`${m} 빠른 광역`, m, { ...ALL, opt: 545 }); await line(`${m} 빠른 광역+전설`, m, { ...ALL, opt: 720 }); }
    if (EXP === 'gim') for (const m of (process.env.SIM_G_MAPS ?? X).split(',')) { await line(`${m} 전부`, m, ALL); for (const k of ['synergy', 'tera', 'items', 'mega', 'care'] as (keyof Gim)[]) await line(`${m} −${k}`, m, { ...ALL, [k]: false }); await line(`${m} 없음`, m, NONE); }
    if (EXP === 'savvy') for (const m of (process.env.SIM_G_MAPS ?? X).split(',')) for (const mult of (process.env.SIM_G_MULTS ?? '0').split(',').map(Number)) {
      for (const [pi, plan] of (JSON.parse(process.env.SIM_G_PLAN ?? '[{"entries":8,"swap":4,"saveTo":600}]') as Plan[]).entries()) {
      const map = getMapById(m)!, rs: { w: number; lives: number; team: string; leaks: number[] }[] = [];
      for (let k = 0; k < SEEDS; k++) {
        if (mult) setBalanceOverrides({ difficultyMult: { [map.difficulty]: mult } });
        const r = await runSingleGame({ seed: 300_000 + k * 7919, policy: savvyPolicy(plan, k), mapId: m, difficulty: map.difficulty, maxWaves: 50 }); setBalanceOverrides({});
        const leaks = [0, 0, 0, 0, 0]; r.waveRecords.forEach(x => { leaks[Math.min(4, Math.floor((x.wave - 1) / 10))] += x.livesLost; });
        rs.push({ w: r.wavesCleared, lives: r.livesLeft, leaks, team: r.finalTeam.map(t => `${t.name}${t.level}`).join('·') });
      }
      const ws = rs.map(r => r.w).sort((a, b) => a - b), n = ws.length, clear = rs.filter(r => r.w >= 50);
      rows.push({ map: m, mult, plan, n, clear: clear.length, p50: ws[n >> 1], waves: ws });
      console.log(`[gim] 아는 플레이어 #${pi} ${m.padEnd(24)}${mult || ''} 클리어 ${clear.length}/${n}  p25 ${ws[n >> 2]} p50 ${ws[n >> 1]} p75 ${ws[Math.floor(n * 0.75)]} 최고 ${ws[n - 1]}  12웨이브 통과 ${ws.filter(w => w >= 12).length}  구간손실 ${[0, 1, 2, 3, 4].map(i => (rs.reduce((a, r) => a + r.leaks[i], 0) / n).toFixed(0)).join('/')}`);
      const top = [...rs].sort((a, b) => b.w - a.w || b.lives - a.lives)[0]; console.log(`[gim]    최고 판 팀: ${top.team}`);
    } }
    // SIM_G_CHMULT=0.5,0.4 : 스토리 장별 배율을 그 값으로 바꿔 가며 잰다(없으면 지금 값)
    if (EXP === 'story') for (const cm of (process.env.SIM_G_CHMULT ?? '0').split(',').map(Number)) for (const c of AEGIS_STORY_CHAPTERS.filter(c => !process.env.SIM_G_CH || process.env.SIM_G_CH.split(',').includes(`${c.chapterNumber}`))) {
      if (cm) STORY_CHAPTER_MULTIPLIERS[c.chapterNumber] = { hp: cm, attack: cm, reward: 1.0 };
      const rs: { w: number; win: boolean; lives: number }[] = [], realDraw = pokeAPI.getRandomPokemonIdWithRarity;
      storyPool = AEGIS_STORY_CHAPTERS.filter(x => x.chapterNumber <= c.chapterNumber).flatMap(x => x.heroPool);
      (pokeAPI as any).getRandomPokemonIdWithRarity = async () => { const l = poolLeft()!; return (l.length ? l : storyPool!)[Math.floor(rng() * (l.length || storyPool!.length))]; };
      for (let k = 0; k < SEEDS; k++) {
        const p = savvyPolicy({ entries: 8, swap: 0, saveTo: 150, early: 40, knobs: { useAlba: false } }, k), prep = p.prepare.bind(p); let first = true;
        p.prepare = async () => { if (first) { first = false; useGameStore.setState({ storyChapterNumber: c.chapterNumber, storyTotalWaves: c.totalWaves, storyEnemyTypes: c.enemyTypes }); } await prep(); };
        const r = await runSingleGame({ seed: 100_000 + k * 7919, policy: p, mapId: c.mapId, difficulty: getMapById(c.mapId)!.difficulty, maxWaves: c.totalWaves });
        rs.push({ w: r.wavesCleared, win: r.victory, lives: r.livesLeft });
      }
      (pokeAPI as any).getRandomPokemonIdWithRarity = realDraw; storyPool = null;
      const ws = rs.map(r => r.w).sort((a, b) => a - b), n = ws.length;
      console.log(`[gim] 스토리 ${c.chapterNumber}장 ${c.mapId.padEnd(24)} ×${STORY_CHAPTER_MULTIPLIERS[c.chapterNumber].hp} 클리어 ${rs.filter(r => r.win).length}/${n}  p25 ${ws[n >> 2]} p50 ${ws[n >> 1]} 최고 ${ws[n - 1]}`);
    }
    if (EXP === 'ablate') {
      console.log('[gim] 레벨', WAVES.map(w => `w${w}:${levelAt(w)}`).join(' '));
      await line('기믹 없음', X, NONE);
      for (const k of Object.keys(NONE) as (keyof Gim)[]) await line(`+${k}만`, X, { ...NONE, [k]: true });
      await line('전부', X, ALL);
      for (const k of Object.keys(NONE) as (keyof Gim)[]) await line(`전부 −${k}`, X, { ...ALL, [k]: false });
    }
    if (EXP === 'mult') for (const m of (process.env.SIM_G_MULTS ?? '1,0.85,0.7,0.6,0.5,0.4').split(',').map(Number)) await line(`전문가 배율 ${m}`, X, ALL, { difficultyMult: { expert: m } });
    if (EXP === 'maps') for (const m of (process.env.SIM_G_MAPS ?? 'easiest_straight,easy_loop,extreme_aggro_shortcut,medium_multi_s,medium_merge,hard_straight_wide,hard_dual_path,extreme_central').split(',')) await line(m, m, ALL);
    if (EXP === 'early') {
      for (const m of (process.env.SIM_G_MULTS ?? '1,0.85,0.7,0.55,0.4').split(',').map(Number)) for (const gold of (process.env.SIM_G_GOLD ?? '0,300,700').split(',').map(Number)) {
        const waves: number[] = [];
        for (const pn of ['holdout', 'reroller', 'worker', 'tera']) for (let k = 0; k < SEEDS; k++) {
          const p = PERSONAS[pn](), prep = p.prepare.bind(p); let first = true;
          p.prepare = async () => { if (first) { first = false; useGameStore.setState(s => ({ money: s.money + gold })); } await prep(); };
          setBalanceOverrides({ difficultyMult: { expert: m } });
          const r = await runSingleGame({ seed: 100_000 + k * 7919, policy: p, mapId: X, difficulty: 'expert', maxWaves: 50 }); setBalanceOverrides({});
          waves.push(r.wavesCleared);
        }
        waves.sort((a, b) => a - b); const n = waves.length;
        rows.push({ mult: m, gold, n, p50: waves[n >> 1], best: waves[n - 1], clear: waves.filter(w => w >= 50).length / n, waves });
        console.log(`[gim] early ×${m} +${gold}G  p50 ${waves[n >> 1]}  최고 ${waves[n - 1]}  클리어 ${waves.filter(w => w >= 50).length}/${n}`);
      }
    }
    if (process.env.SIM_G_OUT) fs.writeFileSync(process.env.SIM_G_OUT, JSON.stringify(rows, null, 1));
  });
});
