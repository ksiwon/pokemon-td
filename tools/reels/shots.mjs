// Shot list for the Pokemon Aegis promo, cues A–H of docs/promo/REELS-PLAN.md (the 2026-12-06 re-plan).
// Each shot: id, cue (prep-sheet folder), dur (s), `setup(api)` in real time before the page clock locks, `pre(api)` right after the lock
// (fast skips), `frame(api, t, f)` every captured frame, `events` [{ at, run(api) }] and `cursor` [{ at, to, dur, click, hold, fresh, from }]
// on game time while capturing. `h` / `w` / `v` override any field for 16:9 / 16:9w / 9:16 (view = viewport css px, clip = captured css rect).
// `quiet`: queued level-up move prompts never cover the board.
//
// Geometry: every shot runs in a real 1920×1080 viewport (dsf 1). The 960×640 board is drawn at 1200×800 css px from (360, 143); one tile
// is 80 css px. Trial stills: node tools/reels/capture.mjs <id…> --stills=0.5,1.5  (→ shots/reels/prep/<cue>/).
//
// What the 2026-12-06 prep found (details in docs/promo/PREP.md): the game is a top-down 2D pixel tower defence — there is no village,
// house or door to show; the "people are gone" story is told by the story mode's text scenes (dim map, one speaker, typed line), so cue A
// is built from those. Boards hold at most 6 Pokémon (GameCanvas) — the roll-call therefore puts the 12 one after another on one tile.

const FIELD = { x: 360, y: 143, w: 1200, h: 800 };
/** 16:9 crop of the board (full width, 675 of 800 css px tall), y = top offset in board css px */
const fieldH = (y = 62) => ({ x: FIELD.x, y: FIELD.y + y, w: 1200, h: 675 });
/** 9:16 window of the wide capture is cut in assemble.mjs (layout 'crop'); these are for the old 9:16 re-shoot only */
const BEAT = 60 / 103.99; // 0.577 s — the song's beat (shots/reels/music/aegis-open.wav)

/** level every tower up by `n` levels the game's own way (stat growth), then drop the queued move / evolution prompts */
const levelAll = (api, n, keep = {}) => api.store((s, S, a) => {
  for (const t of s.towers) S.store().addXpToTower(t.id, 100 * a.n);
  S.set({ ...(a.keep.skill ? {} : { skillChoiceQueue: [] }), ...(a.keep.evo ? {} : { evolutionConfirmQueue: [] }) });
  return S.towers().map((t) => `${t.name}${t.lv}`).join(' ');
}, { n, keep });
const setWave = (api, wave, money = 3000) => api.store((s, S, a) => { S.set({ wave: a.wave, money: a.money }); return a.wave; }, { wave, money });
const startWave = (api) => api.click('웨이브 시작', { after: 300 });
const enemies = (n) => `(() => (window.__stage?.store().enemies.length ?? 0) >= ${n})()`;
const bossOn = `(() => !!window.__stage?.store().enemies.some((e) => e.isBoss))()`;
const placeAll = async (api, team, spots) => { for (let i = 0; i < team.length; i++) await api.place(team[i], ...spots[i]); };
/** remaining walking distance (css px at 64/tile) of the first boss to the objective, as an in-page expression */
const bossLeft = `(() => { const b = window.__stage?.store().enemies.find((e) => e.isBoss); if (!b) return 1e9; const p = b.path; let d = Math.hypot(b.position.x - p[b.pathIndex].x, b.position.y - p[b.pathIndex].y); for (let i = b.pathIndex; i < p.length - 1; i++) d += Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y); return d; })()`;

/** a wave in progress on `map`: team placed, levelled, wave set, the wave started, then skipped until the board is busy */
const battle = ({ map, team, spots, wave, lv = 30, busy = 12, after = 1.5, evolve = null }) => ({
  quiet: true,
  async setup(api) {
    await api.boot();
    await api.single(map);
    await placeAll(api, team, spots);
    if (evolve) console.log(`  ${api.shot.id} evolved`, await api.store(async (s, S, a) => { for (const [from, to] of a.pairs) { const t = S.store().towers.find((x) => x.pokemonId === from); if (t) await S.store().evolvePokemon(t.id, undefined, to); } return S.towers().map((t) => t.name).join(' '); }, { pairs: evolve }));
    console.log(`  ${api.shot.id} towers`, await levelAll(api, lv));
    await setWave(api, wave);
    await startWave(api);
  },
  async pre(api) { await api.skipUntil(enemies(busy), 60); await api.skip(after); },
});

