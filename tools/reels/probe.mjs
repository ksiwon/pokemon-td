// Scratch probe: opens a page at 1920×1080, prints console errors / page text / a screenshot. node tools/reels/probe.mjs <path> [waitMs]
import { launchBrowser } from './lib.mjs';
const path = process.argv[2] ?? '/login', wait = Number(process.argv[3] ?? 8000);
const b = await launchBrowser();
const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, locale: 'ko-KR', serviceWorkers: 'block' });
const p = await ctx.newPage();
p.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 300)));
p.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(m.type(), m.text().slice(0, 200)); });
p.on('requestfailed', (r) => console.log('reqfailed', r.url().slice(0, 120)));
await p.addInitScript(() => { try { localStorage.setItem('language', 'ko'); } catch {} });
const t = Date.now();
await p.goto(`http://127.0.0.1:5301${path}`, { timeout: 180000 });
console.log('loaded in', Date.now() - t, 'ms');
if (process.argv[4] === 'offline') { await p.getByText('오프라인으로 플레이', { exact: false }).first().click(); }
await new Promise((r) => setTimeout(r, wait));
if (process.argv[5]) { await p.getByText(process.argv[5], { exact: false }).first().click(); await new Promise((r) => setTimeout(r, wait)); }
console.log('overlay:', await p.evaluate(() => document.querySelector('vite-error-overlay')?.shadowRoot?.textContent?.slice(0, 1200) ?? 'none'));
console.log((await p.evaluate(() => document.body.innerText)).slice(0, 600));
await p.screenshot({ path: '../games-post/pokemon-aegis/work/probe.png' });
await b.close();
