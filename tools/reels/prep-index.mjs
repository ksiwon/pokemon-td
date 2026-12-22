// One page for the trial stills: ../games-post/pokemon-aegis/work/prep/<cue>/*.jpg → ../games-post/pokemon-aegis/work/prep/index.html (open it from disk; images are relative links).
//   node tools/reels/prep-index.mjs
import { existsSync, readdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { OUT } from './lib.mjs';

const dir = resolve(OUT, 'prep');
if (!existsSync(dir)) throw new Error('no stills yet: node tools/reels/capture.mjs <shot…> --stills=0.5,1.5');
const cues = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();
const notes = JSON.parse(existsSync(resolve(dir, 'notes.json')) ? (await import('node:fs')).readFileSync(resolve(dir, 'notes.json'), 'utf8') : '{}');
const sections = cues.map((c) => {
  const imgs = readdirSync(resolve(dir, c)).filter((f) => /\.(jpg|png)$/.test(f)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  return `<section><h2>${c} <small>${notes[c] ?? ''}</small></h2><div class="g">${imgs.map((f) => `<figure><a href="${c}/${f}"><img loading="lazy" src="${c}/${f}"></a><figcaption>${f.replace(/\.(jpg|png)$/, '')}</figcaption></figure>`).join('')}</div></section>`;
}).join('\n');
writeFileSync(resolve(dir, 'index.html'), `<!doctype html><meta charset="utf-8"><title>Aegis promo — trial stills (1920×1080)</title>
<style>body{margin:0;background:#0d1117;color:#dbe4f0;font:14px/1.4 system-ui,'Malgun Gothic',sans-serif;padding:20px}h1{font-size:20px}h2{margin:28px 0 8px;font-size:17px;color:#8fc1ff}h2 small{font-weight:400;color:#9aa6b5;margin-left:10px}
.g{display:grid;grid-template-columns:repeat(auto-fill,minmax(440px,1fr));gap:10px}figure{margin:0}img{width:100%;display:block;border:1px solid #2a3342}figcaption{font-size:12px;color:#9aa6b5;padding:2px 0}</style>
<h1>Pokemon Aegis 소개 영상 — 큐별 시험 스틸 (실제 1920×1080)</h1>${sections}`);
console.log(`${cues.length} cues → ${resolve(dir, 'index.html')}`);
