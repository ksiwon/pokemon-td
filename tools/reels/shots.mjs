// Shot list for the Pokemon Aegis promo, cues A–H of docs/promo/REELS-PLAN.md (the 2026-12-06 re-plan).
// Each shot: id, cue (prep-sheet folder), dur (s), `setup(api)` in real time before the page clock locks, `pre(api)` right after the lock
// (fast skips), `frame(api, t, f)` every captured frame, `events` [{ at, run(api) }] and `cursor` [{ at, to, dur, click, hold, fresh, from }]
// on game time while capturing. `h` / `w` / `v` override any field for 16:9 / 16:9w / 9:16 (view = viewport css px, clip = captured css rect).
// `quiet`: queued level-up move prompts never cover the board.
//
// Geometry (re-measured 2026-12-07, v4.11): every shot runs in a real 1920×1080 viewport. The 960×640 board is drawn at 1440×960 css px
// from (132, 72.5); one tile is 96 css px. The shop panel sits to its right (x ≥ 1704). Trial stills: node tools/reels/capture.mjs <id…> --stills=0.5,1.5  (→ ../games-post/pokemon-aegis/work/prep/<cue>/).
//
// What the 2026-12-06 prep found (details in docs/promo/PREP.md): the game is a top-down 2D pixel tower defence — there is no village,
// house or door to show; the "people are gone" story is told by the story mode's text scenes (dim map, one speaker, typed line), so cue A
// is built from those. Boards hold at most 6 Pokémon (GameCanvas) — the roll-call therefore puts the 12 one after another on one tile.

const FIELD = { x: 132, y: 72.5, w: 1440, h: 960 };
/** 16:9 crop of the board (full width, 810 of 960 css px tall), y = top offset in board css px (0..150) */
const fieldH = (y = 75) => ({ x: FIELD.x, y: FIELD.y + y, w: 1440, h: 810 });
/** 9:16 window of the wide capture is cut in assemble.mjs (layout 'crop'); these are for the old 9:16 re-shoot only */
const BEAT = 60 / 103.99; // 0.577 s — the song's beat (../games-post/pokemon-aegis/work/music/aegis-open.wav)

/** level every tower up by `n` levels the game's own way (stat growth), then drop the queued move / evolution prompts */
const levelAll = (api, n, keep = {}) => api.store((s, S, a) => {
  for (const t of s.towers) S.store().addXpToTower(t.id, 100 * a.n);
  S.set({ ...(a.keep.skill ? {} : { skillChoiceQueue: [] }), ...(a.keep.evo ? {} : { evolutionConfirmQueue: [] }) });
  return S.towers().map((t) => `${t.name}${t.lv}`).join(' ');
}, { n, keep });
const setWave = (api, wave, money = 3000) => api.store((s, S, a) => { S.set({ wave: a.wave, money: a.money }); return a.wave; }, { wave, money });
/** starting a wave flips day and night (v3.6 draws both) — put the shot's own time back; snow and the boss play at night */
const startWave = async (api, time = api.shot.time ?? 'day') => { await api.click('웨이브 시작', { after: 300 }); await api.store((s, S, t) => { S.set({ timeOfDay: t }); }, time); };
const enemies = (n) => `(() => (window.__stage?.store().enemies.length ?? 0) >= ${n})()`;
const bossOn = `(() => !!window.__stage?.store().enemies.some((e) => e.isBoss))()`;
const placeAll = async (api, team, spots) => {
  for (let i = 0; i < team.length; i++) await api.place(team[i], ...spots[i]);
  const n = await api.store((s) => s.towers.length);
  if (n < team.length) console.log(`  ⚠ ${api.shot.id}: ${n} of ${team.length} placed`, JSON.stringify(spots), await api.store((s) => s.towers.map((t) => [Math.floor(t.position.x / 64), Math.floor(t.position.y / 64)])));
  await api.page.evaluate(() => window.__stage.tough());
};
/** remaining walking distance (css px at 64/tile) of the first boss to the objective, as an in-page expression */
const bossLeft = `(() => { const b = window.__stage?.store().enemies.find((e) => e.isBoss); if (!b) return 1e9; const p = b.path, n = Math.min(b.pathIndex + 1, p.length - 1); let d = Math.hypot(b.position.x - p[n].x, b.position.y - p[n].y); for (let i = n; i < p.length - 1; i++) d += Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y); return d; })()`;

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
  // a wave that ends before the board fills would film the wave-clear card instead of the fight
  async pre(api) { if (!await api.skipUntil(enemies(busy), 60, 3)) throw new Error(`${api.shot.id}: never ${busy} enemies on the board`); await api.skip(after); },
});