const MAPS = {
  grass: { map: '초보자의 좁은 길', spots: [[4, 2], [7, 2], [10, 2], [4, 7], [7, 7], [10, 7]] },
  central: { map: '중앙 제단', spots: [[5, 3], [9, 3], [5, 5], [9, 5], [3, 3], [11, 5]] },
  desert: { map: '합류 지점', spots: [[4, 3], [6, 1], [9, 3], [9, 5], [5, 6], [11, 1]] },
  snow: { map: '분리된 설원', spots: [[4, 2], [7, 2], [10, 2], [4, 7], [7, 7], [10, 7]] },
  cave: { map: '구불구불 동굴', spots: [[4, 2], [7, 2], [10, 2], [5, 4], [8, 4], [11, 4]] },
  water: { map: '위험한 지름길', spots: [[2, 4], [2, 6], [11, 4], [11, 6], [5, 7], [8, 7]] },
  meadow: { map: '넓은 초원', spots: [[4, 2], [7, 2], [10, 2], [4, 6], [7, 6], [10, 6]] },
};
const TEAM = {
  story: [401, 214, 225, 127, 123, 6], //  귀뚤뚜기 · 헤라크로스 · 딜리버드 · 쁘사이저 · 스라크 · 리자몽 (the story's own cast)
  a: [6, 94, 448, 445, 658, 150],
  desert: [248, 445, 383, 157, 637, 330],
  snow: [131, 473, 460, 144, 9, 478],
  cave: [94, 197, 359, 609, 302, 491],
  water: [130, 382, 658, 260, 186, 25],
  boss: [6, 94, 448, 445, 658, 150],
};
/** the roll-call: twelve species over all nine generations (1·1·2·3·3·4·5·6·7·7·8·9) */
export const ROLL = [
  [6, 1], [94, 1], [248, 2], [257, 3], [384, 3], [448, 4], [635, 5], [658, 6], [724, 7], [778, 7], [887, 8], [1008, 9],
];

/** story mode, chapter 1: through the title screen to the end of dialogue line `line - 1`, typed (line `line` starts on game time) */
async function storyTo(api, line) {
  await api.boot();
  await api.click('스토리 모드', { after: 2500 });
  await api.click('눈을 떠보니 귀뚤뚜기', { after: 1000 });
  await api.click('▶ 시작하기', { exact: false, after: 7000 }); // images load, the 2.8 s title, then line 0 types
  for (let i = 0; i < line - 1; i++) { await api.page.keyboard.press('Space'); await api.sleep(260); await api.page.keyboard.press('Space'); await api.sleep(260); } // advance + finish typing
  await api.sleep(900);
}
const pressSpace = (api) => api.page.keyboard.press('Space');

