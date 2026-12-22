// Frame-level review of an assembled promo (REELS-PLAN §0 "완성 뒤 프레임 단위 검토") or of raw takes.
//   node tools/reels/review.mjs [--edit=test] [--aspect=16:9] [--fps=3.5]
//     → ../games-post/pokemon-aegis/work/review/<edit>-<aspect>-sheet.jpg     contact sheet, `fps` frames per second, time + cue on each tile
//       ../games-post/pokemon-aegis/work/review/<edit>-<aspect>-cuts.jpg      every cut: last frame before | first frame after
//       console: frozen runs (≥ 3 identical frames) and whether any sits within 3 frames of a cut head or tail, one-frame flashes
//   node tools/reels/review.mjs --takes t-go t-drift [--aspect=9:16]   frozen / jumping frames inside raw takes
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FPS, OUT, aspectKey, duration, ensure, ff, ffOut, flags, labelFont, takeDir } from './lib.mjs';

const F = flags();
const ASPECT = F.aspect ?? '16:9', AK = aspectKey(ASPECT), P = ASPECT === '9:16' || ASPECT === '9:16c';
const font = labelFont(), fontArg = font ? `fontfile='${font}':` : '';
const dir = ensure(resolve(OUT, 'review'));
const [GW, GH] = P ? [54, 96] : [96, 54];

/** Mean absolute grey difference between consecutive frames (0..255), from a video or an image sequence. */
function diffs(input, pre = []) {
  const raw = ffOut([...pre, '-i', input, '-vf', `scale=${GW}:${GH},format=gray`, '-f', 'rawvideo', '-']);
  const n = raw.length / (GW * GH), out = [], bright = [];
  for (let f = 0; f < n; f++) {
    let s = 0, b = 0;
    for (let i = 0; i < GW * GH; i++) { const v = raw[f * GW * GH + i]; b += v; if (f) s += Math.abs(v - raw[(f - 1) * GW * GH + i]); }
    bright.push(b / (GW * GH)); if (f) out.push(s / (GW * GH));
  }
  return { d: out, bright, n };
}
const frozenRuns = (d, eps = 0.05, min = 3) => { const runs = []; let a = -1; d.forEach((x, i) => { if (x < eps) { if (a < 0) a = i; } else { if (a >= 0 && i - a + 1 >= min) runs.push([a, i]); a = -1; } }); if (a >= 0 && d.length - a + 1 >= min) runs.push([a, d.length]); return runs; };

if (F.takes) {
  for (const id of F._) {
    const td = takeDir(ASPECT, id);
    const { d, n } = diffs(resolve(td, '%05d.jpg'), ['-framerate', String(FPS)]);
    const med = [...d].sort((a, b) => a - b)[d.length >> 1] ?? 0;
    const runs = frozenRuns(d), jumps = d.map((x, i) => [i + 1, x]).filter(([, x]) => x > Math.max(25, med * 6));
    const meta = existsSync(resolve(td, 'frames.json')) ? JSON.parse(readFileSync(resolve(td, 'frames.json'), 'utf8')) : null;
    console.log(`${id.padEnd(10)} ${n} frames · median change ${med.toFixed(2)} · frozen runs ${runs.length ? runs.map(([a, b]) => `${a}–${b}`).join(' ') : 'none'} · jumps ${jumps.length ? jumps.slice(0, 6).map(([f, x]) => `${f}(${x.toFixed(0)})`).join(' ') : 'none'}${meta ? ` · captured ${meta.captureFps} frames/s` : ''}`);
  }
  process.exit(0);
}

const EDIT = F.edit ?? 'main';
const video = resolve(OUT, 'out', `pokemon-aegis-${EDIT}-${AK}${F.nomusic ? '-nomusic' : ''}.mp4`);
const stampsFile = resolve(OUT, 'work', `${EDIT}-${AK}`, 'stamps.txt');
const stamps = readFileSync(stampsFile, 'utf8').trim().split('\n').map((l) => { const [cue, t, what] = l.split(' '); return { cue, t: Number(t), what }; });
const total = duration(video), rate = Number(F.fps ?? 3.5);

