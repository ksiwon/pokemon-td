// scripts/shotsGame.mjs — 인게임(맵·전투) 화면 캡처 도구
//
//   npm run shots:game                       전 맵, 전투 중 한 장씩
//   npm run shots:game easy_loop             그 맵만
//   SHOTS_TAG=before npm run shots:game      shots/game-before/ 에 저장
//   SHOTS_WAVE=10  시작 웨이브(다음 웨이브 = +1, 10의 배수는 보스)
//   SHOTS_SIZE=844x390   창 크기      SHOTS_BOARD=1  판만 잘라 찍기
//   SHOTS_JOBS=4         동시에 찍을 맵 수(fps 를 재려면 1)
//   SHOTS_TIME=day|night 낮밤 고정
//   SHOTS_CALM=1 모션 줄이기   SHOTS_NOGL=1 WebGL 없음   SHOTS_CPU=4 느린 기기
//   SHOTS_SPOTS=1        상점·콘테스트·테라 칸 위에도 세운다(칸 구분·위치 확인용, 격자선 켬)
//   SHOTS_SECS=6,9       웨이브 시작 뒤 몇 초에 찍을지
//
// dev 서버(5173/5180)가 떠 있어야 한다. 오프라인으로 들어가므로 Firebase 에 쓰지 않는다.
// 맵·타워·웨이브는 스토어로 바로 맞춘다 — 화면을 보려는 도구지 규칙을 검증하는 도구가 아니다.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function findBase() {
  if (process.env.SHOTS_BASE) return process.env.SHOTS_BASE;
  for (const p of [5180, 5173]) {
    try { if ((await fetch(`http://localhost:${p}/`, { signal: AbortSignal.timeout(1500) })).ok) return `http://localhost:${p}`; } catch { /* 다음 */ }
  }
  console.error('dev 서버를 못 찾았다. 먼저 npm run dev'); process.exit(1);
}
const BASE = await findBase();
const OUT = `shots/game${process.env.SHOTS_TAG ? '-' + process.env.SHOTS_TAG : ''}`;
await mkdir(OUT, { recursive: true });
const ALL = ['easiest_straight', 'easy_loop', 'extreme_aggro_shortcut', 'medium_multi_s', 'medium_merge', 'hard_straight_wide', 'hard_dual_path', 'extreme_central'];
const maps = process.argv.slice(2).length ? process.argv.slice(2) : ALL;
const [W, H] = (process.env.SHOTS_SIZE ?? '1600x900').split('x').map(Number);
const WAVE = Number(process.env.SHOTS_WAVE ?? 11);
const SECS = (process.env.SHOTS_SECS ?? '7').split(',').map(Number);
// 타입이 골고루 섞인 여섯 마리(불·물·풀·전기·에스퍼·고스트) — 이펙트가 한눈에 갈린다.
const TIME = process.env.SHOTS_TIME; // 'day' | 'night' (안 주면 게임이 정한 대로)
const TEAM = (process.env.SHOTS_TEAM ?? '6,9,3,25,65,94').split(',').map(Number);