export const SHOTS = [
  // ── A: the story's own opening — the dim map, one speaker, the line about the people who are gone ───────────────────────
  {
    id: 'a-clock', cue: 'A', dur: 3.6,
    // line 7: 「저 광장 시계 보세요. 4시 14분에 멈춰 있어요. 사람들이 사라진 바로 그 순간에.」
    async setup(api) { await storyTo(api, 7); },
    events: [{ at: 0.15, run: pressSpace }],
  },
  {
    id: 'a-dust', cue: 'A', dur: 3.6,
    // line 9: 「배지 케이스에 먼지가 손가락 한 마디야. 진짜 오래도 비어 있었네.」
    async setup(api) { await storyTo(api, 9); },
    events: [{ at: 0.15, run: pressSpace }],
  },
  {
    id: 'a-field', cue: 'A', dur: 3,
    // the chapter-1 board before anyone stands on it (for comparison only — an empty lane is on the plan's "do not use" list)
    async setup(api) {
      await api.boot(); await api.click('스토리 모드', { after: 2500 }); await api.click('눈을 떠보니 귀뚤뚜기', { after: 1000 });
      await api.click('▶ 시작하기', { exact: false, after: 7000 }); await api.click('SKIP', { exact: false, after: 2500 });
      await api.page.getByText('웨이브 시작').first().waitFor({ timeout: 180000 });
    },
  },
  // ── B: the first wave — the story's cast holds the lane, the drop lands on the volley ────────────────────────────────────
  {
    id: 'b-first', cue: 'B', dur: 6, quiet: true,
    async setup(api) {
      await api.boot(); await api.click('스토리 모드', { after: 2500 }); await api.click('눈을 떠보니 귀뚤뚜기', { after: 1000 });
      await api.click('▶ 시작하기', { exact: false, after: 7000 }); await api.click('SKIP', { exact: false, after: 2500 });
      await api.page.getByText('웨이브 시작').first().waitFor({ timeout: 180000 });
      await api.stage();
      await placeAll(api, TEAM.story, MAPS.grass.spots);
      console.log('  b-first towers', await levelAll(api, 34));
      await setWave(api, 14);
      await startWave(api);
    },
    async pre(api) { await api.skipUntil(enemies(3), 60, 3); },
    h: { view: [1920, 1080] },
  },
  // ── C: the roll-call — 12 species, 9 generations, one tile, one beat each (hand = the cursor carrying the ghost sprite) ──
  (() => {
    const events = [], cursor = [];
    ROLL.forEach(([id], k) => {
      events.push({ at: k * BEAT, run: async (api) => { await api.store((s, S) => { for (const t of [...S.store().towers]) S.store().removeTower(t.id); }); await api.page.evaluate((i) => window.__stage.hold(i), id); } });
      cursor.push({ at: k * BEAT, fresh: true, from: [700, 560], to: (api) => api.tile(7, 2), dur: 0.3, click: true, hold: 60 });
    });
    return {
      id: 'c-roll', cue: 'C', dur: ROLL.length * BEAT + 0.1, quiet: true,
      async setup(api) { await api.boot(); await api.single(MAPS.grass.map); await api.page.evaluate((ids) => window.__stage.preload(ids), ROLL.map((r) => r[0])); await setWave(api, 8, 5000); },
      events, cursor, cursorFrom: [700, 560],
    };
  })(),
  // ── D: three turns — evolution, mega, gigantamax (each is a click → the new form) ────────────────────────────────────────
  {
    id: 'd-evo', cue: 'D1', dur: 3.2, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.snow.map);
      await placeAll(api, [5, 131, 473], [[7, 2], [4, 7], [10, 7]]);
      await setWave(api, 9);
      // Charmeleon at level 35: the modal offers Charizard
      await api.store((s, S) => { const t = S.store().towers.find((x) => x.pokemonId === 5); S.store().updateTower(t.id, { level: 35 }); S.store().addXpToTower(t.id, 100); S.set({ skillChoiceQueue: [] }); });
      await api.sleep(1500);
    },
    cursorFrom: [1100, 640],
    cursor: [{ at: 0.4, to: (api) => api.at('리자몽', { exact: false }), dur: 0.7, click: true, hold: 2500 }],
  },
  {
    id: 'd-mega', cue: 'D2', dur: 3.4, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.desert.map);
      await placeAll(api, [6, 248, 445, 157], [[4, 3], [9, 3], [9, 5], [6, 1]]);
      await levelAll(api, 28);
      await setWave(api, 12);
      await api.store((s, S) => { const ch = S.store().towers.find((t) => t.pokemonId === 6); S.store().setWaveEndItemPick([{ id: 'rare_candy', name: 'waveEnd.candyName', type: 'candy', cost: 0, effect: 'waveEnd.candyDesc' }, { id: 'mega_stone_charizardite-x', name: 'waveEnd.megaStoneName', type: 'mega-stone', cost: 0, effect: 'waveEnd.megaStoneEffect', i18nParams: { name: ch.displayName }, targetPokemonId: 6 }, { id: 'revive_shard', name: 'waveEnd.reviveName', type: 'revive', cost: 0, effect: 'waveEnd.reviveDesc' }]); });
      await api.sleep(1500);
    },
    cursorFrom: [1100, 700],
    cursor: [{ at: 0.5, to: (api) => api.at('메가스톤', { exact: false }), dur: 0.8, click: true, hold: 3000 }],
  },
  {
    id: 'd-gmax', cue: 'D3', dur: 3.4, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.central.map);
      await placeAll(api, [94, 445, 448, 658], [[5, 3], [9, 3], [5, 5], [9, 5]]);
      await levelAll(api, 28);
      await setWave(api, 15);
      await api.store((s, S) => { const g = S.store().towers.find((t) => t.pokemonId === 94); S.store().setWaveEndItemPick([{ id: 'rare_candy', name: 'waveEnd.candyName', type: 'candy', cost: 0, effect: 'waveEnd.candyDesc' }, { id: 'max_mushroom_94', name: 'waveEnd.maxMushroomName', type: 'max-mushroom', cost: 0, effect: 'waveEnd.maxMushroomEffect', i18nParams: { name: g.displayName }, targetPokemonId: 94 }, { id: 'revive_shard', name: 'waveEnd.reviveName', type: 'revive', cost: 0, effect: 'waveEnd.reviveDesc' }]); });
      await api.sleep(1500);
    },
    cursorFrom: [1100, 700],
    cursor: [{ at: 0.5, to: (api) => api.at('다이버섯', { exact: false }), dur: 0.8, click: true, hold: 3000 }],
  },
  // ── E: four maps, each at its busiest ─────────────────────────────────────────────────────────────────────────────────────
  { id: 'e-desert', cue: 'E1', dur: 2.4, ...battle({ ...MAPS.desert, team: TEAM.desert, wave: 24, lv: 36, busy: 22, after: 2 }), h: { clip: fieldH(62) } },
  { id: 'e-snow', cue: 'E2', dur: 2.4, ...battle({ ...MAPS.snow, team: TEAM.snow, wave: 24, lv: 36, busy: 22, after: 2 }), h: { clip: fieldH(62) } },
  { id: 'e-cave', cue: 'E3', dur: 2.4, ...battle({ ...MAPS.cave, team: TEAM.cave, wave: 24, lv: 36, busy: 22, after: 3 }), h: { clip: fieldH(0) } },
  { id: 'e-water', cue: 'E4', dur: 2.4, ...battle({ ...MAPS.water, team: TEAM.water, wave: 24, lv: 36, busy: 22, after: 3 }), h: { clip: fieldH(90) } },
  // ── F: the AI match — the auto-battle arena (the game has no two-board screen: each side defends its own board, then the arenas meet) ──
  {
    id: 'f-arena', cue: 'F', dur: 12, quiet: true, loadMs: 3000,
    async setup(api) {
      await api.boot(); await api.click('타워디펜스 X TFT PvE', { after: 2500 });
      await api.click('게임 시작', { after: 500 });
      await api.page.waitForURL(/\/game$/, { timeout: 180000 }); await api.sleep(3000);
      await api.stage();
      const g = (await api.page.evaluate(() => window.__stage.grid())).rows;
      const spots = []; for (let y = 0; y < 10; y++) for (let x = 0; x < 15; x++) if (g[y][x] === '.' && (g[y - 1]?.[x] === '#' || g[y + 1]?.[x] === '#')) spots.push([x, y]);
      const pick = [0, 3, 6, 9, 12, 15].map((i) => spots[Math.min(spots.length - 1, i * 2)]);
      await placeAll(api, TEAM.a, pick);
      console.log('  f-arena towers', await levelAll(api, 40));
    },
    async pre(api) {
      const ok = await api.skipUntil(`document.body.innerText.includes('TFT 배틀 아레나')`, 300, 5);
      console.log('  f-arena arena reached', ok);
      await api.skip(35.4, 3); // past the pre-battle countdown
    },
  },
  // ── G: the boss reaches the last tiles — one more hit — the wave clear card ───────────────────────────────────────────────
  {
    id: 'g-boss', cue: 'G', dur: 8, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.meadow.map);
      await placeAll(api, TEAM.boss, MAPS.meadow.spots);
      console.log('  g-boss towers', await levelAll(api, 36));
      await setWave(api, 20);
      await api.store((s, S) => { S.set({ lives: 3 }); });
      await startWave(api);
    },
    // the boss may not die before it is close: its HP is held at 40 % until 4 tiles from the objective, then it is left at 4 % so the next volley decides it
    async pre(api) { await api.skipUntil(bossOn, 120, 5); await api.skipUntil(`(${bossLeft}) < 900`, 120, 4); },
    async frame(api) {
      await api.store((s, S, a) => {
        const b = s.enemies.find((e) => e.isBoss); if (!b) return;
        const p = b.path; let d = Math.hypot(b.position.x - p[b.pathIndex].x, b.position.y - p[b.pathIndex].y);
        for (let i = b.pathIndex; i < p.length - 1; i++) d += Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y);
        if (d > a.last) { if (b.hp < b.maxHp * 0.4) S.store().updateEnemy(b.id, { hp: b.maxHp * 0.4 }); } else if (!S.__fin) { S.__fin = 1; S.store().updateEnemy(b.id, { hp: Math.max(1, b.maxHp * 0.04) }); }
      }, { last: 260 });
    },
  },
];
