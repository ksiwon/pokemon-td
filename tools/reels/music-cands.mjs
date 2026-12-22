// Measures candidate stretches of the mix: tempo / downbeats (music.mjs analyse), onset density, key (music-scan chroma).
//   node tools/reels/music-cands.mjs name:from:to [name:from:to …]   → ../games-post/pokemon-aegis/work/music/<name>.wav + bars/<name>.json, and one line each
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OUT, ROOT, ff, flags } from './lib.mjs';
import { analyse } from './music.mjs';
import { chroma, key, mix, SR } from './music-scan.mjs';

const F = flags(), x = mix();
for (const spec of F._) {
  const [name, a, b] = spec.split(':'), from = Number(a), to = Number(b);
  const wav = resolve(OUT, 'music', `${name}.wav`);
  ff(['-ss', String(from), '-to', String(to), '-i', resolve(ROOT, 'assets-src/audio/dj-pikachu.m4a'), '-ar', '48000', '-ac', '2', '-c:a', 'pcm_s16le', wav]);
  const r = analyse(wav);
  writeFileSync(resolve(OUT, 'music/bars', `${name}.json`), JSON.stringify({ src: 'dj-pikachu.m4a', from, to, ...r }));
  const strong = r.onsets.filter((o) => o[1] >= 0.35), k = key(chroma(x, Math.round(from * SR), Math.round(to * SR)));
  const big = [...r.onsets].sort((p, q) => q[1] - p[1]).slice(0, 3).map((o) => `${(from + o[0]).toFixed(2)}`).join(',');
  console.log(`${name.padEnd(8)} ${from}-${to}s  ${r.tempo} BPM (bar ${(r.beat * 4).toFixed(3)}s)  onsets/s ${(r.onsets.length / r.duration).toFixed(1)} strong/s ${(strong.length / r.duration).toFixed(1)}  key ${k.name}  strongest at ${big}s  first downbeat ${(from + r.downbeats[0]).toFixed(2)}`);
}
