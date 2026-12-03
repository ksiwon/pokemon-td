// node sheet.mjs <mapId> [tag] : 화면 전체를 장애물로 빽빽이 채운 '장애물 판'(막힌 칸을 여기서 잘라 쓴다)
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env','utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g,'');
const [mid, tag='a'] = process.argv.slice(2);
const SHEET = {
  easiest_straight: 'dense round leafy green trees and thick green bushes',
  easy_loop: 'trimmed green hedges with small pink and yellow flowers and round leafy trees',
  extreme_aggro_shortcut: 'dense round tropical green bushes with grey boulders and a few palm trees',
  medium_multi_s: 'brown rocky cave wall: piled boulders, rock columns, stalagmites and a few glowing blue and purple crystals',
  medium_merge: 'red-brown desert rock cliffs and boulders with a few tall green cacti',
  hard_straight_wide: 'dense round leafy green trees and thick green bushes',
  hard_dual_path: 'snow-covered pine trees and snow-covered rocks',
  extreme_central: 'ruined purple stone temple walls, broken pillars, stone statues and rubble with hanging vines',
};
const prompt = `Repaint this whole top-down 16-bit pixel-art game map as ONE continuous dense field of ${SHEET[mid]}, covering every part of the image completely from edge to edge and corner to corner. No ground, no floor, no road, no path, no empty space, no water unless it is part of the scenery. Even lighting everywhere, no dark vignette, no fading at the edges. Keep the exact same crisp 16-bit pixel-art style, palette and top-down orthographic view as the input. No characters, no creatures, no text, no UI.`;
const fd = new FormData();
fd.append('model','gpt-image-2.6-sunburst'); fd.append('prompt',prompt); fd.append('size','1536x1024'); fd.append('quality','high');
fd.append('image[]', new Blob([fs.readFileSync(`../../${mid}.png`)],{type:'image/png'}),'map.png');
for (let i=0;i<3;i++){
  const t0=Date.now();
  const res = await fetch('https://api.openai.com/v1/images/edits',{method:'POST',headers:{Authorization:`Bearer ${KEY}`},body:fd});
  const j = await res.json(); if(!res.ok){console.error(mid,res.status,JSON.stringify(j).slice(0,300));continue;}
  fs.writeFileSync(`sheet_${mid}_${tag}.png`, Buffer.from(j.data[0].b64_json,'base64')); console.log(mid,'sheet',((Date.now()-t0)/1000).toFixed(0)+'s'); process.exit(0);
}
process.exit(1);
