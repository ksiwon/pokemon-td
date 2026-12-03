// node natgen.mjs <mapId> <workDir> <tag>
// 가이드(ng_<id>.png) + v3 원본(질감 참고)을 넣어 그림 전체를 한 번에 자연스럽게 다시 그린다.
// 키: coding/medial/server/.env 의 OPENAI_API_KEY (출력하지 않는다)
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env', 'utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g, '');
const [mid, W, tag = 'a'] = process.argv.slice(2);
const REF = process.env.NAT_REF; // v3 원본(질감 참고) 경로

const OBS = {
  easiest_straight: 'round leafy green trees, thick bushes, a raised grassy ledge with a short wooden fence',
  easy_loop: 'a grey stone castle wall with round trees, trimmed green hedges with pink and yellow flowers, a small round pond with lily pads ringed by rocks',
  extreme_aggro_shortcut: 'the sea with a sandy shore and palm trees, dense round tropical bushes, grey boulders, a small pond ringed by rocks',
  medium_multi_s: 'brown rocky cave walls, piled boulders, stalagmites and glowing blue and purple crystals',
  medium_merge: 'red-brown desert cliffs and boulders, tall green cacti with pink flowers, a small blue oasis pond with reeds',
  hard_straight_wide: 'round leafy green trees, raised grassy dirt ledges, a large grey boulder, a wooden fence',
  hard_dual_path: 'snow-covered pine trees, snowy brown rock cliffs, a small frozen waterfall, snow-covered boulders',
  extreme_central: 'ruined purple stone temple walls with arches and hanging vines, dragon statues, broken pillars, burning braziers and rubble',
};
const GROUND = {
  easiest_straight: 'green grass with lighter and darker patches, tiny flowers, small grass tufts and a few flat pebbles',
  easy_loop: 'green lawn with mowing stripes, tiny flowers and small grass tufts',
  extreme_aggro_shortcut: 'green grass with lighter and darker patches, tiny flowers and small grass tufts',
  medium_multi_s: 'brown cave dirt floor with cracks, small flat pebbles, darker damp patches and faint dust',
  medium_merge: 'golden desert sand with wind ripples, small dunes, cracked dry patches and a few flat pebbles',
  hard_straight_wide: 'green meadow grass with lighter and darker patches, tiny flowers and small grass tufts',
  hard_dual_path: 'snow with soft wind drifts, faint blue shadows, small footprints and a few flat ice patches',
  extreme_central: 'worn purple stone floor tiles with cracks, moss in the joints and a few small fallen fragments',
};

const prompt = `The FIRST image is the exact layout of a top-down 16-bit pixel-art tower-defense map. Repaint it as one finished, natural-looking map.
- SCENERY: the clusters of ${OBS[mid]} stay exactly where they are now and keep their footprint. Make them look natural: organic, irregular outlines, whole objects (nothing sliced in half), varied sizes, soft natural shadows and a gentle transition into the ground around them. They must NOT grow outward past their current footprint; their edges may only become more irregular inward.
- OPEN GROUND: every area that is not scenery and not road stays open and walkable. Give it a rich, natural surface like the SECOND image: ${GROUND[mid]}. Only flat ground details there — no trees, bushes, rocks, boulders, cacti, crystals, statues, fences, ponds or anything that looks like an obstacle.
- ROAD: keep the road exactly as it is — same position, width and shape.
- No straight square edges or grid-aligned blocks anywhere. The same crisp 16-bit pixel-art style, palette and lighting as the SECOND image. Orthographic top-down view, even lighting, no vignette. No characters, no creatures, no text, no UI, no grid lines.`;

const fd = new FormData();
fd.append('model', 'gpt-image-2.6-sunburst'); fd.append('prompt', prompt);
fd.append('size', '1536x1024'); fd.append('quality', 'high');
fd.append('image[]', new Blob([fs.readFileSync(`${W}/ng_${mid}.png`)], { type: 'image/png' }), 'layout.png');
if (REF) fd.append('image[]', new Blob([fs.readFileSync(REF)], { type: 'image/png' }), 'style.png');
for (let i = 0; i < 3; i++) {
  const t0 = Date.now();
  const res = await fetch('https://api.openai.com/v1/images/edits', { method: 'POST', headers: { Authorization: `Bearer ${KEY}` }, body: fd });
  const j = await res.json();
  if (!res.ok) { console.error(mid, tag, res.status, JSON.stringify(j).slice(0, 300)); continue; }
  fs.writeFileSync(`${W}/n_${mid}_${tag}.png`, Buffer.from(j.data[0].b64_json, 'base64'));
  console.log(mid, tag, ((Date.now() - t0) / 1000).toFixed(0) + 's');
  process.exit(0);
}
process.exit(1);