// contact sheet: time and the cue under each tile
const n = Math.ceil(total * rate), cols = P ? 10 : 7, rows = Math.ceil(n / cols), tw = P ? 216 : 384;
const label = `drawtext=${fontArg}text='%{pts\\:hms}':x=6:y=6:fontsize=${P ? 15 : 18}:fontcolor=yellow:box=1:boxcolor=black@0.6`;
const cueLabels = stamps.map((s, i) => `drawtext=${fontArg}text='${s.cue} ${s.what.replace(/[':]/g, '')}':x=6:y=h-th-6:fontsize=${P ? 14 : 16}:fontcolor=white:box=1:boxcolor=black@0.6:enable='between(t\\,${s.t.toFixed(3)}\\,${(stamps[i + 1]?.t ?? total + 1).toFixed(3)})'`);
const sheet = resolve(dir, `${EDIT}-${AK}-sheet.jpg`);
ff(['-i', video, '-vf', [`fps=${rate}`, `scale=${tw}:-2`, label, ...cueLabels, `tile=${cols}x${rows}:padding=2:color=black`].join(','), '-frames:v', '1', '-q:v', '3', sheet]);
console.log(`sheet ${n} frames at ${rate}/s → ${sheet}`);

// cut boundaries: last frame of the outgoing cue | first frame of the incoming one
const cuts = resolve(dir, `${EDIT}-${AK}-cuts.jpg`), ins = [], g = [];
stamps.slice(1).forEach((s, i) => {
  const f = Math.round(s.t * FPS);
  for (const [k, t] of [[0, (f - 1) / FPS], [1, f / FPS]]) {
    // input -ss keeps the first frame whose pts >= the seek time: aim a hair before the frame wanted
    ins.push('-ss', Math.max(0, t - 0.004).toFixed(4), '-i', video);
    g.push(`[${ins.length / 4 - 1}:v]trim=end_frame=1,scale=${tw}:-2,drawtext=${fontArg}text='${k ? '▶' : ''}${s.cue} ${t.toFixed(2)}':x=6:y=6:fontsize=16:fontcolor=yellow:box=1:boxcolor=black@0.6[c${i * 2 + k}]`);
  }
});
const m = (stamps.length - 1) * 2;
if (m) {
  const th = Math.round(tw * (P ? 16 / 9 : 9 / 16));
  g.push(`${Array.from({ length: m }, (_, i) => `[c${i}]`).join('')}xstack=inputs=${m}:layout=${Array.from({ length: m }, (_, i) => `${(i % 2) * tw}_${Math.floor(i / 2) * th}`).join('|')}:fill=black`);
  ff([...ins, '-filter_complex', g.join(';'), '-frames:v', '1', '-q:v', '3', cuts]);
  console.log(`cuts → ${cuts}`);
}

// frozen frames and one-frame flashes
const { d, bright } = diffs(video);
const runs = frozenRuns(d);
const nearCut = (f) => stamps.slice(1).some((s) => Math.abs(f - Math.round(s.t * FPS)) <= 3);
const cueOf = (f) => [...stamps].reverse().find((x) => x.t * FPS <= f + 1e-6) ?? stamps[0];
const isTake = (c) => !/^(disclaimer|note|line|white|black|wordmark|promo)$/.test(c.what);
// a still card (disclaimer, line) is meant to hold; frozen GAME frames are what the rule forbids (worst at a cut head or tail)
const fr = runs.map(([a, b]) => { const c = cueOf(a); const tag = isTake(c) ? (nearCut(a) || nearCut(b) ? ' ⚠ frozen game frames at a cut' : ' ⚠ frozen game frames') : ' (card hold)'; return `${(a / FPS).toFixed(2)}–${(b / FPS).toFixed(2)} s ${c.cue}${tag}`; });
console.log(`frozen runs (≥3 identical frames): ${fr.length ? fr.join(', ') : 'none'}`);
const blips = [];
for (let i = 1; i < bright.length - 1; i++) if (Math.abs(bright[i] - bright[i - 1]) > 60 && Math.abs(bright[i + 1] - bright[i]) > 60 && (bright[i] - bright[i - 1]) * (bright[i + 1] - bright[i]) < 0) blips.push((i / FPS).toFixed(2));
console.log(`one-frame brightness blips: ${blips.length ? blips.join(', ') : 'none'}`);
console.log(`cut changes: ${stamps.slice(1).map((s) => { const f = Math.round(s.t * FPS); return `${s.cue}@${s.t.toFixed(2)} Δ${(d[f - 1] ?? 0).toFixed(0)}`; }).join(' · ')}`);
