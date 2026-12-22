// Promo shot capture for Pokemon Aegis (ported from pokekart tooling/reels/capture.mjs ← radiant/cosmic tools/reels).
//   node tools/reels/capture.mjs <shot id...> [--aspect=16:9|16:9w|9:16] [--limit=600] [--keep-server]
//   → ../games-post/pokemon-aegis/work/take/<16x9|16x9w|9x16>/<id>/00000.jpg … + frames.json
//   node tools/reels/capture.mjs <shot id...> --stills=0.5,1.5,2.5   → trial stills only (no take): ../games-post/pokemon-aegis/work/prep/<cue>/<id>-<t>s.jpg
//   Real pixels: every shot runs in a 1920×1080 viewport (Emulation.setDeviceMetricsOverride, css px = device px at dsf 1); '16:9w' is the
//   same layout drawn at 1.5× (2880×1620 frames) so the 9:16c crop of assemble.mjs stays sharp. --seed=N seeds Math.random for the page.
//
// Rules carried over: one fresh browser per shot, shots one after another; the page clock is virtual once a shot's setup is done
// (requestAnimationFrame, performance.now, Date, timers set after the lock, CSS animations / transitions) and moves only when
// asked — 1/30 s per captured frame (2 ticks, drawn in one display frame); the page keeps drawing on every real display frame while
// game time stands still, so sprites finish loading before a frame is taken; one CDP Page.captureScreenshot JPEG per frame (no
// screencast, no screen recording).
//
// Aegis specifics: the game is driven through its own UI (Playwright clicks, a drawn cursor glides to each click so the viewer
// sees what was pressed) and staged through its own modules (tools/reels/stage.js: the zustand store, the PokeAPI client, the
// tower factory — imported from the capture server, so no game source changes). A shot's `setup` runs in real time before the
// lock (menus, staging); `events` run between captured frames on game time.
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FPS, PORT, ROOT, flags, launchBrowser, mirrorRaw, startServer, takeDir } from './lib.mjs';
import { SHOTS } from './shots.mjs';

const F = flags();
const ASPECT = F.aspect ?? '16:9';
const OUTSIZE = { '16:9': [1920, 1080], '16:9w': [2880, 1620], '9:16': [1080, 1920] }[ASPECT] ?? (() => { throw new Error(`aspect ${ASPECT}: 16:9, 16:9w or 9:16`); })();
const STILLS = F.stills ? String(F.stills).split(',').map(Number) : null;
const SEED = F.seed ? Number(F.seed) : null;
const LIMIT = Number(F.limit ?? 600) * 1000;
const list = F._.length ? F._.map((id) => SHOTS.find((s) => s.id === id) ?? (() => { throw new Error(`no shot ${id} — known: ${SHOTS.map((s) => s.id).join(' ')}`); })()) : SHOTS;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STAGE_JS = readFileSync(resolve(ROOT, 'tools/reels/stage.js'), 'utf8');

