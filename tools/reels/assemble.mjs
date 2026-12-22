// Edit list + score → finished promo (pokekart tooling/reels/assemble.mjs ← radiant assemble.mjs + cosmic assemble6.mjs grammar).
//   node tools/reels/assemble.mjs [--edit=main] [--aspect=16:9|9:16] [--cuelog]   (edit lists and scores: edits.mjs)
//   → ../games-post/pokemon-aegis/work/out/pokemon-aegis-<edit>-<16x9|9x16>.mp4 (music, −14 LUFS) + …-nomusic.mp4 (picture only, Content ID backup)
//     work files: ../games-post/pokemon-aegis/work/work/<edit>-<aspect>/ (clips, cards, stamps.txt = cue start times for review.mjs)
//
//  · Takes are read as numbered image sequences (image2, -framerate 30, -start_number) — a concat-list input judders (5 Hz).
//  · Every clip is cut to an exact frame count (round(seconds × 30)), so cue times stay on the music grid after joining.
//  · Hard cuts (default between takes) are joined with the concat filter; `fade` makes an xfade of that length into the next piece.
//    SOFT_CUT (> 0) turns every hard cut into a dissolve of that many seconds (radiant v139 shorts) — off by default.
//  · `freeze: [t, frames]` holds the frame at t s into the cut for that many frames (the 3–4 frame catch on a transformation).
//  · `layout: 'stack'` (9:16c): `stack: [[x, y, w, h], …]` boxes of the 1920×1080 frame, one over the other on the blurred frame — used for
//    two defence lines / the two halves of the arena. Every box is scaled to fit its share of the canvas height and centred.
//  · Silence before the logo: a score piece may end at a cue and the next one start `at: 0.2` after it (edits.mjs SCORES).
//  · `flash: true` puts a white flash (in 0.08 s, out 0.35 s) peaking on that cue's first frame — chapter boundaries.
//  · snapCuts moves each hard cut between two takes onto the nearest strong onset of the song under it (±0.2 s) by lengthening or
//    shortening the earlier take; fitEdit makes a score piece with `fit: N` end on an N-bar boundary (cosmic/radiant fit).
//  · A take that runs out of frames would freeze on its last frame: refused (no frozen heads or tails) unless --allow-freeze.
//  · Music: song pieces at cue times, equal-power crossfades (qsin), then one gain to −14 LUFS integrated and a 4×-oversampled limiter (≤ −1 dBTP)
//    (radiant: a running loudnorm pumped the music after loud moments).
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { CARD_SECONDS, cardPage } from './cards.mjs';
import { ENC, FPS, OUT, SIZE, aspectKey, duration, ensure, ff, flags, launchBrowser, lufs, mirrorRaw, takeDir } from './lib.mjs';

const F = flags();
const ASPECT = F.aspect ?? '16:9';
const [W, H] = SIZE[ASPECT];
const AK = aspectKey(ASPECT);
/** '9:16c' = the vertical cut made from the wide 16:9w captures (desktop UI): game shots are cropped, UI shots are fitted whole. */
const WIDE = ASPECT === '9:16c';
const SRC = WIDE ? '16:9w' : ASPECT;
const EDIT_NAME = F.edit ?? 'main';
const WORK = ensure(resolve(OUT, 'work', `${EDIT_NAME}-${AK}`));
const MUSIC = resolve(OUT, 'music');
// the shorts join hard cuts as a 3-frame dissolve (user 2026-10-26); the wide cut does not
const SOFT_CUT = Number(F['soft-cut'] ?? (ASPECT.startsWith('9:16') ? 0.1 : 0));
const SNAP = { reach: 0.2, strength: 0.35 };
const SHOT_MOST = 2.4; // longest a take may be stretched to when fitting a phrase (radiant SHOT_MOST 2.2 s)

/**
 * Edit lists. take: capture id (take/<aspect>/<id>), cut: [start s in the take, length s]; card: cards.mjs kind (+ text, seconds);
 * fade: overlap (s) into the next piece; flash: white flash on this cue's head; snap: false keeps this cut where it is; max: longest
 * this take may become when fitted.
 */
