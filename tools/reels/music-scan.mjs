// Scans the whole 57-min mix (assets-src/audio/dj-pikachu.m4a, via the 8 kHz mono cache ../games-post/pokemon-aegis/work/music/mix8k.f32) for the two
// kinds of piece the Aegis promo needs, and measures how well one joins the other.
//   node tools/reels/music-scan.mjs scan                 → ../games-post/pokemon-aegis/work/music/scan.json  (per-2s loudness / brightness / onset density, quiet stretches, drops)
//   node tools/reels/music-scan.mjs chroma <t0> <t1>     → 12-bin chroma (key) + brightness of that window
//   node tools/reels/music-scan.mjs join <quietEnd> <dropStart> → chroma correlation (best transposition) between the last 6 s before quietEnd and the 6 s from dropStart
// (the game itself streams this mix from 0:00 in 5-min chunks — src/services/SoundService.ts — so the first minutes ARE the sound of a fresh session.)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OUT, ROOT, ensure, ffOut, flags } from './lib.mjs';

const SR = 8000;
const CACHE = resolve(OUT, 'music/mix8k.f32');
function mix() {
  if (!existsSync(CACHE)) { ensure(resolve(OUT, 'music')); const pcm = ffOut(['-i', resolve(ROOT, 'assets-src/audio/dj-pikachu.m4a'), '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-']); writeFileSync(CACHE, pcm); }
  const b = readFileSync(CACHE);
  return new Float32Array(b.buffer, b.byteOffset, b.length / 4);
}
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) { let cr = 1, ci = 0; for (let k = 0; k < len / 2; k++) { const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t; } }
  }
}
/** 12-bin chroma of x[from..to) (samples): 4096-point frames, 55–1760 Hz, power-weighted, normalised. */
export function chroma(x, from, to) {
  const N = 4096, c = new Float64Array(12), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  for (let s = from; s + N <= to; s += N / 2) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[s + i] * win[i];
    fft(re, im);
    for (let k = 1; k < N / 2; k++) {
      const f = (k * SR) / N; if (f < 55 || f > 1760) continue;
      const midi = 69 + 12 * Math.log2(f / 440), pc = ((Math.round(midi) % 12) + 12) % 12;
      c[pc] += re[k] * re[k] + im[k] * im[k];
    }
  }
  const sum = c.reduce((a, b) => a + b, 0) || 1;
  return Array.from(c, (v) => v / sum);
}
const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const MAJ = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88], MIN = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];
const corr = (a, b) => { const ma = a.reduce((s, v) => s + v, 0) / 12, mb = b.reduce((s, v) => s + v, 0) / 12; let n = 0, da = 0, db = 0; for (let i = 0; i < 12; i++) { n += (a[i] - ma) * (b[i] - mb); da += (a[i] - ma) ** 2; db += (b[i] - mb) ** 2; } return n / Math.sqrt(da * db || 1); };
export function key(c) { let best = { r: -2 }; for (let k = 0; k < 12; k++) for (const [mode, prof] of [['maj', MAJ], ['min', MIN]]) { const r = corr(c, prof.map((_, i) => prof[(i - k + 12) % 12])); if (r > best.r) best = { r, name: `${NOTES[k]} ${mode}` }; } return best; }
const sh = (c, k) => c.map((_, i) => c[(i - k + 12) % 12]);