/** Runs in the page before any game script (main frame only). Exposes window.__reels. (pokekart pageClock, camera rig removed.) */
function pageClock(seed) {
  const w = window;
  if (w.top !== w) return;
  if (seed !== null) { let a = seed >>> 0; Math.random = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  try { for (const k of ['tower', 'multi', 'story']) localStorage.setItem(`pokemon-td-tutorial-${k}-v1`, 'true'); localStorage.setItem('language', 'ko'); } catch { /* ignore */ }
  const pnow0 = performance.now.bind(performance), R = Date, raf0 = w.requestAnimationFrame.bind(w);
  const st0 = w.setTimeout.bind(w), ct0 = w.clearTimeout.bind(w), si0 = w.setInterval.bind(w), ci0 = w.clearInterval.bind(w);
  const TICK = 1000 / 60;
  const S = (w.__reels = { lock: false, vt: 0, t0: 0, d0: 0, micro: 0, pending: 0, stride: 1, waiters: [], gameTicks: 0 });
  const now = () => (S.lock ? S.t0 + S.vt + (S.micro += 0.00002) : pnow0());
  performance.now = now;
  class D extends R { constructor(...a) { if (a.length === 0) super(S.lock ? S.d0 + S.vt : R.now()); else super(...a); } static now() { return S.lock ? S.d0 + S.vt : R.now(); } }
  w.Date = D;
  const q = new Map(); let rid = 1;
  w.requestAnimationFrame = (cb) => { const id = rid++; q.set(id, cb); return id; };
  w.cancelAnimationFrame = (id) => { q.delete(id); };
  const vq = new Map(); let tid = 1e9;
  w.setTimeout = (fn, ms = 0, ...a) => { if (!S.lock) return st0(fn, ms, ...a); const id = tid++; vq.set(id, { due: S.vt + Math.max(0, Number(ms) || 0), fn, a }); return id; };
  w.setInterval = (fn, ms = 0, ...a) => { if (!S.lock) return si0(fn, ms, ...a); const id = tid++, every = Math.max(1, Number(ms) || 0); vq.set(id, { due: S.vt + every, every, fn, a }); return id; };
  w.clearTimeout = (id) => { if (id >= 1e9) vq.delete(id); else ct0(id); };
  w.clearInterval = (id) => { if (id >= 1e9) vq.delete(id); else ci0(id); };
  // Zero-delay timeouts set after the lock (React / library yields) fire on the next pump even while game time is frozen, so the
  // UI never stalls between steps; everything else waits for game time.
  const runTimers = (zeroOnly) => {
    for (let guard = 0; guard < 4000; guard++) {
      let best = null;
      for (const e of vq) if (e[1].due <= S.vt && (!zeroOnly || !e[1].every) && (!best || e[1].due < best[1].due)) best = e;
      if (!best) return;
      const [id, t] = best;
      if (t.every) t.due += t.every; else vq.delete(id);
      try { if (typeof t.fn === 'function') t.fn(...t.a); else (0, eval)(String(t.fn)); } catch (e) { console.error(String(e)); }
    }
  };
  const managed = new WeakSet();
  const animate = (ms) => {
    for (const a of document.getAnimations()) {
      if (!managed.has(a)) { if (a.playState !== 'running') continue; a.pause(); managed.add(a); }
      if (ms > 0) a.currentTime = (Number(a.currentTime) || 0) + ms;
    }
  };
  S.engage = () => { if (S.lock) return; S.t0 = pnow0(); S.d0 = R.now(); S.vt = 0; S.lock = true; };
  const pump = () => {
    raf0(pump);
    let k = 0;
    if (S.lock) {
      if (S.pending > 0) { k = Math.min(S.stride, S.pending); S.pending -= k; S.vt += k * TICK; S.gameTicks += k; runTimers(false); }
      else runTimers(true);
      animate(k * TICK);
    }
    const cbs = [...q.values()]; q.clear();
    const ts = now();
    for (const cb of cbs) { try { cb(ts); } catch (e) { console.error(String(e)); } }
    if (k && S.pending === 0) { const ws = S.waiters; S.waiters = []; queueMicrotask(() => ws.forEach((r) => r())); }
  };
  raf0(pump);
  S.step = (n, stride = 1) => new Promise((r) => { if (n <= 0) return r(); S.stride = Math.max(1, stride); S.pending += n; S.waiters.push(r); });
  S.settle = () => new Promise((r) => raf0(() => raf0(() => r())));
  // drawn cursor (headless screenshots carry none): a small white arrow that glides to each click target
  S.cursor = (x, y, down = false) => {
    let c = document.getElementById('__reels-cursor');
    if (!c) {
      c = document.createElement('div'); c.id = '__reels-cursor';
      c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;width:26px;height:26px;will-change:transform';
      c.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" style="filter:drop-shadow(0 1px 2px rgba(0,0,0,.7))"><path d="M3 2 L3 19 L7.6 14.8 L10.6 21.6 L13.4 20.4 L10.4 13.7 L16.6 13.7 Z" fill="#fff" stroke="#111" stroke-width="1.3" stroke-linejoin="round"/></svg>';
      document.documentElement.appendChild(c);
    }
    c.style.display = x === null ? 'none' : 'block';
    if (x !== null) c.style.transform = `translate(${x - 3}px,${y - 2}px) scale(${down ? 0.86 : 1})`;
  };
}

const ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); };

