// Page-side staging helpers for the promo capture (evaluated in the page; no game source change). The game's own modules are
// imported from the dev server (same URLs as the app → the same live instances): the zustand store, the PokeAPI client and the
// tower factory. window.__stage:
//   await S.init()                       → modules loaded
//   S.store()                            → useGameStore.getState()
//   await S.hold(id)                     → species `id` put in hand exactly as the picker does (cost already paid)
//   S.tileXY(tx, ty)                     → page coordinates of a map tile's centre (for page.mouse.click)
//   await S.preload([ids])               → PokeAPI data + sprites cached
//   S.forceRoll([ids])                   → the next picker rolls show these species (overrides getRandomPokemonIdWithRarity)
(() => {
  const S = (window.__stage = window.__stage || {});
  S.init = async () => {
    if (S.m) return true;
    const [store, api, tf] = await Promise.all([import('/src/store/gameStore.ts'), import('/src/api/pokeapi.ts'), import('/src/game/towerFactory.ts')]);
    S.m = { store, api, tf };
    return true;
  };
  S.store = () => S.m.store.useGameStore.getState();
  S.set = (patch) => S.m.store.useGameStore.setState(patch);
  S.hold = async (id) => {
    const { api, tf } = S.m;
    const poke = await api.pokeAPI.getPokemon(id);
    const mv = await tf.pickUsableMove(poke, '몸통박치기');
    S.store().setPokemonToPlace({ ...poke, equippedMoves: [tf.toEquippedMove(mv)], ability: tf.pickRandomAbility(poke), cost: 0, originalCost: tf.computePokemonCost(tf.statTotalOf(poke)), gender: 'male' });
    return poke.displayName ?? poke.name;
  };
  // species data + sprite images warmed up before the lock, so a placed tower never draws one blank frame
  S.preload = async (ids) => {
    const api = S.m.api.pokeAPI;
    await Promise.all(ids.map(async (id) => { const p = await api.getPokemon(id); await new Promise((r) => { const im = new Image(); im.crossOrigin = 'anonymous'; im.onload = im.onerror = r; im.src = p.sprite; }); }));
    return ids.length;
  };
  S.canvasRect = () => {
    const cs = [...document.querySelectorAll('canvas')].filter((c) => c.getBoundingClientRect().width > 300);
    const r = cs[0].getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  };
  S.tileXY = (tx, ty) => { const r = S.canvasRect(); const k = r.w / 960; return [r.x + (tx + 0.5) * 64 * k, r.y + (ty + 0.5) * 64 * k]; };
  S.forceRoll = (ids) => {
    const q = [...ids, ...ids]; // dev StrictMode mounts the picker twice: both rolls get the same three
    const api = S.m.api.pokeAPI;
    if (!S.origRoll) S.origRoll = api.getRandomPokemonIdWithRarity.bind(api);
    api.getRandomPokemonIdWithRarity = async (...a) => (q.length ? q.shift() : S.origRoll(...a));
  };
  S.towers = () => S.store().towers.map((t) => ({ id: t.id, name: t.displayName ?? t.name, pid: t.pokemonId, lv: t.level, x: t.position.x / 64 - 0.5, y: t.position.y / 64 - 0.5 }));
})();
// Buildable-tile grid for the current map (same rule as GameCanvas: not path, not within 3 tiles of a spawn / objective).
// Returns rows of chars: '#' path, 'x' keepout, 'F' facility tile, '.' buildable.
window.__stage.grid = async () => {
  const { getMapById, getFacilityTiles } = await import('/src/data/maps.ts');
  const map = getMapById(window.__stage.store().currentMap);
  const T = 64, W = 15, H = 10, path = new Set();
  for (let ty = 0; ty < H; ty++) for (let tx = 0; tx < W; tx++) {
    const cx = tx * T + T / 2, cy = ty * T + T / 2;
    for (const p of map.paths) { let hit = false; for (let i = 0; i < p.length - 1; i++) { const s = p[i], e = p[i + 1]; if (cx >= Math.min(s.x, e.x) - T / 2 && cx <= Math.max(s.x, e.x) + T / 2 && cy >= Math.min(s.y, e.y) - T / 2 && cy <= Math.max(s.y, e.y) + T / 2) { hit = true; break; } } if (hit) { path.add(`${tx}-${ty}`); break; } }
  }
  const clamp = (p) => ({ tx: Math.max(0, Math.min(W - 1, Math.floor(p.x / T))), ty: Math.max(0, Math.min(H - 1, Math.floor(p.y / T))) });
  const ends = [...(map.spawns ?? []).map(clamp), ...(map.objectiveKeepout === false ? [] : (map.objectives ?? []).map(clamp))];
  let fac = new Set();
  try { const f = getFacilityTiles(map); for (const k of Object.values(f ?? {})) for (const t of k ?? []) fac.add(`${t.x}-${t.y}`); } catch {}
  const rows = [];
  for (let ty = 0; ty < H; ty++) { let s = ''; for (let tx = 0; tx < W; tx++) { const k = `${tx}-${ty}`; s += path.has(k) ? '#' : ends.some((e) => Math.max(Math.abs(tx - e.tx), Math.abs(ty - e.ty)) < 3) ? 'x' : fac.has(k) ? 'F' : '.'; } rows.push(s); }
  return { id: map.id, rows };
};
// Visible board rect (css px): the Konva canvas intersected with every clipping ancestor (the board can be wider than its box).
window.__stage.boardRect = () => {
  const cs = [...document.querySelectorAll('.konvajs-content canvas')];
  const cv = cs.sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0];
  let r = cv.getBoundingClientRect(); let x0 = r.left, y0 = r.top, x1 = r.right, y1 = r.bottom;
  for (let e = cv.parentElement; e; e = e.parentElement) {
    const st = getComputedStyle(e);
    if (st.overflow !== 'visible' || st.overflowX !== 'visible' || st.overflowY !== 'visible') { const q = e.getBoundingClientRect(); x0 = Math.max(x0, q.left); y0 = Math.max(y0, q.top); x1 = Math.min(x1, q.right); y1 = Math.min(y1, q.bottom); }
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0, canvas: { x: r.left, y: r.top, w: r.width, h: r.height } };
};
// Defenders never faint on camera (the plan keeps losing moments out): any tower under half HP is topped up the moment the store changes.
// `lives`: also keep the base's lives at least this high (a leak never ends the take on GAME OVER).
window.__stage.tough = (lives = 0) => {
  const S = window.__stage;
  S.minLives = lives;
  if (S.untough) return true;
  S.untough = S.m.store.useGameStore.subscribe((s) => {
    const low = s.towers.filter((t) => t.isFainted || (t.maxHp && t.currentHp < t.maxHp * 0.5));
    for (const t of low) s.updateTower(t.id, { isFainted: false, currentHp: t.maxHp });
    if (S.minLives && typeof s.lives === 'number' && s.lives < S.minLives) S.set({ lives: S.minLives });
  });
  return true;
};
// Quiet shots: level-up move prompts and achievement toasts are dropped inside the store update, before React can paint them
// (clearing them once per captured frame left the panel on for one frame).
window.__stage.hush = () => {
  const S = window.__stage;
  if (S.unhush || !S.m) return;
  const drop = (s) => { if (s.skillChoiceQueue?.length || s.achievementToast) S.set({ skillChoiceQueue: [], achievementToast: null }); };
  S.unhush = S.m.store.useGameStore.subscribe(drop); drop(S.store());
};
// Enemies walk but never strike: for shots that swap the species on one tile, where a number from the last one would hang over the next.
window.__stage.harmless = () => {
  const S = window.__stage;
  S.m.store.useGameStore.subscribe((s) => { for (const e of s.enemies) if (e.range) s.updateEnemy(e.id, { range: 0 }); });
};
// From here the boss is an ordinary enemy: its own max HP, `hp` left of it, and only the damage on screen takes it down.
window.__stage.bossFree = (hp) => {
  const S = window.__stage;
  if (S.unboss) { S.unboss(); S.unboss = null; }
  const b = S.store().enemies.find((e) => e.isBoss), max = Math.round(b.maxHp / S.bossBulk);
  S.store().updateEnemy(b.id, { maxHp: max, hp: Math.min(max, hp) });
  S.hpLog = [];
  let last = Math.min(max, hp);
  S.m.store.useGameStore.subscribe((s) => { const e = s.enemies.find((x) => x.id === b.id), h = e ? Math.round(e.hp) : 0; if (h !== last) { S.hpLog.push(last - h); last = h; } });
  return max;
};
// The boss wave as the plan wants it (cue G): the boss may not fall before it is `last` game px (64 per tile) from the objective — its HP is
// held at 40 % — and from there it is left at 4 % once, so the next volley decides it on camera. A store subscription, so it also holds
// through the fast skip before the capture.
window.__stage.bossHold = (last, bulk = 8) => {
  const S = window.__stage;
  if (S.unboss) S.unboss();
  S.bossFin = false; S.bossHp = undefined; S.bossBulk = bulk;
  // pathIndex = the waypoint last passed: what is left is the way to the next one, then the rest of the path
  const left = (b) => { const p = b.path, n = Math.min(b.pathIndex + 1, p.length - 1); let d = Math.hypot(b.position.x - p[n].x, b.position.y - p[n].y); for (let i = n; i < p.length - 1; i++) d += Math.hypot(p[i + 1].x - p[i].x, p[i + 1].y - p[i].y); return d; };
  S.unboss = S.m.store.useGameStore.subscribe((s) => {
    const b = s.enemies.find((e) => e.isBoss); if (!b || !b.path) return;
    // one volley can take more than its whole HP: the boss is made `bulk` times tougher the moment it appears
    if (S.bossId !== b.id) { S.bossId = b.id; s.updateEnemy(b.id, { maxHp: b.maxHp * bulk, hp: b.maxHp * bulk }); return; }
    // its HP may fall only as fast as it walks: a floor that runs from 100 % at 1100 px out down to 6 % at `last`
    const k = Math.min(1, Math.max(0, (left(b) - last) / (1100 - last))), floor = b.maxHp * (0.06 + 0.94 * k);
    // …and every hit brings it down to that line, so the bar moves with the damage numbers instead of standing full and then dropping at once
    if (left(b) > last) { const was = S.bossHp ?? b.maxHp, to = Math.min(was, floor); if (b.hp < was && Math.abs(b.hp - to) > 0.5) { S.bossHp = to; s.updateEnemy(b.id, { hp: to }); } }
    else if (!S.bossFin) { S.bossFin = true; s.updateEnemy(b.id, { hp: Math.max(1, b.maxHp * 0.03) }); }
  });
  return true;
};
