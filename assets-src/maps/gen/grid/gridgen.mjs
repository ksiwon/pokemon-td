// node gridgen.mjs <mapId> <tag> [nomask]
// 막힌 칸(마젠타)에만 장애물, 나머지 땅 칸은 물건 없는 맨땅으로 다시 그린다. 길 칸은 마스크로 보호.
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env','utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g,'');
const [mid, tag='g', nomask] = process.argv.slice(2);
const OBS = {
  easiest_straight: 'a row of round leafy green trees along the top and bottom edges; a raised grassy ledge with a short wooden fence on top; a low grassy dirt ledge at the lower left.',
  easy_loop: 'a grey stone castle wall with a gate and round trees along the outer edge; trimmed green hedges with pink flowers forming L-shaped corners; a small round pond with lily pads and rocks in the centre.',
  extreme_aggro_shortcut: 'the sea, a sandy shore and palm trees along the top edge; dense round green bushes and grey boulders along the sides and bottom; a small pond with rocks in the centre.',
  medium_multi_s: 'brown rocky cave walls, boulders, stalagmites and glowing blue and purple crystals; a single large boulder.',
  medium_merge: 'red-brown desert cliffs and boulders, tall green cacti with pink flowers, and a small blue oasis pond with reeds.',
  hard_straight_wide: 'a row of round leafy green trees along the edges with raised grassy dirt ledges; a large grey boulder; a wooden fence.',
  hard_dual_path: 'snow-covered pine trees, snowy brown rock cliffs and a small frozen waterfall along the edges; snow-covered boulders on the side columns.',
  extreme_central: 'ruined purple stone temple walls with arches and vines, dragon statues on pedestals, broken stone pillars, burning braziers and rubble.',
};
const GROUND = {
  easiest_straight:'short green grass', easy_loop:'short green grass', extreme_aggro_shortcut:'short green grass',
  medium_multi_s:'brown cave dirt floor', medium_merge:'golden desert sand', hard_straight_wide:'short green grass',
  hard_dual_path:'flat snow', extreme_central:'purple stone floor tiles',
};
const prompt = `This is a top-down 16-bit pixel-art game map. Some square areas are painted solid MAGENTA (#FF00FF). Repaint the map following these rules exactly:
1. Every MAGENTA area becomes solid, impassable scenery that completely fills that area edge to edge: ${OBS[mid]} Nothing of the scenery may extend outside the magenta areas, not even a leaf, shadow or branch — the edge of each magenta area is a hard limit. No magenta may remain.
2. Every other non-road area becomes completely empty flat ground: plain ${GROUND[mid]} with natural flat texture: subtle variation in shade, a few small flat patches of tiny flowers or tiny pebbles; everything perfectly flat on the ground. Absolutely no trees, bushes, tall grass, rocks, boulders, ponds, puddles, fences, ledges, cliffs, crystals, statues or any raised object outside the magenta areas.
3. Keep the road exactly as it is.
Keep the exact same crisp 16-bit pixel-art style, palette and lighting as the original. Orthographic top-down view. No characters, no creatures, no text, no UI, no grid lines.`;
const fd = new FormData();
fd.append('model','gpt-image-2.6-sunburst'); fd.append('prompt',prompt); fd.append('size','1536x1024'); fd.append('quality','high');
fd.append('image[]', new Blob([fs.readFileSync(`guide_${mid}.png`)],{type:'image/png'}),'map.png');
if (!nomask) fd.append('mask', new Blob([fs.readFileSync(`mask_${mid}.png`)],{type:'image/png'}),'mask.png');
const t0=Date.now();
const res = await fetch('https://api.openai.com/v1/images/edits',{method:'POST',headers:{Authorization:`Bearer ${KEY}`},body:fd});
const j = await res.json(); if(!res.ok){console.error(mid,res.status,JSON.stringify(j).slice(0,400));process.exit(1);}
fs.writeFileSync(`out_${mid}_${tag}.png`, Buffer.from(j.data[0].b64_json,'base64')); console.log(mid,tag,((Date.now()-t0)/1000).toFixed(0)+'s');

