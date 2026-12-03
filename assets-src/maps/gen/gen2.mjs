// node gen2.mjs <mapId> <tag> [model]  — 포켓몬 필드풍(장르 문법) + 외곽선 가이드 + 좌표 명시
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env','utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g,'');
const [mid, tag='p', model='gpt-image-2.6-sunburst'] = process.argv.slice(2);
const geo = JSON.parse(fs.readFileSync('geo.json','utf8'));
geo.hard_straight_wide = 'one single wide horizontal road y=307..614 from x=0 to x=1536 (three lanes wide, 307 px)';
const SET = {
  easiest_straight: 'a peaceful early "Route 1"-like grassland route: bright green grass tiles, several rectangular patches of darker tall wild grass (encounter grass), small flower beds with red and yellow flowers, a couple of round bushy trees lined along the very top and bottom borders, a short one-way grassy ledge or two away from the road, a small wooden fence segment. The road is a light sandy dirt route path.',
  easy_loop: 'a town-park / castle-garden route: neat green lawn tiles, a ring of round dark-green trees and a low grey stone wall along the outer border, trimmed hedges, flower beds, a few tall-grass patches inside the loop, a small pond with lily pads in the middle of the inner lawn. The road is a beige cobblestone path.',
  extreme_aggro_shortcut: 'a seaside route: deep-blue sea with white foam waves only along the very top edge strip, a sandy beach border, palm trees near the rim, tall-grass patches and flowers on the grassy inner island, a small rock pond in the middle, a short wooden pier at the top. The road is a pale sandy beach path.',
  medium_multi_s: 'a classic cave dungeon interior: brownish-grey rocky cave floor tiles, raised rock walls/boulders along the borders, small breakable-looking rocks, cracked floor spots, a little underground water puddle, glowing crystals. The road is a smoother lighter dirt cave trail.',
  medium_merge: 'a desert route: wavy sand dune tiles, cacti, small sand-coloured rocks, a few dry bushes, cracked dry earth patches, a small oasis puddle with reeds near a corner, rippled sand. The road is a darker compacted brown trail.',
  hard_straight_wide: 'a wide open grassland route: many rectangular tall-grass encounter patches, flower meadows, round trees in clusters near the top and bottom borders, one-way ledges, a few small boulders, a wooden fence along part of the border. The road is a broad light dirt route.',
  hard_dual_path: 'a snowy mountain route: snow-covered ground tiles, snowy round pine trees along the borders, frozen ice-floor patches, snow-covered tall-grass patches, small snowmen-free snow mounds and icy rocks. The roads are trodden blue-grey snow paths.',
  extreme_central: 'an ancient ruins / cave temple chamber: dark purple stone floor tiles, crumbling stone pillars and statues near the corners, lit braziers, cracked tiles and moss, faint glowing rune tiles. The four roads are worn flagstone corridors meeting at a round stone altar dais exactly at the crossing.',
};
const prompt = `Repaint this layout guide as a finished top-down 2D pixel-art background map for a monster-catching tower-defense game, in the style of classic Game Boy Advance / Nintendo DS era monster-collecting JRPG overworld routes (16-bit-like tiles, bright saturated palette, crisp pixel outlines, clean tile-based look, soft shading). Orthographic straight-down view, no perspective, no tilt.

The guide is an exact technical layout. The contrasting band(s) outlined with a thin dark line are the ROAD where monsters walk. CRITICAL: the road must stay at EXACTLY the same pixel position, width, corner positions and rounded corner shape as in the guide — do not move, shift, widen, narrow, bend, extend, shorten, or add any road or branch. Paint the road edge exactly on the dark outline.
Exact geometry on this 1536x1024 canvas: ${geo[mid]}. Roads are 102 px wide unless stated.

Setting: ${SET[mid]}
All non-road ground is where defensive towers will be placed, so keep it mostly open and walkable-looking; put decorations mostly near the borders and away from the road; nothing may overlap the road. No characters, no creatures, no Poké Balls, no logos, no text, no signs with writing, no UI, no grid lines, no frame.`;
const fd = new FormData();
fd.append('model', model); fd.append('prompt', prompt); fd.append('size','1536x1024'); fd.append('quality','high'); fd.append('n','1');
fd.append('image[]', new Blob([fs.readFileSync(`guide2_${mid}.png`)], {type:'image/png'}), 'guide.png');
const t0 = Date.now();
const res = await fetch('https://api.openai.com/v1/images/edits', { method:'POST', headers:{ Authorization:`Bearer ${KEY}` }, body: fd });
const j = await res.json();
if (!res.ok) { console.error(mid, tag, res.status, JSON.stringify(j).slice(0,600)); process.exit(1); }
fs.writeFileSync(`out/${mid}_${tag}.png`, Buffer.from(j.data[0].b64_json,'base64'));
console.log(mid, tag, ((Date.now()-t0)/1000).toFixed(1)+'s');
