// Scratch explorer: walks to a screen in real time and screenshots (planning only). node tools/reels/explore.mjs <w> <h> <steps-js-file>
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
const [W, H, file] = [Number(process.argv[2]), Number(process.argv[3]), process.argv[4]];
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', '--mute-audio'] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, locale: 'ko-KR', deviceScaleFactor: Number(process.env.DSF || 1) });
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log('pageerror', e.message.slice(0, 200)));
await page.addInitScript(() => { try { localStorage.setItem('language', 'ko'); } catch {} });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; (await import('node:fs')).mkdirSync('../games-post/pokemon-aegis/work/' + (process.env.OUTD || 'explore'), { recursive: true });
const shot = async (name) => { const p = `../games-post/pokemon-aegis/work/${process.env.OUTD || 'explore'}/${String(n++).padStart(2, '0')}-${name}.png`; await page.screenshot({ path: p }); console.log(p); };
const txt = () => page.evaluate(() => document.body.innerText);
const steps = readFileSync(file, 'utf8');
await (new Function('page', 'sleep', 'shot', 'txt', `return (async () => { ${steps} })()`))(page, sleep, shot, txt);
await browser.close();