import { EDITS, SCORES } from './edits.mjs';
if (!EDITS[EDIT_NAME]?.[ASPECT]) throw new Error(`no edit ${EDIT_NAME} for ${ASPECT}`);
let EDIT = EDITS[EDIT_NAME][ASPECT].map((e) => ({ ...e, cut: e.cut ? [...e.cut] : undefined }));
const SCORE = (SCORES[EDIT_NAME]?.[ASPECT] ?? []).map((p) => ({ ...p }));

// ── music grid ──
const bars = (src) => { const f = resolve(MUSIC, 'bars', `${src}.json`); if (!existsSync(f)) throw new Error(`${f}: run node tools/reels/music.mjs --name=${src}`); return JSON.parse(readFileSync(f, 'utf8')); };
const nearest = (list, t) => list.reduce((b, x) => (Math.abs(x - t) < Math.abs(b - t) ? x : b), list[0]);
SCORE.forEach((p, i) => { if (p.from === 'continue') { p.cont = true; p.from = SCORE[i - 1].from; } });
for (const p of SCORE) if (typeof p.from === 'string') { const [kind, t] = p.from.split(':'); const b = bars(p.src); p.from = nearest(kind === 'downbeat' ? b.downbeats : kind === 'phrase' ? b.phrases4 : b.beats, Number(t)); }

// ── edit timing ──
const takeFrames = (e) => { const d = takeDir(e.src ?? SRC, e.take); if (!existsSync(d)) throw new Error(`take missing: ${d} (node tools/reels/capture.mjs ${e.take}${(e.src ?? SRC) === '16:9' ? '' : ` --aspect=${e.src ?? SRC}`})`); return readdirSync(d).filter((f) => f.endsWith('.jpg')).length; };
const takeSeconds = (e) => takeFrames(e) / FPS;
const cueLen = (e) => (e.take ? e.cut[1] : e.seconds ?? CARD_SECONDS[e.card]);
const overlap = (e) => e.fade ?? (e.take && SOFT_CUT > 0 ? SOFT_CUT : 0);
function starts(edit) { const at = {}; let t = 0; for (const e of edit) { at[e.cue] = t; t += cueLen(e); } at.end = t; return at; }
const pieceAt = (edit, T) => { const at = starts(edit); return SCORE.find((p) => { const a = at[p.cue] + (p.at ?? 0), b = p.until === 'end' ? Infinity : at[p.until]; return T > a && T < b; }); };