const browser = await chromium.launch({ args: process.env.SHOTS_NOGL ? ['--disable-gpu', '--disable-webgl', '--disable-3d-apis'] : ['--enable-gpu', '--use-angle=default'] });
// 맵끼리는 서로 독립이라 동시에 찍는다(브라우저 하나, 컨텍스트만 따로). 너무 많이 띄우면 프레임이 떨어져 그림이 달라지니 4개까지.
const JOBS = Number(process.env.SHOTS_JOBS ?? 4);
async function shootMap(id) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ko-KR', reducedMotion: process.env.SHOTS_CALM ? 'reduce' : 'no-preference' });
  const page = await ctx.newPage();
  // 코드를 고친 뒤엔 vite 가 주소에 ?t= 를 붙인다 — 화면이 실제로 불러온 그 주소로 가져와야 같은 스토어를 잡는다.
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(5000);
    window.__mod = p => { const e = performance.getEntriesByType('resource').map(r => r.name).filter(n => new URL(n).pathname === p); return import(e[e.length - 1] ?? p); };
  });
  const errs = [];
  page.on('pageerror', e => errs.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 200)); });
  await page.goto(`${BASE}/login`, { timeout: 30000 });
  await page.getByText('오프라인으로 플레이').first().click({ timeout: 20000 });
  await page.getByText('타워디펜스 싱글 플레이', { exact: true }).first().click({ timeout: 20000 });
  await sleep(1200);
  const x = page.getByText('✕', { exact: true }).first();
  if (await x.isVisible().catch(() => false)) { await x.click(); await sleep(800); }
  const name = await page.evaluate(async i => (await __mod('/src/data/maps.ts')).getMapById(i).name, id);
  await page.getByText(name, { exact: true }).first().click({ timeout: 20000 });
  await page.waitForURL(/\/game/, { timeout: 30000 });
  await page.getByText('웨이브 시작').first().waitFor({ timeout: 30000 });
  await page.evaluate(async ({ team, wave, spots }) => {
    const { useGameStore } = await __mod('/src/store/gameStore.ts');
    const { pokeAPI } = await __mod('/src/api/pokeapi.ts');
    const tf = await __mod('/src/game/towerFactory.ts');
    const { getMapById, getBuildableTiles, activeTeraTiles, getFacilityTiles } = await __mod('/src/data/maps.ts');
    const st = useGameStore.getState();
    const map = getMapById(st.currentMap);
    // 길에서 가까운 칸부터, 서로 두 칸 이상 떨어지게
    const segs = map.paths.flatMap(p => p.slice(1).map((e, i) => [p[i], e]));
    const near = t => Math.min(...segs.map(([a, b]) => {
      const x = (t.x + .5) * 64, y = (t.y + .5) * 64;
      const cx = Math.max(Math.min(a.x, b.x), Math.min(Math.max(a.x, b.x), x)), cy = Math.max(Math.min(a.y, b.y), Math.min(Math.max(a.y, b.y), y));
      return Math.hypot(x - cx, y - cy);
    }));
    const tiles = getBuildableTiles(map).sort((a, b) => near(a) - near(b) || Math.abs(a.x - 6) - Math.abs(b.x - 6));
    const pick = [];
    // 테라 두 칸 중 하나는 비워 둔다 — 빈 칸과 찬 칸을 한 장에서 견준다. 상점은 차지하고 콘테스트는 비운다.
    if (spots) { const f = getFacilityTiles(map), te = activeTeraTiles(map, wave + 1, true); pick.push(f.shopTiles[0], te[0]); }
    for (const t of tiles) { if (pick.length >= team.length) break; if (pick.every(p => Math.max(Math.abs(p.x - t.x), Math.abs(p.y - t.y)) >= 2)) pick.push(t); }
    for (let i = 0; i < pick.length; i++) {
      const poke = await pokeAPI.getPokemon(team[i]);
      const mv = await tf.pickUsableMove(poke, '몸통박치기');
      const k = 3;
      st.addTower({
        id: `shot-${i}`, pokemonId: poke.id, basePokemonId: poke.id, name: poke.name, displayName: poke.displayName, level: 30, experience: 0,
        currentHp: poke.stats.hp * k, maxHp: poke.stats.hp * k, baseAttack: poke.stats.attack, attack: poke.stats.attack * k, defense: poke.stats.defense * k,
        specialAttack: poke.stats.specialAttack * k, specialDefense: poke.stats.specialDefense * k, speed: poke.stats.speed, types: poke.types,
        position: { x: pick[i].x * 64 + 32, y: pick[i].y * 64 + 32 }, equippedMoves: [tf.toEquippedMove(mv)], rejectedMoves: [], isFainted: false,
        sprite: poke.sprite, range: 3, sellValue: 50, kills: 0, damageDealt: 0, gender: 'male', targetEnemyId: null,
      });
    }
    useGameStore.setState({ wave });
  }, { team: TEAM, wave: WAVE - 1, spots: !!process.env.SHOTS_SPOTS });
  if (TIME) await page.evaluate(async tod => { (await __mod('/src/store/gameStore.ts')).useGameStore.setState({ timeOfDay: tod }); }, TIME);
  await sleep(1500);
  const shoot = async suffix => {
    const path = `${OUT}/${id}${suffix}.png`;
    if (process.env.SHOTS_BOARD) {
      const r = await page.evaluate(() => { const c = [...document.querySelectorAll('.konvajs-content')][0].getBoundingClientRect(); return { x: c.x, y: c.y, width: c.width, height: c.height }; });
      await page.screenshot({ path, clip: r });
    } else await page.screenshot({ path });
    console.log(path);
  };
  if (process.env.SHOTS_CPU) await (await ctx.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.SHOTS_CPU) });
  if (process.env.SHOTS_IDLE) await shoot('-idle');
  if (process.env.SHOTS_PICK) {
    // 뽑기 창 → 첫 번째 고르기 → 배치 미리보기 → 관리 창
    await page.evaluate(async () => { const s = (await __mod('/src/store/gameStore.ts')).useGameStore; s.setState({ towers: s.getState().towers.slice(0, 4), money: 9999 }); });
    await page.locator('button', { hasText: /^포켓몬/ }).last().click(); await sleep(4000); await shoot('-pick');
    await page.getByText(/총합/).first().click(); await sleep(800);
    const b = await page.evaluate(() => { const c = document.querySelector('.konvajs-content').getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height }; });
    await page.mouse.move(b.x + b.w * .5, b.y + b.h * .5); await page.mouse.move(b.x + b.w * .7, b.y + b.h * .55); await sleep(500); await shoot('-place');
    await page.mouse.click(b.x + b.w * .7, b.y + b.h * .55); await sleep(250); await shoot('-placed'); await sleep(900);
    await page.getByText(/관리\/판매/).first().click(); await sleep(2500); await shoot('-manage');
    await ctx.close(); return;
  }
  await page.getByText('웨이브 시작').first().click();
  // 웨이브 시작이 낮밤을 뒤집으므로 밤 캡처는 다시 맞춘다
  if (TIME) await page.evaluate(async tod => { (await __mod('/src/store/gameStore.ts')).useGameStore.setState({ timeOfDay: tod }); }, TIME);
  let prev = 0;
  for (const s of SECS) { await sleep((s - prev) * 1000); prev = s; await shoot(SECS.length > 1 ? `-${s}s` : ''); }
  if (process.env.SHOTS_PROF) {
    const cdp = await ctx.newCDPSession(page); await cdp.send('Profiler.enable'); await cdp.send('Profiler.start'); await sleep(4000);
    const { profile } = await cdp.send('Profiler.stop'), self = new Map(), dt = (profile.endTime - profile.startTime) / profile.samples.length / 1000, by = new Map(profile.nodes.map(n => [n.id, n]));
    for (const i of profile.samples) { const f = by.get(i).callFrame, k = `${f.functionName || '(익명)'} ${f.url.split('/').pop().split('?')[0]}`; self.set(k, (self.get(k) ?? 0) + dt); }
    console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([k, v]) => `    ${v.toFixed(0)}ms ${k}`).join('\n'));
  }
  const fps = await page.evaluate(() => new Promise(r => { let n = 0; const t0 = performance.now(); const f = t => { n++; t - t0 > 2000 ? r(Math.round(n / ((t - t0) / 1000))) : requestAnimationFrame(f); }; requestAnimationFrame(f); }));
  console.log(`  ${id}: ${fps}fps`, errs.length ? errs.slice(0, 4) : '');
  await ctx.close();
}
const queue = [...maps];
await Promise.all(Array.from({ length: Math.min(JOBS, queue.length) }, async () => {
  while (queue.length) { const id = queue.shift(); await shootMap(id).catch(e => { console.error(`${id} 실패:`, String(e).slice(0, 300)); process.exitCode = 1; }); }
}));
await browser.close();