const MAPS = {
  grass: { map: '초보자의 좁은 길', spots: [[4, 2], [7, 2], [10, 2], [4, 7], [7, 7], [10, 7]] },
  central: { map: '중앙 제단', spots: [[5, 3], [9, 3], [5, 5], [9, 5], [3, 3], [11, 5]] },
  desert: { map: '합류 지점', spots: [[4, 3], [6, 1], [9, 3], [9, 5], [5, 6], [11, 6]] },
  snow: { map: '분리된 설원', spots: [[4, 2], [7, 2], [10, 2], [4, 7], [7, 7], [10, 7]] },
  cave: { map: '구불구불 동굴', spots: [[4, 2], [7, 2], [10, 2], [5, 4], [8, 4], [11, 4]] },
  water: { map: '위험한 지름길', spots: [[2, 4], [2, 6], [11, 4], [11, 6], [5, 7], [8, 7]] },
  meadow: { map: '넓은 초원', spots: [[4, 2], [7, 2], [10, 2], [4, 6], [7, 6], [10, 6]] },
};
const TEAM = {
  story: [401, 214, 225, 127, 123, 6], //  귀뚤뚜기 · 헤라크로스 · 딜리버드 · 쁘사이저 · 스라크 · 리자몽 (the story's own cast)
  a: [6, 94, 448, 724, 658, 150], // 리자몽 · 팬텀 · 루카리오 · 모크나이퍼 · 개굴닌자 · 뮤츠 — all evolve by Lv 36 (or by item / friendship)
  // TFT shots run in the first rounds: base forms (the shop sells nothing else), kept under their evolution levels
  tft: [4, 92, 447, 443, 656, 1], // 파이리 · 고오스 · 리오르 · 딥상어동 · 개구마르 · 이상해씨
  desert: [76, 450, 383, 157, 59, 324], // 딱구리 · 하마돈 · 그란돈 · 블레이범 · 윈디 · 코터스 (Lv 37 ≥ every level step)
  snow: [131, 473, 471, 144, 9, 478], // 라프라스 · 맘모꾸리 · 글레이시아 · 프리져 · 거북왕 · 눈여아
  cave: [94, 197, 359, 429, 302, 491], // 팬텀 · 블래키 · 앱솔 · 무우마직 · 깜까미 · 다크라이
  water: [130, 382, 658, 260, 186, 25],
  boss: [6, 94, 448, 445, 658, 150],
};
/** the TFT shop shot, in the 30 s before round 1 as the game really is: five base forms just bought (5 × 20 G of the 500 G start),
 *  three of them fire types → the reroll turns up Growlithe, the fourth. The shop sells base forms only (EVOLVED_POKEMON_IDS never roll). */
