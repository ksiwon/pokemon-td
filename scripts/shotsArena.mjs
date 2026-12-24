// scripts/shotsArena.mjs — 1:1 전투판(TFTBattleArena)만 띄워 찍는다. 로그인·서버가 필요 없다.
//   node scripts/shotsArena.mjs            →  shots/arena-*.png   (dev 서버가 떠 있어야 한다)
import { chromium } from 'playwright';
const BASE = process.env.SHOTS_BASE ?? 'http://localhost:5180';
const [W, H] = (process.env.SHOTS_SIZE ?? '1280x800').split('x').map(Number);
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await chromium.launch({ args: ['--enable-gpu', '--use-angle=default'] });
const page = await (await browser.newContext({ viewport: { width: W, height: H }, locale: 'ko-KR' })).newPage();
page.on('pageerror', e => console.log('pageerror', String(e).slice(0, 300)));
await page.addInitScript(() => {
  performance.setResourceTimingBufferSize(5000);
  window.__mod = (p, inc) => { const e = performance.getEntriesByType('resource').map(r => r.name).filter(n => inc ? n.includes(p) : new URL(n).pathname === p); return import(e[e.length - 1] ?? p); };
});
await page.goto(`${BASE}/login`, { timeout: 30000 });
await page.getByText('오프라인으로 플레이').first().waitFor({ timeout: 20000 });
await page.evaluate(async () => {
  const React = (await __mod('/deps/react.js', true)).default, RD = (await __mod('/deps/react-dom_client.js', true)).default;
  const { TFTBattleArena } = await __mod('/src/components/multiplayer/TFTBattleArena.tsx');
  const { I18nProvider } = await __mod('/src/i18n/I18nProvider.tsx');
  const { pokeAPI } = await __mod('/src/api/pokeapi.ts'); const tf = await __mod('/src/game/towerFactory.ts');
  const team = async ids => Promise.all(ids.map(async id => {
    const p = await pokeAPI.getPokemon(id), mv = tf.toEquippedMove(await tf.pickUsableMove(p, '몸통박치기'));
    return { pokemonId: id, name: p.displayName, level: 50, sprite: p.sprite, position: { x: 0, y: 0 }, currentHp: p.stats.hp * 6, maxHp: p.stats.hp * 6, isFainted: false,
      attack: p.stats.attack * 2, defense: p.stats.defense * 2, specialAttack: p.stats.specialAttack * 2, specialDefense: p.stats.specialDefense * 2, speed: p.stats.speed, types: p.types, equippedMoves: [mv] };
  }));
  const [a, b] = await Promise.all([team([6, 9, 25, 448, 94, 149]), team([3, 65, 130, 212, 282, 248])]);
  const el = document.createElement('div'); el.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#14101a;display:flex;flex-direction:column'; document.body.appendChild(el);
  RD.createRoot(el).render(React.createElement(I18nProvider, null, React.createElement(TFTBattleArena, { myTeam: a, opponentTeam: b, opponentName: 'AI', opponentId: 'ai_1', myUserId: 'me', myPosition: 'L', phase: 'prep', battleSeed: 7, battleStartTime: Date.now() - 31000 })));
});
let prev = 0;
for (const s of (process.env.SHOTS_SECS ?? '6,8,11').split(',').map(Number)) { await sleep((s - prev) * 1000); prev = s; await page.screenshot({ path: `shots/arena-${s}s.png` }); console.log(`shots/arena-${s}s.png`); }
await browser.close();