const F = flags(), cmd = F._[0];
const MAIN = /music-scan\.mjs$/.test(process.argv[1] ?? '');
const x = MAIN ? mix() : null;
const at = (t) => Math.round(t * SR);
if (!MAIN) { /* imported for chroma() / key() */ } else if (cmd === 'scan') {
  const HOP = 2, n = Math.floor(x.length / SR / HOP), rows = [];
  for (let i = 0; i < n; i++) {
    let e = 0, d = 0; const a = i * HOP * SR, b = a + HOP * SR;
    for (let s = a; s < b; s++) { e += x[s] * x[s]; if (s > a) { const df = x[s] - x[s - 1]; d += df * df; } }
    const rms = Math.sqrt(e / (b - a)), bright = Math.sqrt(d / e || 0); // bright: first-difference energy ratio ≈ spectral centroid proxy
    rows.push({ t: i * HOP, db: +(20 * Math.log10(rms + 1e-9)).toFixed(1), br: +bright.toFixed(2) });
  }
  // quiet: ≥ 16 s where db ≤ (track median − 8)
  const med = rows.map((r) => r.db).sort((a, b) => a - b)[rows.length >> 1];
  const quiet = []; let s = null;
  rows.forEach((r, i) => { const q = r.db <= med - 6; if (q && s === null) s = i; if ((!q || i === rows.length - 1) && s !== null) { if ((i - s) * HOP >= 16) quiet.push({ from: s * HOP, to: i * HOP, db: +(rows.slice(s, i).reduce((a, r2) => a + r2.db, 0) / (i - s)).toFixed(1) }); s = null; } });
  // drops: the 8 s before is ≥ 5 dB quieter than the 8 s after, and after is loud (≥ median)
  const drops = [];
  for (let i = 4; i < rows.length - 4; i++) {
    const before = rows.slice(i - 4, i).reduce((a, r) => a + r.db, 0) / 4, after = rows.slice(i, i + 4).reduce((a, r) => a + r.db, 0) / 4;
    if (after - before >= 5 && after >= med - 1 && (drops.length === 0 || i * HOP - drops.at(-1).t > 20)) drops.push({ t: i * HOP, before: +before.toFixed(1), after: +after.toFixed(1), jump: +(after - before).toFixed(1) });
  }
  writeFileSync(resolve(OUT, 'music/scan.json'), JSON.stringify({ median: med, quiet, drops, rows }));
  console.log(`median ${med} dB · ${quiet.length} quiet stretches · ${drops.length} drops`);
  console.log('quiet:', quiet.slice(0, 40).map((q) => `${q.from}-${q.to}s(${q.db})`).join('  '));
  console.log('drops:', drops.map((d) => `${d.t}s(${d.before}→${d.after})`).join('  '));
} else if (cmd === 'chroma') {
  const [t0, t1] = [Number(F._[1]), Number(F._[2])], c = chroma(x, at(t0), at(t1)), k = key(c);
  console.log(`${t0}–${t1}s key ${k.name} (r=${k.r.toFixed(2)}) chroma ${c.map((v) => v.toFixed(2)).join(' ')}`);
} else if (cmd === 'bands') {
  // per-second energy (dB) in low 30–150 Hz (kick/bass) · mid 150–1500 · high 1500–4000, over [t0, t1)
  const [t0, t1] = [Number(F._[1]), Number(F._[2])], N = 4096, win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI) / N * i));
  const rows = [];
  for (let t = t0; t < t1; t += Number(F.step ?? 1)) {
    const e = [0, 0, 0];
    for (let s = at(t); s + N <= at(t + 1); s += N / 2) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[s + i] * win[i]; fft(re, im); for (let k = 1; k < N / 2; k++) { const f = (k * SR) / N, p = re[k] * re[k] + im[k] * im[k]; if (f >= 30 && f < 150) e[0] += p; else if (f >= 150 && f < 1500) e[1] += p; else if (f >= 1500 && f < 4000) e[2] += p; } }
    rows.push(`${t}:${e.map((v) => (10 * Math.log10(v + 1e-9)).toFixed(0)).join('/')}`);
  }
  console.log(`low/mid/high dB per second: ${rows.join(' ')}`);
} else if (cmd === 'kick') {
  // low band (30–150 Hz) energy in 1024-sample frames (128 ms, hop 32 ms) over [t0, t1): prints the frame where it first jumps > 15 dB over the previous 0.5 s
  const [t0, t1] = [Number(F._[1]), Number(F._[2])], N = 1024, win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI) / N * i));
  const E = [], T = [];
  for (let s = at(t0); s + N <= at(t1); s += 256) { const re = new Float64Array(N), im = new Float64Array(N); for (let i = 0; i < N; i++) re[i] = x[s + i] * win[i]; fft(re, im); let e = 0; for (let k = 1; k < N / 2; k++) { const f = (k * SR) / N; if (f >= 30 && f < 150) e += re[k] * re[k] + im[k] * im[k]; } E.push(10 * Math.log10(e + 1e-9)); T.push((s + N / 2) / SR); }
  const hits = [];
  for (let i = 16; i < E.length; i++) { const before = Math.max(...E.slice(i - 16, i - 2)); if (E[i] - before > 15 && E[i] > 40 && (hits.length === 0 || T[i] - hits.at(-1) > 0.4)) hits.push(+T[i].toFixed(2)); }
  console.log(`low-band entries in ${t0}-${t1}s: ${hits.join(' ')}`);
} else if (cmd === 'join') {
  const [qe, ds] = [Number(F._[1]), Number(F._[2])], len = Number(F.len ?? 6);
  const a = chroma(x, at(qe - len), at(qe)), b = chroma(x, at(ds), at(ds + len));
  let best = { k: 0, r: -2 }; for (let k = 0; k < 12; k++) { const r = corr(a, sh(b, k)); if (r > best.r) best = { k, r }; }
  console.log(`quiet end ${qe}s [${key(a).name}] → drop ${ds}s [${key(b).name}]: chroma r(0 st)=${corr(a, b).toFixed(2)} · best transposition ${best.k} st (r=${best.r.toFixed(2)})`);
} else console.log('scan | chroma <t0> <t1> | join <quietEnd> <dropStart> [--len=6]');
export { mix, SR };
