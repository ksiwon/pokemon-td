// node scenery.mjs <mapId> <tag> — 맵 그림에서 길을 지운 메뉴 배경판
import fs from 'node:fs';
const env = fs.readFileSync('C:/Users/pjo12/Downloads/coding/medial/server/.env','utf8');
const KEY = env.match(/^OPENAI_API_KEY=(.*)$/m)[1].trim().replace(/^"|"$/g,'');
const [mid, tag='s'] = process.argv.slice(2);
const prompt = `Edit this top-down pixel-art game map into a calm decorative background scene with NO roads.
Completely remove every road / path / trail and its edge outline, and fill those areas seamlessly with the same natural ground texture and a few matching small decorations (grass and tall-grass patches, flowers, pebbles, sand, rock floor — whatever surrounds it), so the terrain reads as one continuous open landscape with no straight bands or lines crossing it.
Keep the same art style, palette, lighting, borders and all existing decorations, trees, water and objects exactly where they are. Orthographic top-down, crisp 16-bit pixel art. No characters, no creatures, no text, no UI, no grid lines, no frame.`;
const fd = new FormData();
fd.append('model','gpt-image-2.6-sunburst'); fd.append('prompt',prompt); fd.append('size','1536x1024'); fd.append('quality','high');
fd.append('image[]', new Blob([fs.readFileSync(`../${mid}.png`)],{type:'image/png'}),'map.png');
const res = await fetch('https://api.openai.com/v1/images/edits',{method:'POST',headers:{Authorization:`Bearer ${KEY}`},body:fd});
const j = await res.json(); if(!res.ok){console.error(mid,res.status,JSON.stringify(j).slice(0,400));process.exit(1);}
fs.mkdirSync('scenery',{recursive:true});
fs.writeFileSync(`scenery/${mid}_${tag}.png`, Buffer.from(j.data[0].b64_json,'base64')); console.log(mid,tag,'ok');
