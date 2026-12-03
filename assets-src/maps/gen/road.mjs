// node road.mjs <mapId> <tag> — 길만 사실적으로 다시 칠한다(마스크 편집, 위치 고정)
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env','utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g,'');
const [mid, tag='r'] = process.argv.slice(2);
const ROAD = {
  easiest_straight: 'a worn light-brown dirt footpath of compacted earth: two slightly darker foot-worn tracks along its length, scattered small pebbles, tiny cracks and a few hoof/foot prints, subtle shading variation.',
  easy_loop: 'an old beige cobblestone path made of individual irregular rounded stones with dark mortar gaps, a little moss between some stones, a few chipped or sunken stones, a low curb of small edge stones.',
  extreme_aggro_shortcut: 'a pale sandy beach path: soft sand with faint footprints, gentle wind ripples, a few tiny shells and pebbles, slightly darker damp patches.',
  medium_multi_s: 'a packed earth cave trail, a bit lighter and smoother than the cave floor: scuffed footpath texture, small gravel and pebbles, faint cracks.',
  medium_merge: 'a compacted darker brown desert trail: cracked dry hardpan plates, two faint cart-wheel ruts, scattered small stones, wind-drifted sand piling at its sides.',
  hard_straight_wide: 'a broad well-travelled dirt road of packed earth: several darker worn wheel-rut tracks running along its length, scattered pebbles and small stones, a few dry cracks, subtle tonal variation.',
  hard_dual_path: 'trodden blue-grey packed snow paths: compressed snow with many footprints and a faint sled track, slightly icy glints, low soft snowbank lips along both sides.',
  extreme_central: 'worn ancient flagstone corridors of large irregular cracked stone slabs, moss and dirt in the joints, chipped slab edges; keep the round stone altar dais at the crossing.',
};
const prompt = `Repaint ONLY the road/path in this top-down pixel-art game map so it looks much more natural and detailed, while keeping the exact same crisp 16-bit pixel-art style, palette and lighting as the rest of the map.
New road surface: ${ROAD[mid]}
The road must keep EXACTLY its current position, width, direction and corner shapes — the boundary between road and surrounding ground stays where it is now. Remove the thick dark outline drawn around the road and replace it with a natural organic transition: a slightly irregular edge with small grass tufts / gravel / ground texture overlapping it by a few pixels, a soft subtle shadow, no solid black line.
Do not add anything on the road that could look like an object (no signs, no rocks bigger than pebbles, no puddles that hide the road). Leave everything outside the road unchanged. Orthographic top-down. No characters, no creatures, no text, no UI.`;
const fd = new FormData();
fd.append('model','gpt-image-2.6-sunburst'); fd.append('prompt',prompt); fd.append('size','1536x1024'); fd.append('quality','high');
fd.append('image[]', new Blob([fs.readFileSync(`../${mid}.png`)],{type:'image/png'}),'map.png');
if (!process.argv[4]) fd.append('mask', new Blob([fs.readFileSync(`road/editmask_${mid}.png`)],{type:'image/png'}),'mask.png');
const t0=Date.now();
const res = await fetch('https://api.openai.com/v1/images/edits',{method:'POST',headers:{Authorization:`Bearer ${KEY}`},body:fd});
const j = await res.json(); if(!res.ok){console.error(mid,res.status,JSON.stringify(j).slice(0,400));process.exit(1);}
fs.writeFileSync(`road/${mid}_${tag}.png`, Buffer.from(j.data[0].b64_json,'base64')); console.log(mid,tag,((Date.now()-t0)/1000).toFixed(0)+'s');