function snapCuts(edit) {
  const ends = new Set(SCORE.map((p) => p.until));
  for (let k = 0; k < edit.length - 1; k++) {
    const e = edit[k], next = edit[k + 1];
    if (!e.take || !next.take || e.fade || e.snap === false || ends.has(next.cue)) continue;
    const at = starts(edit), T = at[next.cue], p = pieceAt(edit, T);
    if (!p) continue;
    const song = p.from + T - (at[p.cue] + (p.at ?? 0));
    const strong = bars(p.src).onsets.filter(([, w]) => w >= SNAP.strength).map(([t]) => t);
    let best = null;
    for (const o of strong) if (Math.abs(o - song) <= SNAP.reach && (best === null || Math.abs(o - song) < Math.abs(best - song))) best = o;
    if (best === null) continue;
    const room = takeSeconds(e) - e.cut[0] - overlap(e), want = e.cut[1] + (best - song), got = Math.max(0.4, Math.min(want, room));
    e.cut[1] = +got.toFixed(4);
    console.log(`  snap ${e.cue} → ${next.cue}: ${best - song >= 0 ? '+' : ''}${((best - song) * 1000).toFixed(0)} ms (onset ${best.toFixed(2)} s)${Math.abs(got - want) > 1e-3 ? ' · take too short, partly' : ''}`);
  }
}
function fitEdit(edit) {
  for (const p of SCORE) {
    if (!p.fit || p.until === 'end') continue;
    const at = starts(edit), songEnd = p.from + at[p.until] - (at[p.cue] + (p.at ?? 0));
    const grid = bars(p.src).downbeats.filter((_, i) => i % p.fit === 0), target = nearest(grid, songEnd);
    let d = target - songEnd;
    for (let k = edit.findIndex((e) => e.cue === p.until) - 1; k >= 0 && Math.abs(d) > 1e-3 && edit[k].cue !== p.cue; k--) {
      const e = edit[k]; if (!e.take) continue;
      const room = Math.min(e.max ?? SHOT_MOST, takeSeconds(e) - e.cut[0] - overlap(e)) - e.cut[1];
      const c = d > 0 ? Math.min(d, Math.max(0, room)) : Math.max(d, -(e.cut[1] - 0.5));
      e.cut[1] = +(e.cut[1] + c).toFixed(4); d -= c;
    }
    console.log(`  fit ${p.src} → ${p.until}: bar ${target.toFixed(2)} s${Math.abs(d) > 1e-3 ? ` · ${d.toFixed(2)} s short` : ''}`);
  }
}
fitEdit(EDIT); snapCuts(EDIT); fitEdit(EDIT);
// put every cue start on the frame grid (cumulatively), so per-clip rounding can't drift the cuts off the music
{ let t = 0, pf = 0; for (const e of EDIT) { t += cueLen(e); const f = Math.round(t * FPS), len = (f - pf) / FPS; if (e.take) e.cut[1] = len; else e.seconds = len; pf = f; } }
const AT = starts(EDIT);
if (F.cuelog) { for (const e of EDIT) console.log(e.cue.padEnd(5), AT[e.cue].toFixed(2), cueLen(e).toFixed(2), e.take ?? e.card); process.exit(0); }

// ── clips ──
/**
 * Take → clip. `e.over`: transparent card overlays drawn on the take ([{ card: 'note' | …, text, at: s into the cue, seconds }]) —
 * the shorts open on game footage with the disclaimer over it (REELS-PLAN §3), captions such as 「427마리」.
 */
/**
 * The picture graph of a take: [0:v] → [b] (W×H). Normal aspects scale-and-crop. The wide vertical cut ('9:16c') has two layouts:
 *   crop (default): a 9:16 window of the wide frame, centred at e.cx (0..1 of the free width, default .5);
 *     e.hud: [{ from: [x, y, w, h] in the 1920×1080 CSS frame, to: [x, y] on the canvas, scale }] pastes pieces of the desktop HUD
 *     (skills ring, item box) over the crop, so the desktop UI stays on screen.
 *   fit: the whole desktop screen at the full canvas width on a blurred, darkened copy of itself (garage, lobby, results).
 */
