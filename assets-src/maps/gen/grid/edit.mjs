// node edit.mjs <in.png> <mask.png> <clean|fill> <mapId> <out.png>
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env','utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g,'');
const [inp, mask, mode, mid, out] = process.argv.slice(2);
const OBS = {
  easiest_straight: 'round leafy green trees in a row; a raised grassy ledge topped with a short wooden fence; a low grassy dirt ledge.',
  easy_loop: 'a grey stone castle wall with a small gate and round trees; trimmed green hedges with pink and yellow flowers; a small round pond with lily pads ringed by rocks.',
  extreme_aggro_shortcut: 'blue sea and a sandy shore with palm trees and a wooden pier at the top; dense round green bushes and grey boulders; a small pond ringed by rocks.',
  medium_multi_s: 'brown rocky cave walls, piled boulders, stalagmites and glowing blue and purple crystals; a single large boulder.',
  medium_merge: 'red-brown desert cliffs and boulders, tall green cacti with pink flowers, and a small blue oasis pond with reeds.',
  hard_straight_wide: 'round leafy green trees with raised grassy dirt ledges; a large grey boulder; a wooden fence.',
  hard_dual_path: 'snow-covered pine trees, snowy brown rock cliffs and a small frozen waterfall; snow-covered boulders.',
  extreme_central: 'ruined purple stone temple walls with arches and hanging vines, dragon statues on pedestals, broken stone pillars, burning braziers and rubble.',
};
const GROUND = {
  easiest_straight:'short green grass', easy_loop:'short green grass', extreme_aggro_shortcut:'short green grass',
  medium_multi_s:'brown cave dirt floor', medium_merge:'golden desert sand', hard_straight_wide:'short green grass',
  hard_dual_path:'flat snow', extreme_central:'purple stone floor tiles',
};
const P = {
  clean: `Top-down 16-bit pixel-art game map. Inside the edited area, paint ONLY completely empty flat ground: plain ${GROUND[mid]} with natural flat texture: subtle variation in shade, a few small flat patches of tiny flowers or tiny pebbles, seamlessly matching the surrounding ground. Everything must stay perfectly flat on the ground. Remove every tree, bush, tall grass, rock, boulder, pond, fence, ledge, cliff, crystal, statue or other object there. Keep the same crisp pixel-art style, palette and lighting. No text, no UI, no grid lines.`,
  fill: `Top-down 16-bit pixel-art game map. Fill the edited area COMPLETELY, edge to edge, with dense impassable scenery: ${OBS[mid]} Each edited block must be fully covered by scenery so no plain ground shows inside it, and the scenery must sit inside the edited area — trim it to the area's straight edges like tiles on a grid. Match the surrounding crisp 16-bit pixel-art style, palette and lighting. Orthographic top-down. No characters, no creatures, no text, no UI, no grid lines.`,
};
const fd = new FormData();
fd.append('model','gpt-image-2.6-sunburst'); fd.append('prompt',P[mode]); fd.append('size','1536x1024'); fd.append('quality','high');
fd.append('image[]', new Blob([fs.readFileSync(inp)],{type:'image/png'}),'map.png');
fd.append('mask', new Blob([fs.readFileSync(mask)],{type:'image/png'}),'mask.png');
const t0=Date.now();
const res = await fetch('https://api.openai.com/v1/images/edits',{method:'POST',headers:{Authorization:`Bearer ${KEY}`},body:fd});
const j = await res.json(); if(!res.ok){console.error(mid,res.status,JSON.stringify(j).slice(0,400));process.exit(1);}
fs.writeFileSync(out, Buffer.from(j.data[0].b64_json,'base64')); console.log(mid,mode,((Date.now()-t0)/1000).toFixed(0)+'s');