async function shoot(shot, cur) {
  const out = STILLS ? resolve(ROOT, '../games-post/pokemon-aegis/work/prep', shot.cue ?? shot.id) : takeDir(ASPECT, shot.id);
  if (!STILLS) rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const A = ASPECT === '9:16' ? (shot.v ?? {}) : ASPECT === '16:9w' ? (shot.w ?? shot.h ?? {}) : (shot.h ?? {});
  const view = A.view ?? shot.view ?? (ASPECT === '9:16' ? [1280, 720] : [1920, 1080]);
  const clip = F.noclip || STILLS ? null : (A.clip ?? shot.clip ?? null); // css px {x, y, w, h}; output is always OUTSIZE
  // device scale so the captured region renders at the output size — sharp, never upscaled
  const dsf = F.dsf ? Number(F.dsf) : (A.dsf ?? shot.dsf) ?? (clip ? OUTSIZE[0] / clip.w : OUTSIZE[0] / view[0]);
  const browser = (cur.browser = await launchBrowser());
  const context = await browser.newContext({ viewport: { width: view[0], height: view[1] }, deviceScaleFactor: dsf, locale: 'ko-KR', serviceWorkers: 'block' });
  await mirrorRaw(context);
  const page = await context.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message.slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error' && !/AudioContext|autoplay|favicon|Failed to load resource|appCheck|firebase/i.test(m.text())) errs.push(m.text().slice(0, 200)); });
  await page.addInitScript(pageClock, SEED);
  { const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setDeviceMetricsOverride', { width: view[0], height: view[1], deviceScaleFactor: dsf, mobile: false }); }
  const t0 = Date.now();
  const api = makeApi(page, shot);
  api.view = view; api.clip = clip;
  console.log('  setup…'); await shot.setup?.(api); console.log('  setup done');
  if (A.setup) await A.setup(api);
  await page.mouse.move(view[0] - 2, view[1] - 2);
  await page.evaluate(() => window.__reels.engage());
  api.advance = (ticks, stride) => page.evaluate(([n, s]) => window.__reels.step(n, s), [ticks, stride]);
  if (shot.pre) await shot.pre(api);
  if (A.pre) await A.pre(api);
  // sprites / images load in real time while game time stands still
  console.log('  locked'); await waitImages(page, shot.loadMs ?? 2500); console.log('  images ok');
  await page.evaluate(() => window.__reels.settle());
  const frames = STILLS ? Math.round((Math.max(...STILLS) + 0.05) * FPS) : Math.round((F.dur ? Number(F.dur) : A.dur ?? shot.dur ?? 3) * FPS);
  const stillAt = STILLS ? new Set(STILLS.map((t) => Math.round(t * FPS))) : null;
  const events = [...(shot.events ?? []), ...(A.events ?? [])].map((e) => ({ ...e, f: Math.round(e.at * FPS) }));
  // cursor moves: { at, to: [x, y] | async (api) => [x, y], dur, click }
  const moves = [...(shot.cursor ?? []), ...(A.cursor ?? [])].map((m) => ({ dur: 0.45, ...m, f: Math.round(m.at * FPS) }));
  let cpos = A.cursorFrom ?? shot.cursorFrom ?? null, mv = null;
  // [{x, y[, w, h]} at panAt[0] s, {x, y[, w, h]} at panAt[1] s] for the clip — a slow move across the field, or a push-in (w, h shrink;
  // give the shot a `dsf` high enough for the smallest window). Eased; before panAt[0] the first window, after panAt[1] the last.
  const pan = A.pan ?? shot.pan ?? null, panAt = A.panAt ?? shot.panAt ?? [0, (frames - 1) / FPS];
  const log = [];
  const c0 = Date.now();
  for (let f = 0; f < frames; f++) {
    for (const e of events.filter((x) => x.f === f)) {
      const res = await e.run(api);
      if (res !== undefined && res !== null) console.log(`  ${shot.id} @${e.at}s: ${JSON.stringify(res)}`);
      if (e.waitFor) { const until = Date.now() + (e.timeoutMs ?? 60000); while (!(await page.evaluate(e.waitFor).catch(() => false)) && Date.now() < until) { await api.advance(1, 1); await sleep(60); } }
      if (e.realMs) await sleep(e.realMs);
    }
    const m0 = moves.find((x) => x.f === f);
    if (m0?.hide) { cpos = null; mv = null; await page.evaluate(() => window.__reels.cursor(null)); }
    else if (m0) {
      const to = typeof m0.to === 'function' ? await m0.to(api) : m0.to;
      mv = { from: m0.fresh ? m0.from : cpos ?? m0.from ?? [to[0] + 160, to[1] + 120], to, f0: f, n: Math.max(1, Math.round(m0.dur * FPS)), click: m0.click, done: false, hold: m0.hold };
    }
    let down = false;
    if (mv && !mv.done) {
      const k = ease((f - mv.f0) / mv.n);
      cpos = [mv.from[0] + (mv.to[0] - mv.from[0]) * k, mv.from[1] + (mv.to[1] - mv.from[1]) * k];
      await page.mouse.move(cpos[0], cpos[1]);
      if (f - mv.f0 >= mv.n) {
        mv.done = true;
        if (mv.click) { down = true; await page.mouse.click(cpos[0], cpos[1]); await sleep(mv.hold ?? 150); }
      }
    }
    if (cpos) await page.evaluate(([x, y, d]) => window.__reels.cursor(x, y, d), [cpos[0], cpos[1], down]);
    // gameplay shots: level-up move prompts (queued by kills during the wave) never cover the board
    if (shot.quiet) await page.evaluate(() => { const S = window.__stage; if (S?.m && S.store().skillChoiceQueue?.length) S.set({ skillChoiceQueue: [] }); });
    if (shot.frame) await shot.frame(api, f / FPS, f);
    await api.advance(2, shot.stride ?? 2);
    await page.evaluate(() => window.__reels.settle());
    let c = clip;
    if (pan && clip) {
      const k = ease((f / FPS - panAt[0]) / Math.max(1e-6, panAt[1] - panAt[0])), lerp = (key) => (pan[0][key] ?? clip[key]) + ((pan[1][key] ?? clip[key]) - (pan[0][key] ?? clip[key])) * k;
      c = { x: lerp('x'), y: lerp('y'), w: lerp('w'), h: lerp('h') };
    }
    if (stillAt && !stillAt.has(f)) continue;
    // Playwright's screenshot (CDP Page.captureScreenshot underneath) — it maps a css clip correctly under device-scale emulation
    const buf = await page.screenshot({ type: 'jpeg', quality: 92, scale: 'device', animations: 'allow', caret: 'initial', ...(c ? { clip: { x: c.x, y: c.y, width: c.w, height: c.h } } : {}) });
    writeFileSync(stillAt ? `${out}/${shot.id}-${(f / FPS).toFixed(1)}s.jpg` : `${out}/${String(f).padStart(5, '0')}.jpg`, buf);
    log.push({ f, bytes: buf.length });
  }
  // a push-in changes the window size: every frame is scaled back to the output size (lanczos) so the take is one size throughout
  if (!STILLS && pan && clip && (pan[0].w || pan[1].w)) {
    const { execFileSync } = await import('node:child_process');
    for (const { f } of log) { const file = `${out}/${String(f).padStart(5, '0')}.jpg`; execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', file, '-vf', `scale=${OUTSIZE[0]}:${OUTSIZE[1]}:flags=lanczos`, '-q:v', '2', `${file}.tmp.jpg`]); renameSync(`${file}.tmp.jpg`, file); }
  }
  const capSec = (Date.now() - c0) / 1000;
  await browser.close(); cur.browser = null;
  const meta = { id: shot.id, aspect: ASPECT, fps: FPS, view, clip, dsf, frames, capturedAt: new Date().toISOString(), setupSeconds: +((c0 - t0) / 1000).toFixed(1), captureSeconds: +capSec.toFixed(1), errors: [...new Set(errs)] };
  if (!STILLS) writeFileSync(`${out}/frames.json`, JSON.stringify({ ...meta, log }, null, 0));
  console.log(`${shot.id} ${ASPECT} ${frames} frames · setup ${meta.setupSeconds}s · capture ${meta.captureSeconds}s${errs.length ? ` · errors: ${meta.errors.slice(0, 3).join(' | ')}` : ''}`);
  return meta;
}

/** Real-time wait (game frozen) until every <img> has decoded, at least `minMs`. */
async function waitImages(page, minMs) {
  const t = Date.now();
  await sleep(minMs);
  while (Date.now() - t < 30000) {
    const ok = await page.evaluate(() => [...document.images].every((i) => i.complete)).catch(() => true);
    if (ok) return;
    await sleep(300);
  }
}

function makeApi(page, shot) {
  const api = {
    page, sleep, shot,
    base: `http://127.0.0.1:${PORT}`,
    txt: () => page.evaluate(() => document.body.innerText),
    /** login → offline → main menu */
    async boot() {
      await page.goto(`${api.base}/login`, { timeout: 120000 });
      await page.getByText('오프라인으로 플레이', { exact: false }).first().click({ timeout: 60000 });
      await page.getByText('타워디펜스 싱글 플레이', { exact: true }).first().waitFor({ timeout: 60000 });
      await sleep(1200);
    },
    async click(text, opts = {}) { await page.getByText(text, { exact: opts.exact ?? true }).nth(opts.nth ?? 0).click({ timeout: opts.timeout ?? 120000 }); await sleep(opts.after ?? 600); },
    async single(mapName) {
      await api.click('타워디펜스 싱글 플레이', { after: 1500 }); await api.click(mapName, { after: 500 });
      await page.waitForURL(/\/game/, { timeout: 180000 }); await page.getByText('웨이브 시작').first().waitFor({ timeout: 180000 }); await sleep(1500);
      await api.stage();
    },
    async stage() { for (let i = 0; i < 5; i++) { try { await page.evaluate(STAGE_JS); await page.evaluate(() => window.__stage.init()); return; } catch (e) { if (i === 4) throw e; await sleep(2000); } } },
    async place(id, tx, ty) {
      await page.evaluate((i) => window.__stage.hold(i), id); await sleep(250);
      const [x, y] = await page.evaluate(([a, b]) => window.__stage.tileXY(a, b), [tx, ty]);
      await page.mouse.move(x, y); await sleep(120); await page.mouse.click(x, y); await sleep(350);
    },
    tile: (tx, ty) => page.evaluate(([a, b]) => window.__stage.tileXY(a, b), [tx, ty]),
    /** centre of the nth element matching `text` (getByText) */
    async at(text, opts = {}) {
      const l = page.getByText(text, { exact: opts.exact ?? true }).nth(opts.nth ?? 0);
      const b = await l.boundingBox({ timeout: 20000 });
      return [b.x + b.width * (opts.fx ?? 0.5), b.y + b.height * (opts.fy ?? 0.5)];
    },
    async atSel(sel, opts = {}) { const b = await page.locator(sel).nth(opts.nth ?? 0).boundingBox({ timeout: 20000 }); return [b.x + b.width * (opts.fx ?? 0.5), b.y + b.height * (opts.fy ?? 0.5)]; },
    /** fn(state, stage, arg) evaluated in the page */
    store: (fn, arg) => page.evaluate(([src, a]) => (0, eval)(`(${src})`)(window.__stage.store(), window.__stage, a), [String(fn), arg ?? null]),
    /** game seconds forward with no pictures (fast: `stride` ticks per display frame, dt ≤ 0.1 s in the game loop) */
    async skip(sec, stride = 5) { const n = Math.round(sec * 60); for (let d = 0; d < n;) { const k = Math.min(120, n - d); await api.advance(k, stride); d += k; } },
    async skipUntil(cond, maxSec = 120, stride = 5) { for (let i = 0; i < maxSec * 2; i++) { if (await page.evaluate(cond).catch(() => false)) return true; await api.advance(30, stride); } return false; },
  };
  return api;
}

const server = await startServer();
if (server.started) console.log(`capture server started on ${PORT} (pid ${server.pid})`);
const cur = { browser: null };
const results = [];
try {
  for (const shot of list) {
    let timer;
    try {
      results.push(await Promise.race([shoot(shot, cur), new Promise((_, no) => { timer = setTimeout(() => no(new Error(`time limit ${LIMIT / 1000}s`)), LIMIT); })]));
    } catch (e) { console.log(`${shot.id} failed: ${String(e.stack ?? e).slice(0, 600)}`); }
    finally { clearTimeout(timer); await cur.browser?.close().catch(() => {}); cur.browser = null; }
  }
} finally {
  if (server.started && !F['keep-server']) { await server.stop(); console.log('capture server stopped'); }
}
process.exit(results.length === list.length ? 0 : 1);