function pictureGraph(e) {
  // e.dim (0..1): the footage darkened (and e.blur softened) under an overlay that has to read — the tagline, the logo, the end card
  const tail = `${e.blur ? `gblur=sigma=${e.blur},` : ''}${e.dim ? `eq=brightness=${(-e.dim * 0.5).toFixed(3)}:contrast=${(1 - e.dim * 0.35).toFixed(3)}:saturation=${(1 - e.dim * 0.4).toFixed(3)},` : ''}tpad=stop_mode=clone:stop_duration=10`;
  // e.zoom = [fx, fy, fw]: a window of the take (fractions of its width / height; the window keeps the output aspect) — one wide, sharp take
  // (captured at a high dsf) gives a close cut and a wide one
  const zoom = e.zoom ? `crop=w=trunc(iw*${e.zoom[2]}/2)*2:h=trunc(iw*${e.zoom[2]}*${H}/${W}/2)*2:x=iw*${e.zoom[0]}:y=ih*${e.zoom[1]},` : '';
  if (!WIDE) return `[0:v]${zoom}scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},${tail}[b]`;
  const hud = e.hud ?? [], layout = e.layout ?? 'crop', cx = e.cx ?? 0.5;
  if (layout === 'stack') {
    const boxes = e.stack, K = e.K ?? 1.5, gap = e.gap ?? 28, n = boxes.length, hb = (H - gap * (n - 1) - 2 * (e.margin ?? 120)) / n;
    const g = [`[0:v]split=${n + 1}${['[s0]', ...boxes.map((_, i) => `[t${i}]`)].join('')}`];
    g.push(`[s0]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},boxblur=36:3,eq=brightness=-0.3:saturation=1.1[bg]`);
    let last = '[bg]', y = (H - (hb * n + gap * (n - 1))) / 2 + (e.shift ?? 0); // shift: the stack moved down (px), clear of a label above it
    // e.band = [top, bottom, side] (canvas px): one scale for every box (the pieces of one screen keep their relative size), at most
    // W − 2·side wide, laid one under the other inside [top, H − bottom] and set on its bottom edge — so a table that keeps its size
    // keeps its place from cut to cut while the piece above it grows (the standings under three or four pairings)
    const band = e.band, kk = band && Math.min((W - 2 * band[2]) / Math.max(...boxes.map((b) => b[2])), (H - band[0] - band[1] - gap * (n - 1)) / boxes.reduce((s, b) => s + b[3], 0));
    if (band) y = H - band[1] - (boxes.reduce((s, b) => s + Math.round((b[3] * kk) / 2) * 2, 0) + gap * (n - 1));
    boxes.forEach(([bx, by, bw, bh], i) => {
      const k = band ? kk : Math.min(W / bw, hb / bh), w2 = Math.round((bw * k) / 2) * 2, h2 = Math.round((bh * k) / 2) * 2, slot = band ? h2 : hb;
      g.push(`[t${i}]crop=${Math.round(bw * K)}:${Math.round(bh * K)}:${Math.round(bx * K)}:${Math.round(by * K)},scale=${w2}:${h2}:flags=lanczos[u${i}]`);
      g.push(`${last}[u${i}]overlay=${Math.round((W - w2) / 2)}:${Math.round(y + (slot - h2) / 2)}[o${i}]`);
      last = `[o${i}]`;
      // e.mark (box e.markBox, default 0, in the frame's units): an outline round one row of it — the standings' first place
      if (i === (e.markBox ?? 0) && e.mark) {
        const [mx, my, mw, mh] = e.mark, t = 6;
        g.push(`${last}drawbox=x=${Math.round((W - w2) / 2 + (mx - bx) * k) - t}:y=${Math.round(y + (slot - h2) / 2 + (my - by) * k) - t}:w=${Math.round(mw * k) + 2 * t}:h=${Math.round(mh * k) + 2 * t}:color=0xffd34d:t=${t}[m${i}]`);
        last = `[m${i}]`;
      }
      y += slot + gap;
    });
    g.push(`${last}${tail}[b]`);
    return g.join(';');
  }
  const pieces = hud.length + (layout === 'crop' ? 1 : 2); // c (+ bg) + one per HUD piece
  const outs = Array.from({ length: pieces }, (_, i) => `[s${i}]`);
  // e.zoom on the vertical cut: a 9:16 window of the take (same fractions as above) before the layout — a close, full-screen cut
  const g = [`[0:v]${zoom}split=${pieces}${outs.join('')}`];
  if (layout === 'crop') {
    const cw = 'trunc(ih*9/16/2)*2';
    g.push(`[s0]crop=w=${cw}:h=ih:x=(iw-${cw})*${cx}:y=0,scale=${W}:${H}:flags=lanczos[k0]`);
  } else {
    // fit: the whole screen at full width; mid: a wider window (e.wf of the frame width, default .5) at full width so an action and
    // the kart beside it both stay in view. The rest of the canvas is a blurred, darkened copy of the frame.
    const cw = layout === 'fit' ? 'iw' : `trunc(iw*${e.wf ?? 0.5}/2)*2`;
    g.push(`[s0]scale=${W}:${H}:force_original_aspect_ratio=increase:flags=lanczos,crop=${W}:${H},boxblur=36:3,eq=brightness=-0.22:saturation=1.1[bg]`);
    g.push(`[s1]crop=w=${cw}:h=ih:x=(iw-${cw})*${cx}:y=0,scale=${W}:-2:flags=lanczos[fg]`);
    g.push('[bg][fg]overlay=0:(H-h)/2[k0]');
  }
  let last = '[k0]';
  // e.mask: [[x, y, w, h, colour]] solid boxes on the canvas (px) under the HUD pieces — e.g. the cropped top bar's stray fragments
  if (e.mask?.length) { g.push(`[k0]${e.mask.map(([x, y, w, h, c]) => `drawbox=x=${x}:y=${y}:w=${w}:h=${h}:color=${c ?? '0x161b29'}:t=fill`).join(',')}[km]`); last = '[km]'; }
  const first = layout === 'crop' ? 1 : 2;
  for (const [i, h] of hud.entries()) {
    const [x, y, w, hh] = h.from, sc = h.scale ?? 1, K = 1.5;
    g.push(`[s${first + i}]crop=${Math.round(w * K)}:${Math.round(hh * K)}:${Math.round(x * K)}:${Math.round(y * K)},scale=${Math.round(w * sc)}:${Math.round(hh * sc)}:flags=lanczos${h.dim ? `,eq=brightness=${h.dim}` : ''},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*lte(pow(max(abs(X-W/2)-(W/2-18),0),2)+pow(max(abs(Y-H/2)-(H/2-18),0),2),324)'[p${i}]`);
    g.push(`${last}[p${i}]overlay=${h.to[0]}:${h.to[1]}:format=auto[k${i + 1}]`);
    last = `[k${i + 1}]`;
  }
  g.push(`${last}${tail}[b]`);
  return g.join(';');
}
async function takeClip(page, e, file) {
  const dir = takeDir(e.src ?? SRC, e.take), first = Math.round(e.cut[0] * FPS), n = Math.round((cueLen(e) + overlap(e)) * FPS), have = takeFrames(e) - first;
  if (have < n) { const msg = `${e.cue} ${e.take}: ${have} frames left, ${n} needed — the clip would end on a frozen frame`; if (!F['allow-freeze']) throw new Error(msg); console.log(`  ⚠ ${msg}`); }
  // e.use: seconds of the take to use; the clip's last frame is held after that (the roll-call: the next species is already in hand one beat later)
  const ins = ['-framerate', String(FPS), '-start_number', String(first), ...(e.use ? ['-t', e.use.toFixed(3)] : []), '-i', resolve(dir, '%05d.jpg')];
  let pic = pictureGraph(e);
  if (e.freeze) {
    const K = Math.round(e.freeze[0] * FPS), N = e.freeze[1];
    pic = `[0:v]split=3[f0][f1][f2];[f0]trim=end_frame=${K},setpts=PTS-STARTPTS[x0];[f1]trim=start_frame=${K}:end_frame=${K + 1},setpts=PTS-STARTPTS,loop=loop=${N - 1}:size=1:start=0[x1];[f2]trim=start_frame=${K + 1},setpts=PTS-STARTPTS[x2];[x0][x1][x2]concat=n=3:v=1:a=0[fz];${pic.replaceAll('[0:v]', '[fz]')}`;
  }
  if (!e.over?.length) { ff([...ins, '-frames:v', String(n), '-filter_complex', `${pic};[b]scale=out_range=tv,format=yuv420p[out]`, '-map', '[out]', ...ENC, file]); return; }
  const g = [pic, '[b]format=rgba[v0]'];
  for (const [k, o] of e.over.entries()) {
    const odir = resolve(WORK, `over-${e.cue}-${k}`), on = Math.round((o.seconds ?? CARD_SECONDS[o.card] ?? 2) * FPS);
    await renderCard(page, { card: o.card, text: o.text, sub: o.sub, pos: o.pos, beat: o.beat, art: o.art, enter: o.enter }, o.seconds ?? CARD_SECONDS[o.card] ?? 2, on, odir, true);
    ins.push('-framerate', String(FPS), '-i', resolve(odir, 'c-%04d.png'));
    g.push(`[${k + 1}:v]format=rgba,setpts=PTS+${(o.at ?? 0).toFixed(3)}/TB[o${k}]`, `[v${k}][o${k}]overlay=0:0:eof_action=pass[v${k + 1}]`);
  }
  g.push(`[v${e.over.length}]scale=out_range=tv,format=yuv420p[out]`);
  ff([...ins, '-filter_complex', g.join(';'), '-map', '[out]', '-frames:v', String(n), ...ENC, file]);
}
/** Card frames (PNG, transparent when `clear`) → dir/c-0000.png … */
async function renderCard(page, e, cue, n, dir, clear = false) {
  rmSync(dir, { recursive: true, force: true }); ensure(dir);
  await page.setContent(cardPage(e.card, W, H, { text: e.text, sub: e.sub, seconds: cue, pos: e.pos, beat: e.beat, art: e.art, clear, enter: e.enter ?? true }), { waitUntil: 'load' });
  await page.evaluate(() => document.fonts.ready);
  for (let i = 0; i < n; i++) {
    await page.evaluate((t) => new Promise((done) => { window.draw(t); requestAnimationFrame(() => requestAnimationFrame(done)); }), Math.min(i / FPS, cue - 1e-3));
    await page.screenshot({ path: resolve(dir, `c-${String(i).padStart(4, '0')}.png`), omitBackground: clear });
  }
}
async function cardClip(page, e, file) {
  const cue = cueLen(e), n = Math.round((cue + overlap(e)) * FPS), dir = resolve(WORK, `card-${e.cue}`);
  await renderCard(page, e, cue, n, dir);
  ff(['-framerate', String(FPS), '-i', resolve(dir, 'c-%04d.png'), '-frames:v', String(n), '-vf', 'scale=out_range=tv,format=yuv420p', ...ENC, file]);
}