const SHOP = {
  team: [4, 155, 390, 443, 447], // 파이리 · 브케인 · 불꽃숭이 (불꽃 3) · 딥상어동 · 리오르, all Lv 1
  spots: [[3, 2], [6, 2], [10, 6], [4, 6], [8, 6]],
  first: [129, 263, 399], // 잉어킹 · 지그제구리 · 비버니 (the roll nobody wants)
  second: [147, 58, 131], // 미뇽 · 가디 · 라프라스
  pickName: '가디',
  drop: [6, 6],
};
/** the roll-call: twelve species over all nine generations (1·1·2·3·3·4·5·6·7·7·8·9) */
/** the roll-call's beat k starts here in the take (s): the hand is lifted 0.2 s in, so each cut can open on it */
export const ROLL_AT = (k) => 0.2 + k * BEAT;
export const ROLL = [
  // a tower in hand was just bought: the shop sells base forms only — 파이리 · 고오스 · 애버라스 · 아차모 · 레쿠쟈 · 리오르 · 모노두 ·
  // 개구마르 · 나몰빼미 · 따라큐 · 드라꼰 · 미라이돈
  [4, 1], [92, 1], [246, 2], [255, 3], [384, 3], [447, 4], [633, 5], [656, 6], [722, 7], [778, 7], [885, 8], [1008, 9],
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
    id: 'a-clock', cue: 'A', dur: 3.8,
    // line 7: 「저 광장 시계 보세요. 4시 14분에 멈춰 있어요. 사람들이 사라진 바로 그 순간에.」
    async setup(api) { await storyTo(api, 7); },
    events: [{ at: 0.15, run: pressSpace }],
  },
  {
    id: 'a-dust', cue: 'A', dur: 3.8,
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
    id: 'b-first', cue: 'B', dur: 7.6, quiet: true,
    async setup(api) {
      await api.boot(); await api.click('스토리 모드', { after: 2500 }); await api.click('눈을 떠보니 귀뚤뚜기', { after: 1000 });
      await api.click('▶ 시작하기', { exact: false, after: 7000 }); await api.click('SKIP', { exact: false, after: 2500 });
      await api.page.getByText('웨이브 시작').first().waitFor({ timeout: 180000 });
      await api.stage();
      await placeAll(api, TEAM.story, [[3, 3], [6, 3], [9, 3], [4, 5], [7, 5], [10, 5]]);
      console.log('  b-first towers', await levelAll(api, 35)); // Lv 36: 리자몽's last step
      await setWave(api, 14);
      await startWave(api);
    },
    async pre(api) { await api.skipUntil(enemies(6), 60, 3); },
    h: { clip: { x: 132, y: 234, w: 960, h: 540 } }, // the left two thirds of the lane: the wave coming in, the cast on both sides
    w: {}, // the vertical cut crops the whole desktop frame (HUD pieces)
  },
  // ── O: the opening (2026-12-07 re-cut: tower defence first) — single play, six defenders on both sides of the straight lane, a wave
  // walking into them; the drop lands on their volley. The left two thirds of the lane, like b-first (which is the story's chapter-1 map).
  {
    id: 'o-open', cue: 'O', dur: 12.5, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.grass.map);
      await placeAll(api, TEAM.a, [[3, 3], [5, 3], [7, 3], [3, 5], [5, 5], [7, 5]]); // (2, 3) is inside the spawn keepout
      console.log('  o-open towers', await levelAll(api, 35)); // Lv 36: 리자몽·개굴닌자 36, 모크나이퍼 34
      // gold the HUD can really show at wave 15 (the vertical cut pastes the HUD): single play pays only kills — 10 G an enemy, 50 G a
      // boss (WaveSystem: floor(5 + 1.5·wave) enemies, a boss every third wave) — so waves 1–14 bring 2,240 + 200 G on top of the 500 G
      // start, and six towers cost at least 6 × 20 G. 1,180 G is a player who also rerolled and bought potions.
      await setWave(api, 14, 1180);
      await startWave(api);
    },
    async pre(api) { await api.skipUntil(enemies(6), 60, 3); },
    h: { clip: { x: 132, y: 234, w: 960, h: 540 } },
    w: {}, // the vertical cut crops the whole desktop frame (HUD pieces)
  },
  // ── S: the TFT shop — open the three-card picker, reroll, take the fourth fire type, put it down: 불꽃 (3) → 불꽃 (4) lights up
  // (type synergies step at 2 · 4 · 6). TFT PvE mode (its own bar: R0 · 라이벌). The whole screen at 1.5× so the edit can zoom.
  {
    id: 's-shop', cue: 'S', dur: 6.8, quiet: true, loadMs: 3500,
    async setup(api) {
      await api.boot(); await api.click('타워디펜스 X TFT PvE', { after: 2500 });
      await api.click('게임 시작', { after: 500 });
      await api.page.waitForURL(/\/game$/, { timeout: 180000 }); await api.sleep(3000);
      await api.stage();
      await api.page.evaluate((ids) => window.__stage.preload(ids), SHOP.first.concat(SHOP.second));
      await placeAll(api, SHOP.team, SHOP.spots);
      await api.store((s, S) => { S.set({ money: 500 - 5 * 20 }); });
      console.log('  s-shop towers', await api.store((s, S) => S.towers().map((t) => `${t.name}${t.lv}`).join(' ')));
      await api.page.evaluate((ids) => window.__stage.forceRoll(ids), SHOP.first);
    },
    cursorFrom: [1500, 700],
    events: [{ at: 1.3, run: (api) => api.page.evaluate((ids) => window.__stage.forceRoll(ids), SHOP.second) }],
    cursor: [
      { at: 0.3, to: (api) => api.at('포켓몬 (20G)', { exact: false }), dur: 0.45, click: true, hold: 1200 },
      { at: 1.45, to: (api) => api.at('리롤', { exact: false }), dur: 0.4, click: true, hold: 1200 },
      { at: 2.55, to: (api) => api.at(SHOP.pickName, { exact: true }), dur: 0.4, click: true, hold: 900 },
      { at: 3.3, to: (api) => api.tile(...SHOP.drop), dur: 0.45, click: true, hold: 400 },
      // the hand leaves after the drop and comes back from the next tile: crossing 가디 flashed its info card for two frames
      { at: 3.95, hide: true },
      { at: 4.4, fresh: true, from: [600, 560], to: (api) => api.at('불꽃 (4)', { exact: false }), dur: 0.4, click: true, hold: 600 },
    ],
    h: { dsf: 1.5 },
  },
  // ── F': eight trainers — the battle summary after the first arena round (TFT PvE, seven AIs): four pairings and the standings of all
  // eight (lives already apart). Held still on screen; the clip is the card's lower half (pairings + standings) at 2×.
  {
    id: 'f-rank', cue: 'F', dur: 2.6, quiet: true, loadMs: 3000,
    async setup(api) {
      await api.boot(); await api.click('타워디펜스 X TFT PvE', { after: 2500 });
      await api.click('7', { after: 400 }); await api.click('게임 시작', { after: 500 });
      await api.page.waitForURL(/\/game$/, { timeout: 180000 }); await api.sleep(3000);
      await api.stage();
      const g = (await api.page.evaluate(() => window.__stage.grid())).rows;
      const free = new Set(await api.page.evaluate(async () => { const m = await import('/src/data/maps.ts'); return m.getBuildableTiles(m.getMapById(window.__stage.store().currentMap)).map((q) => `${q.x}-${q.y}`); }));
      const spots = []; for (let y = 0; y < 10; y++) for (let x = 0; x < 15; x++) if (g[y][x] === '.' && free.has(`${x}-${y}`) && (g[y - 1]?.[x] === '#' || g[y + 1]?.[x] === '#')) spots.push([x, y]);
      await placeAll(api, TEAM.tft, [0, 1, 2, 3, 4, 5].map((i) => spots[Math.floor((i * (spots.length - 1)) / 5)]));
      console.log('  f-rank towers', await levelAll(api, 12)); // Lv 13: under every first step (파이리·개구마르 16, 딥상어동 24, 고오스 25, 이상해씨 16)
    },
    async pre(api) {
      const a = await api.skipUntil(`document.body.innerText.includes('TFT 배틀 아레나')`, 300, 5);
      const b = await api.skipUntil(`document.body.innerText.includes('현재 순위')`, 200, 5);
      await api.skip(1, 3);
      console.log('  f-rank arena', a, 'summary', b);
    },
    h: { clip: { x: 480, y: 336, w: 960, h: 540 } },
  },
  // ── F: the standings change — the same run's first summary, then (one jump inside the take at 1.5 s) the next arena's summary.
  // The summary only closes on 「다음 라운드로」; the AI rivals play in web workers in real time, so the wait gives real time between steps.
  {
    id: 'f-rank2', cue: 'F', dur: 3.4, quiet: true, loadMs: 3000,
    setup: (api) => SHOTS.find((s) => s.id === 'f-rank').setup(api),
    pre: (api) => SHOTS.find((s) => s.id === 'f-rank').pre(api),
    events: [{
      at: 1.5,
      run: async (api) => {
        const round = () => api.page.evaluate(`(document.body.innerText.match(/Round\\s*(\\d+)\\s*전투 결과/) || [])[1] ?? null`);
        const first = await round();
        await api.page.getByText('다음 라운드로').first().click({ timeout: 10000 });
        let next = null;
        // the base-form team reaches its first evolution levels on the way (파이리 Lv 16): the player takes each 「진화 확인」 as it comes,
        // so the next summary is never covered by the modal
        const evolveOpen = async () => {
          let n = 0;
          while (n < 8 && await api.page.evaluate(`document.body.innerText.includes('진화 확인')`)) {
            await api.page.locator('button', { hasText: /Lv\.\s*\d+/ }).first().click({ timeout: 5000 }); await api.advance(10, 5); await api.sleep(150); n++;
          }
          return n;
        };
        let evolved = 0;
        for (let i = 0; i < 2400 && !(next && next !== first); i++) { evolved += await evolveOpen(); next = await round(); if (!(next && next !== first)) { await api.advance(30, 5); await api.sleep(120); } }
        evolved += await evolveOpen();
        console.log('  f-rank2 summary', first, '→', next, 'evolutions taken', evolved, await api.store((s, S) => S.towers().map((t) => `${t.name}${t.lv}`).join(' ')));
        if (!next || next === first) throw new Error('f-rank2: the next summary never opened');
        await api.skip(1, 3);
      },
    }],
    h: { clip: { x: 480, y: 336, w: 960, h: 540 } },
  },
  // ── C: the roll-call — 12 species, 9 generations, one tile, one beat each (hand = the cursor carrying the ghost sprite) ──
  (() => {
    const events = [], cursor = [];
    // beat k: at ROLL_AT(k) the last one is lifted off (no sale, no gold pop-up) and the next is in hand; the hand lands 0.22 s later
    ROLL.forEach(([id], k) => {
      events.push({ at: ROLL_AT(k), run: async (api) => { await api.store((s, S) => { S.set({ towers: [] }); }); await api.page.evaluate((i) => window.__stage.hold(i), id); } });
      // the hand comes in over the lawn (crossing the lane flashed the red 'cannot place' tile) and leaves once the species has landed
      cursor.push({ at: ROLL_AT(k), fresh: true, from: [700, 392], to: (api) => api.tile(7, 3), dur: 0.14, click: true, hold: 60 }, { at: ROLL_AT(k) + 0.24, hide: true });
    });
    return {
      id: 'c-roll', cue: 'C', dur: ROLL_AT(ROLL.length) + 0.3, quiet: true,
      async setup(api) { await api.boot(); await api.single(MAPS.grass.map); await api.page.evaluate((ids) => window.__stage.preload(ids), ROLL.map((r) => r[0])); await api.page.evaluate(() => { window.__stage.tough(40); window.__stage.harmless(); }); await setWave(api, 8, 5000); await startWave(api); },
      // the wave is already walking through the window when the first species lands (game px: the window starts ~267 px in)
      async pre(api) { await api.skipUntil(`(window.__stage?.store().enemies ?? []).some((e) => e.position.x > 230)`, 60, 3); },
      events, cursor, cursorFrom: [700, 392],
      // a 640×360 window on tile (7, 3) and the lane under it — the drop of each species reads at 3× (dsf 3)
      h: { clip: { x: 532, y: 228, w: 640, h: 360 } },
      // the vertical cut's window: 759×427 around the same tile (its 9:16 crop is 240 css wide), drawn at 3.8× for the 2880 px frame
      w: { clip: { x: 472.5, y: 195, w: 759, h: 427 } },
    };
  })(),
  // ── D: three turns — evolution, mega, gigantamax (each is a click → the new form) ────────────────────────────────────────
  {
    id: 'd-evo', cue: 'D1', dur: 3.2, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.snow.map);
      await placeAll(api, [5, 131, 459], [[7, 2], [4, 7], [10, 7]]); // 리자드 · 라프라스 · 눈쓰개
      await setWave(api, 9);
      // Charmeleon at level 35: the modal offers Charizard
      await api.store((s, S) => { const t = S.store().towers.find((x) => x.pokemonId === 5); S.store().updateTower(t.id, { level: 35 }); S.store().addXpToTower(t.id, 100); S.set({ skillChoiceQueue: [] }); });
      await api.sleep(1500);
    },
    cursorFrom: [1100, 640],
    cursor: [{ at: 0.4, to: (api) => api.at('리자몽', { exact: false }), dur: 0.7, click: true, hold: 2500 }, { at: 1.45, hide: true }],
    // one still window holding the modal and Charmeleon's tile (7, 2) — no push-in (user 12-08: no decorative zooms or pans): the edit
    // cuts from the modal to a still close crop of the new Charizard (edits.mjs T.evo), sharp at dsf 3.5
    h: { clip: { x: 358, y: 155, w: 1070, h: 602 }, dsf: 3.5 },
  },
  {
    id: 'd-mega', cue: 'D2', dur: 3.4, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.desert.map);
      await placeAll(api, [6, 257, 260, 157], [[4, 3], [9, 3], [9, 5], [6, 1]]); // 리자몽 · 번치코 · 대짱이 · 블레이범
      await levelAll(api, 35); // Lv 36: every one of them is past its last level step
      await setWave(api, 12);
      await api.store((s, S) => { const ch = S.store().towers.find((t) => t.pokemonId === 6); S.store().setWaveEndItemPick([{ id: 'rare_candy', name: 'waveEnd.candyName', type: 'candy', cost: 0, effect: 'waveEnd.candyDesc' }, { id: 'revive_shard', name: 'waveEnd.reviveName', type: 'revive', cost: 0, effect: 'waveEnd.reviveDesc' }, { id: 'mega_stone_charizardite-x', name: 'waveEnd.megaStoneName', type: 'mega-stone', cost: 0, effect: 'waveEnd.megaStoneEffect', i18nParams: { name: ch.displayName }, targetPokemonId: 6 }]); });
      await api.sleep(1500);
    },
    cursorFrom: [1100, 700],
    cursor: [{ at: 0.5, to: (api) => api.at('메가스톤', { exact: false }), dur: 0.8, click: true, hold: 3000 }, { at: 1.65, hide: true }],
    // one still window holding the wave-clear modal and Charizard's tile (4, 3); the edit cuts to a still close crop of Mega Charizard X
    h: { clip: { x: 284, y: 218, w: 1236, h: 695 }, dsf: 3.5 },
  },
  {
    id: 'd-gmax', cue: 'D3', dur: 3.4, quiet: true,
    async setup(api) {
      await api.boot(); await api.single(MAPS.central.map);
      await placeAll(api, [94, 260, 448, 658], [[5, 3], [9, 3], [5, 5], [9, 5]]); // 팬텀 · 대짱이 · 루카리오 · 개굴닌자
      await levelAll(api, 35); // Lv 36: every one of them is past its last level step
      await setWave(api, 15);
      await api.store((s, S) => { const g = S.store().towers.find((t) => t.pokemonId === 94); S.store().setWaveEndItemPick([{ id: 'rare_candy', name: 'waveEnd.candyName', type: 'candy', cost: 0, effect: 'waveEnd.candyDesc' }, { id: 'revive_shard', name: 'waveEnd.reviveName', type: 'revive', cost: 0, effect: 'waveEnd.reviveDesc' }, { id: 'max_mushroom_94', name: 'waveEnd.maxMushroomName', type: 'max-mushroom', cost: 0, effect: 'waveEnd.maxMushroomEffect', i18nParams: { name: g.displayName }, targetPokemonId: 94 }]); });
      await api.sleep(1500);
    },
    cursorFrom: [1100, 700],
    cursor: [{ at: 0.5, to: (api) => api.at('다이버섯', { exact: false }), dur: 0.8, click: true, hold: 3000 }, { at: 1.65, hide: true }],
    // one still window holding the wave-clear modal and Gengar's tile (5, 3); the edit cuts to a still close crop of Gigantamax Gengar
    h: { clip: { x: 380, y: 245, w: 1140, h: 641 }, dsf: 3.5 },
  },
  // ── E: four maps, each at its busiest ─────────────────────────────────────────────────────────────────────────────────────
  { id: 'e-desert', cue: 'E1', dur: 2.4, ...battle({ ...MAPS.desert, team: TEAM.desert, wave: 18, lv: 36, busy: 13, after: 2 }), h: { clip: fieldH(75) }, w: {} },
  { id: 'e-snow', cue: 'E2', dur: 2.4, time: 'night', ...battle({ ...MAPS.snow, team: TEAM.snow, wave: 18, lv: 36, busy: 13, after: 2 }), h: { clip: fieldH(75) }, w: {} },
  { id: 'e-cave', cue: 'E3', dur: 2.4, ...battle({ ...MAPS.cave, team: TEAM.cave, wave: 18, lv: 36, busy: 13, after: 3 }), h: { clip: { x: 132, y: 72.5, w: 1200, h: 675 } }, w: {} },
  { id: 'e-water', cue: 'E4', dur: 2.4, ...battle({ ...MAPS.water, team: TEAM.water, wave: 18, lv: 36, busy: 13, after: 3 }), h: { clip: fieldH(108) }, w: {} },
  // ── F: the AI match — the auto-battle arena (the game has no two-board screen: each side defends its own board, then the arenas meet) ──
  {
    id: 'f-arena', cue: 'F', dur: 11, quiet: true, loadMs: 3000,
    async setup(api) {
      await api.boot(); await api.click('타워디펜스 X TFT PvE', { after: 2500 });
      await api.click('게임 시작', { after: 500 });
      await api.page.waitForURL(/\/game$/, { timeout: 180000 }); await api.sleep(3000);
      await api.stage();
      const g = (await api.page.evaluate(() => window.__stage.grid())).rows;
      // trees, rocks and water are not free tiles (v3.3 obstacle table) — ask the game's own rule
      const free = new Set(await api.page.evaluate(async () => { const m = await import('/src/data/maps.ts'); return m.getBuildableTiles(m.getMapById(window.__stage.store().currentMap)).map((q) => `${q.x}-${q.y}`); }));
      const spots = []; for (let y = 0; y < 10; y++) for (let x = 0; x < 15; x++) if (g[y][x] === '.' && free.has(`${x}-${y}`) && (g[y - 1]?.[x] === '#' || g[y + 1]?.[x] === '#')) spots.push([x, y]);
      const pick = [0, 1, 2, 3, 4, 5].map((i) => spots[Math.floor((i * (spots.length - 1)) / 5)]);
      await placeAll(api, TEAM.tft, pick);
      console.log('  f-arena towers', await levelAll(api, Number(process.env.ARENA_LV ?? 5)));
    },
    async pre(api) {
      // the AI rivals play their waves in web workers on real time: give them real time between the fast skips, or the round can stall
      // on 「웨이브 3 클리어!」 waiting for them (seen 2026-12-07 on a busy machine) — and never record a take that missed the arena
      let ok = false;
      for (let i = 0; i < 600 && !ok; i++) { ok = await api.page.evaluate(`document.body.innerText.includes('TFT 배틀 아레나')`); if (!ok) { await api.advance(30, 5); await api.sleep(150); } }
      console.log('  f-arena arena reached', ok);
      if (!ok) throw new Error('f-arena: the arena never opened');
      await api.skip(Number(process.env.ARENA_SKIP ?? 33), 3); // the 30 s preparation (TFTBattleArena PREP_TIME) ends ~2 s into the take
    },
    // the arena (698–1222 × 84–608) and the result card under it, at 4× (2880 px): the edit zooms into the fight
    h: { clip: { x: 600, y: 40, w: 720, h: 405 }, dsf: 4 },
  },
  // ── G: the boss reaches the last tiles — one more hit — the wave clear card ───────────────────────────────────────────────
  {
    // the last third of the broad lane (cols 5–15, rows 1–6.6): the defence stands at its end, the boss walks into it
    // the whole lane at 2× (2880 px): the edit zooms into its last third (cols 5–15) for the approach and opens out for the wave-clear card
    id: 'g-boss', cue: 'G', dur: 10, time: 'night', quiet: true, h: { clip: fieldH(75), dsf: 2 }, w: {},
    async setup(api) {
      await api.boot(); await api.single(MAPS.meadow.map);
      await placeAll(api, TEAM.boss, [[7, 2], [9, 2], [10, 2], [7, 6], [9, 6], [10, 6]]); // (11, 2) · (11, 6) are facility tiles
      console.log('  g-boss towers', await levelAll(api, Number(process.env.BOSS_LV ?? 50)));
      await setWave(api, 20);
      await api.page.evaluate(() => window.__stage.tough(50)); // nothing leaks on camera: a falling life count reads as losing
      await api.page.evaluate((n) => window.__stage.bossHold(n), Number(process.env.BOSS_LAST ?? 420));
      await startWave(api);
    },
    events: [{ at: 9.8, run: async (api) => console.log('  g-boss hits', JSON.stringify(await api.page.evaluate(() => window.__stage.hpLog))) }],
    // the boss may not die before it is close: its HP is held at 40 % until 4 tiles from the objective, then it is left at 4 % so the next volley decides it
    async pre(api) {
      const on = await api.skipUntil(bossOn, 120, 5);
      const st = () => api.page.evaluate(`(() => { const s = window.__stage.store(), b = s.enemies.find((e) => e.isBoss); return { wave: s.wave, n: s.enemies.length, lives: s.lives, boss: b ? [Math.round(b.hp), Math.round(b.maxHp), Math.round(${bossLeft})] : null }; })()`);
      console.log('  g-boss boss on', on, JSON.stringify(await st()));
      const near = await api.skipUntil(`(${bossLeft}) < ${Number(process.env.BOSS_NEAR ?? 640)}`, 120, 4);
      await api.store((s, S) => { S.set({ enemies: s.enemies.filter((e) => e.isBoss), lives: 50 }); }); // the escort has been dealt with: the boss alone is what the cut is about
      console.log('  g-boss own max HP', await api.page.evaluate((n) => window.__stage.bossFree(n), Number(process.env.BOSS_HP ?? 700)));
      console.log('  g-boss boss near', near, JSON.stringify(await st()));
    },
  },
];
