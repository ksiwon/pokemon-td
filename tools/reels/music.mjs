// Song preparation for assemble.mjs: the game's own BGM (assets-src/audio/dj-pikachu.m4a, the 57-min mix the game streams in 5-min
// chunks) — a window of it decoded to a 48 kHz stereo WAV, and where cuts may land measured on it.
//   node tools/reels/music.mjs --name=drop31 --from=1842 --to=1950
//   → ../games-post/pokemon-aegis/work/music/<name>.wav + music/bars/<name>.json { tempo, beat, onsets: [[t, strength]], beats, downbeats, phrases4 }
// Onsets: spectral flux (1024-point frames, 512 hop at 22.05 kHz), half-wave rectified, peaks above a moving median; strength is
// normalised to 0..1 (snapCuts uses strength >= 0.35). Beats: tempo from the onset envelope's autocorrelation (80–180 BPM), phase from
// the comb with the most energy; downbeats: the beat phase (of 4) with the strongest onsets. (Ported from pokekart tooling/reels.)
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OUT, ROOT, ensure, ff, ffOut, flags } from './lib.mjs';

const F = flags();
const SRC = resolve(ROOT, F.src ?? 'assets-src/audio/dj-pikachu.m4a');
ensure(resolve(OUT, 'music/bars'));

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (-2 * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}

export function analyse(file) {
  const SR = 22050, N = 1024, HOP = 512;
  const pcm = ffOut(['-i', file, '-ac', '1', '-ar', String(SR), '-f', 'f32le', '-']);
  const x = new Float32Array(pcm.buffer, pcm.byteOffset, pcm.length / 4);
  const frames = Math.floor((x.length - N) / HOP), win = Float64Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
  let prev = new Float64Array(N / 2); const flux = new Float64Array(frames);
  for (let f = 0; f < frames; f++) {
    const re = new Float64Array(N), im = new Float64Array(N);
    for (let i = 0; i < N; i++) re[i] = x[f * HOP + i] * win[i];
    fft(re, im);
    const mag = new Float64Array(N / 2);
    let s = 0;
    for (let k = 1; k < N / 2; k++) { mag[k] = Math.log1p(100 * Math.hypot(re[k], im[k])); const d = mag[k] - prev[k]; if (d > 0) s += d; }
    flux[f] = s; prev = mag;
  }
  const dt = HOP / SR;
  // peaks above a local median + offset
  const onsets = [];
  const max = Math.max(...flux);
  for (let f = 3; f < frames - 3; f++) {
    const lo = Math.max(0, f - 20), hi = Math.min(frames, f + 20), seg = Array.from(flux.subarray(lo, hi)).sort((a, b) => a - b), med = seg[seg.length >> 1];
    if (flux[f] > med * 1.3 && flux[f] >= Math.max(flux[f - 1], flux[f + 1], flux[f - 2], flux[f + 2]) && flux[f] > 0.08 * max) onsets.push([+(f * dt).toFixed(3), +((flux[f] - med) / max).toFixed(3)]);
  }
  const top = Math.max(...onsets.map((o) => o[1]), 1e-9);
  for (const o of onsets) o[1] = +(o[1] / top).toFixed(3);
  // tempo: autocorrelation of the onset envelope (mean removed), 80–180 BPM
  const env = Float64Array.from(flux, (v) => v); const mean = env.reduce((a, b) => a + b, 0) / env.length; for (let i = 0; i < env.length; i++) env[i] = Math.max(0, env[i] - mean);
  let bestLag = 0, bestR = -Infinity;
  for (let lag = Math.round(60 / 180 / dt); lag <= Math.round(60 / 80 / dt); lag++) { let r = 0; for (let i = 0; i + lag < env.length; i++) r += env[i] * env[i + lag]; r /= env.length - lag; if (r > bestR) { bestR = r; bestLag = lag; } }
  // refine the period with the comb over the whole song (fractional lag)
  let beat = bestLag * dt, bestPhase = 0, bestE = -Infinity;
  for (let p = beat * 0.97; p <= beat * 1.03; p += beat * 0.0005) for (let ph = 0; ph < p; ph += dt) { let e = 0; for (let t = ph; t < env.length * dt; t += p) e += env[Math.round(t / dt)] ?? 0; if (e > bestE) { bestE = e; bestPhase = ph; beat = p; } }
  const total = x.length / SR, beats = [];
  for (let t = bestPhase; t < total; t += beat) beats.push(+t.toFixed(3));
  const strengthAt = (t) => { let s = 0; for (const [o, w] of onsets) if (Math.abs(o - t) < 0.05) s += w; return s; };
  let dPhase = 0, dBest = -Infinity;
  for (let k = 0; k < 4; k++) { let s = 0; for (let i = k; i < beats.length; i += 4) s += strengthAt(beats[i]); if (s > dBest) { dBest = s; dPhase = k; } }
  const downbeats = beats.filter((_, i) => i % 4 === dPhase);
  return { tempo: +(60 / beat).toFixed(2), beat: +beat.toFixed(4), duration: +total.toFixed(3), onsets, beats, downbeats, phrases4: downbeats.filter((_, i) => i % 4 === 0), phrases8: downbeats.filter((_, i) => i % 8 === 0) };
}

if (/music\.mjs$/.test(process.argv[1] ?? '')) {
  const name = F.name ?? 'song', from = Number(F.from ?? 0), to = Number(F.to ?? from + 120);
  const wav = resolve(OUT, 'music', `${name}.wav`);
  ff(['-ss', String(from), '-to', String(to), '-i', SRC, '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', wav]);
  const a = analyse(wav);
  writeFileSync(resolve(OUT, 'music/bars', `${name}.json`), JSON.stringify({ src: SRC, from, to, ...a }));
  console.log(`${name} (${from}–${to}s of ${SRC}) → ${wav}
  ${a.duration}s · ${a.tempo} BPM (beat ${a.beat}s) · ${a.onsets.length} onsets (${a.onsets.filter((o) => o[1] >= 0.35).length} strong) · downbeats from ${a.downbeats[0]}s`);
}