console.log(`${EDIT_NAME} ${ASPECT}: ${AT.end.toFixed(2)} s, ${EDIT.length} cues`);
const clips = [];
{
  const needCards = EDIT.some((e) => e.card || e.over?.length);
  const browser = needCards ? await launchBrowser() : null, page = browser ? await browser.newPage({ viewport: { width: W, height: H } }) : null;
  if (page) await mirrorRaw(page);
  try {
    for (const [i, e] of EDIT.entries()) {
      const file = resolve(WORK, `${String(i).padStart(2, '0')}-${e.cue}.mp4`);
      if (e.take) await takeClip(page, e, file); else await cardClip(page, e, file);
      clips.push(file);
    }
  } finally { await browser?.close(); }
}

// ── join + flashes ──
const video = resolve(WORK, 'video.mp4');
{
  const ins = clips.flatMap((f) => ['-i', f]);
  const g = clips.map((_, i) => `[${i}:v]fps=${FPS},settb=AVTB,setpts=PTS-STARTPTS,setsar=1,format=yuv420p[s${i}]`);
  let last = '[s0]', t = cueLen(EDIT[0]);
  for (let i = 1; i < clips.length; i++) {
    const ov = overlap(EDIT[i - 1]), lab = `[j${i}]`;
    g.push(ov > 0 ? `${last}[s${i}]xfade=transition=fade:duration=${ov.toFixed(3)}:offset=${t.toFixed(3)}${lab}` : `${last}[s${i}]concat=n=2:v=1:a=0${lab}`);
    last = lab; t += cueLen(EDIT[i]);
  }
  let k = clips.length;
  for (const e of EDIT.filter((x) => x.flash)) {
    const peak = AT[e.cue], up = Math.min(0.08, peak), down = typeof e.flash === 'number' ? e.flash : 0.35, a = peak - up;
    ins.push('-f', 'lavfi', '-t', (peak + down + 0.1).toFixed(3), '-i', `color=white:s=${W}x${H}:r=${FPS}`);
    g.push(`[${k}:v]format=rgba,fade=t=in:st=${a.toFixed(3)}:d=${Math.max(up, 1 / FPS).toFixed(3)}:alpha=1,fade=t=out:st=${peak.toFixed(3)}:d=${down}:alpha=1[w${k}]`);
    g.push(`${last}[w${k}]overlay=0:0:eof_action=pass:enable='between(t,${a.toFixed(3)},${(peak + down).toFixed(3)})'[f${k}]`);
    last = `[f${k}]`; k++;
  }
  g.push(`${last}format=yuv420p[v]`);
  ff([...ins, '-filter_complex', g.join(';'), '-map', '[v]', '-t', AT.end.toFixed(3), ...ENC, '-movflags', '+faststart', video]);
}
writeFileSync(resolve(WORK, 'stamps.txt'), EDIT.map((e) => `${e.cue} ${AT[e.cue].toFixed(3)} ${e.take ?? e.card}`).join('\n'));
ensure(resolve(OUT, 'out'));
const base = resolve(OUT, 'out', `pokemon-aegis-${EDIT_NAME}-${AK}`);
copyFileSync(video, `${base}-nomusic.mp4`);

// ── music ──
if (SCORE.length) {
  SCORE.forEach((p, i) => { if (p.cont) { const q = SCORE[i - 1]; p.from = q.from + (AT[p.cue] + (p.at ?? 0)) - (AT[q.cue] + (q.at ?? 0)); } });
  const total = duration(video), srcs = [...new Set(SCORE.map((p) => p.src))];
  const ins = srcs.flatMap((s) => ['-i', resolve(MUSIC, `${s}.wav`)]);
  const g = SCORE.map((p, i) => {
    const t0 = AT[p.cue] + (p.at ?? 0), t1 = p.until === 'end' ? total : AT[p.until], len = t1 - t0, fo = p.fadeOut ?? 0.05;
    const f = [`atrim=start=${p.from.toFixed(3)}:duration=${len.toFixed(3)}`, 'asetpts=PTS-STARTPTS', 'aformat=sample_rates=48000:channel_layouts=stereo'];
    if (p.fadeIn) f.push(`afade=t=in:d=${p.fadeIn}:curve=qsin`);
    f.push(`afade=t=out:st=${Math.max(0, len - fo).toFixed(3)}:d=${fo}:curve=qsin`, `adelay=${Math.round(t0 * 1000)}:all=1`);
    console.log(`  music ${p.src} ${p.from.toFixed(2)}–${(p.from + len).toFixed(2)} s at ${t0.toFixed(2)} s`);
    return `[${srcs.indexOf(p.src)}:a]${f.join(',')}[m${i}]`;
  });
  // a silent bed as long as the film leads the mix (duration=first): amix of delayed pieces alone dropped the leading delay and
  // the tail pad, so the music ran early and -shortest cut the picture (found on the 2026-11-23 final)
  ins.push('-f', 'lavfi', '-t', total.toFixed(3), '-i', 'anullsrc=r=48000:cl=stereo');
  g.push(`[${srcs.length}:a]${SCORE.map((_, i) => `[m${i}]`).join('')}amix=inputs=${SCORE.length + 1}:normalize=0:duration=first[a]`);
  const wav = resolve(WORK, 'mix.wav');
  ff([...ins, '-filter_complex', g.join(';'), '-map', '[a]', '-c:a', 'pcm_f32le', wav]);
  // one gain to −14 LUFS, then a limiter for the peaks (measured on the faded-in film, including the silent disclaimer)
  // The limiter runs 4× oversampled (a 48 kHz limiter let inter-sample peaks and the AAC encode through: +1.1 dBTP on the
  // 2026-12-07 cut); limiting pulls the loudness down a little, so the gain is corrected once from the measured file.
  const final = `${base}.mp4`;
  let gain = -14 - lufs(wav).i, m;
  for (let pass = 0; pass < 2; pass++) {
    ff(['-i', video, '-i', wav, '-filter_complex', `[1:a]volume=${gain.toFixed(2)}dB,aresample=192000,alimiter=limit=0.75:level=false:attack=2:release=60,aresample=48000[a]`, '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart', '-shortest', final]);
    m = lufs(final);
    if (Math.abs(m.i + 14) < 0.3) break;
    gain += -14 - m.i;
  }
  console.log(`  loudness ${m.i} LUFS (target −14), true peak ${m.truePeak} dBFS, gain ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB`);
  console.log(`→ ${final}\n→ ${base}-nomusic.mp4`);
} else console.log(`→ ${base}-nomusic.mp4`);
