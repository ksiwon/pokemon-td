// Text cards for the promo (radiant tools/reels/cards.mjs → cosmic cards6.mjs → pokekart cards.mjs grammar): one HTML page per card exposing
// window.draw(t) (t = seconds into the card); assemble.mjs calls it once per frame and screenshots, so every motion is a pure
// function of time. Pretendard (heavy, upright), no italics, no zoom tricks beyond the radiant "line" settle.
//   node tools/reels/cards.mjs [--aspect=16:9|9:16]   → ../games-post/pokemon-aegis/work/cards/<16x9|9x16>/<kind>.png (one still per card, for review)
//
// Radiant grammar (radiant tools/reels/cards.mjs tagline3 + assemble.mjs captionPng): Pretendard, silver type, every line the same size
// and bursting out of the screen's centre (a ring of light travels out with it), the function caption `big` as a glass pill.
// Kinds added for the 2026-12-06 re-plan:
//        one   (one silver line that bursts from the centre — the twist cards) · burst (2–4 lines on one screen, one per beat, `text` split on '|')
//        word  (UNITE one-word card: diagonal #5ea2f2 band + heavy word + one Pokémon, `art` = Pokédex no.) · logo (the game's logo alone, ~2 s)
//        big   (transparent: glass-pill caption over footage, optional number badge '1. text') · tag (transparent: small generation pill, 0.577 s cuts)
// Kinds: disclaimer (black card) · note (transparent overlay: the disclaimer over the first game shot — shorts open on the game)
//        line (chapter line) · white · black · wordmark (M: logo + address + browsers + not-affiliated line) · promo (N: other works)
// Images for `promo` are local inputs in ../games-post/pokemon-aegis/work/assets/ (pokekart.png, cosmic-gold.png, radiant-platinum.png — the key art
// siwon-atelier shows on /games); a missing image leaves a plain dark tile.
import { existsSync, readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { CLIENT, OUT, SIZE, aspectKey, ensure, flags, launchBrowser, mirrorRaw, pretendardCss } from './lib.mjs';

/** Default card length (s) — assemble.mjs stretches with `seconds`. Disclaimer: 0.3 s in, 2.0 s held, 0.3 s out. */
export const CARD_SECONDS = { label: 1.73, disclaimer: 2.6, note: 2.6, line: 1.8, one: 2.31, burst: 4.62, big: 2.31, tag: 0.577, word: 1.73, logo: 2.0, white: 0.3, black: 0.5, wordmark: 4.0, promo: 4.0 };
export const DISCLAIMER = '비영리 팬 게임입니다';
/** Sentence-level line break for narrow (9:16) layouts — never inside a word (head 2026-11-23). */
export const DISCLAIMER_2 = '비영리 팬 게임입니다';
export const NOT_AFFILIATED = '닌텐도 · 게임프리크 · 포켓몬 컴퍼니와 무관한 비영리 팬 게임';
const dataUri = (file) => `data:image/${extname(file).slice(1).replace('jpg', 'jpeg')};base64,${readFileSync(file).toString('base64')}`;
const asset = (name) => { const f = resolve(OUT, 'assets', name); return existsSync(f) ? dataUri(f) : null; };

export function cardPage(kind, W, H, { text = '', sub = '', seconds = 0, pos = '', beat = 60 / 103.99, art: artId = 25, clear = false, enter = true } = {}) {
  const u = Math.min(W, H) / 1080, portrait = H > W;
  // overlays (clear) are drawn on game footage: no black page behind them (user 2026-12-07: black caption screens suit story games only)
  const bg = clear || ['note', 'big', 'tag', 'label'].includes(kind) ? 'transparent' : '#000';
  const lift = clear ? `text-shadow:0 ${2 * u}px ${12 * u}px rgba(0,0,0,.85),0 0 ${28 * u}px rgba(0,0,0,.6);` : '';
  const head = `<!doctype html><meta charset="utf-8">${pretendardCss()}<style>
html,body{margin:0;width:${W}px;height:${H}px;background:${bg};overflow:hidden}
body{font-family:Pretendard,'Malgun Gothic',sans-serif;color:#fff;-webkit-font-smoothing:antialiased;word-break:keep-all;overflow-wrap:normal}
.c{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.silver{background:linear-gradient(180deg,#ffffff 0%,#dfe8f5 38%,#9fb0c8 52%,#eef3fb 70%,#c2cfe0 100%);-webkit-background-clip:text;background-clip:text;color:transparent}
canvas{position:absolute;inset:0}
</style><body>`;
  const common = `const W=${W},H=${H},U=${u};const clamp=(x,a=0,b=1)=>Math.min(b,Math.max(a,x));const ease=(x)=>{x=clamp(x);return x*x*(3-2*x)};`;
  // each card's script is wrapped: setContent reuses the window, a top-level const would clash on the next card
  const js = (body) => `<script>(()=>{${common}${body}})()</script>`;
  const D = seconds || CARD_SECONDS[kind] || 1.5;
  const fadeInOut = (id, fin = 0.3, fout = 0.3) => `const m=document.getElementById('${id}');window.draw=(t)=>{m.style.opacity=(ease(t/${fin})*(1-ease((t-(${D}-${fout}))/${fout}))).toFixed(3)}`;

  if (kind === 'disclaimer') {
    // first screen: light grey on black, glyphs ~34 px tall at 1080p (head 2026-11-23: the radiant 30 px grey was too small and dim)
    return `${head}<div class="c"><div id="m" style="font-size:${42 * u}px;font-weight:600;color:#bbb;letter-spacing:${0.5 * u}px;opacity:0;padding:0 ${60 * u}px;line-height:1.5">${text || (portrait ? DISCLAIMER_2 : DISCLAIMER)}</div></div>${js(fadeInOut('m'))}`;
  }
  if (kind === 'note') {
    // caption over footage (transparent page), one style for every scene (head 2026-11-23): centred on the line 1/6 above the
    // bottom edge, white Pretendard on a translucent dark band, so it never reads into the game UI under it
    // pos 'right': centred in the right margin, vertically centred — for a shot whose UI fills the middle (K lobby card)
    // pos 'corner': the fan-game line, small in the bottom-right corner of the first shot (user 2026-11-23: no separate card)
    // pos 'cornerSafe' / 'safe' (the Instagram cut): the same two, lifted out of the zones the app's caption and buttons cover (bottom ~20 %)
    if (pos === 'corner' || pos === 'cornerSafe' || pos === 'leftSafe') {
      return `${head}<div id="m" style="position:absolute;${pos === 'leftSafe' ? `left:${65 * u}px` : `right:${28 * u}px`};bottom:${(pos === 'corner' ? 24 * u : H * 0.355)}px;font-size:${(portrait ? 24 : 22) * u}px;font-weight:600;color:rgba(255,255,255,.9);opacity:0;background:rgba(8,10,20,.72);padding:${6 * u}px ${12 * u}px;border-radius:${8 * u}px;text-shadow:0 0 ${6 * u}px rgba(0,0,0,.85),0 ${1 * u}px ${2 * u}px rgba(0,0,0,.9);white-space:nowrap">${text || DISCLAIMER}</div>${js(fadeInOut('m', 0.2, 0.4))}`;
    }
    const [cx, y] = pos === 'right' ? [W * 0.87, H / 2] : [W / 2, H * (pos === 'safe' ? 0.72 : 5 / 6)];
    if (!text && portrait) text = DISCLAIMER_2;
    return `${head}<div id="m" style="position:absolute;left:${cx}px;top:${y}px;transform:translate(-50%,-50%);width:max-content;max-width:${pos === 'right' ? W * 0.24 : W - 80 * u}px;box-sizing:border-box;text-align:center;font-size:${42 * u}px;font-weight:600;color:#fff;opacity:0;padding:${14 * u}px ${34 * u}px;line-height:1.4;background:rgba(8,12,22,.62);border-radius:${14 * u}px;white-space:${portrait || pos === 'right' ? 'normal' : 'nowrap'}">${text || DISCLAIMER}</div>${js(fadeInOut('m'))}`;
  }
  if (kind === 'line') {
    // chapter line: one bold line on black; blurs in, settles very slightly closer, fades to black at the end
    const size = (portrait ? 96 : 84) * u;
    return `${head}<div class="c" id="b" style="opacity:0;gap:${20 * u}px">${sub ? `<div id="s" style="font-size:${30 * u}px;font-weight:600;letter-spacing:${8 * u}px;color:#9fc4ff;opacity:0">${sub}</div>` : ''}<div style="font-size:${size}px;font-weight:800;letter-spacing:${2 * u}px;line-height:1.25;color:#fff;text-shadow:0 0 ${22 * u}px rgba(80,150,255,.55),0 0 ${64 * u}px rgba(45,123,224,.45)">${text}</div></div>
${js(`const D=${D},b=document.getElementById('b'),s=document.getElementById('s');window.draw=(t)=>{b.style.opacity=(ease(t/0.4)*(1-ease((t-(D-0.28))/0.28))).toFixed(3);
b.style.filter='blur('+((1-ease(t/0.4))*10*U).toFixed(2)+'px)';b.style.transform='scale('+(0.975+0.03*clamp(t/D)).toFixed(4)+')';if(s)s.style.opacity=(ease((t-0.05)/0.35)*0.9).toFixed(3)}`)}`;
  }
  if (kind === 'one' || kind === 'burst') {
    // radiant tagline3 (vertical cut: at most 696 px wide, inside x 192–888 — clear of the Shorts and Reels buttons): every line the same size, white-silver, bursting from the middle of the screen out to its place while a ring of light
    // runs out with it; a line stays when the next one comes. `beat` apart. Fades out in the last 0.25 s (no white wash — the edit flashes).
    // on the vertical footage the lines sit on the empty grass above the defenders (centre y 470), not over them
    const CY = portrait && clear ? 470 * u : H / 2;
    const lines = String(text).split('|'), n = lines.length;
    const size = (n === 1 ? (portrait ? 118 : 124) : portrait ? 84 : 92) * u;
    return `${head}<canvas id="cv" width="${W}" height="${H}"></canvas>
<div class="c" id="st" style="gap:${46 * u}px${portrait && clear ? `;bottom:${H - 2 * CY}px` : ''}">${lines.map((l, i) => `<div id="l${i}" class="silver" style="opacity:0;white-space:nowrap;text-align:center;font-size:${size}px;font-weight:800;letter-spacing:${3 * u}px">${l}</div>`).join('')}</div>
${js(`const CY=${CY},D=${D},BEAT=${beat},N=${n},g=document.getElementById('cv').getContext('2d'),st=document.getElementById('st');
const ls=[...Array(N).keys()].map((i)=>document.getElementById('l'+i));
const burst=(x)=>1-Math.pow(1-clamp(x),4);
let ready=false,oy=[];
function fit(){let k=1;for(const e of ls)k=Math.min(k,W*${portrait ? 0.644 : 0.9}/e.scrollWidth);for(const e of ls)e.style.fontSize=(parseFloat(e.style.fontSize)*k)+'px';
oy=ls.map((e)=>{const r=e.getBoundingClientRect();return r.top+r.height/2-CY});ready=true}
window.draw=(t)=>{if(!ready)fit();
for(let i=0;i<N;i++){const x=(t-i*BEAT)/0.55,a=burst(x);ls[i].style.opacity=clamp(x*3.5).toFixed(3);
ls[i].style.filter='blur('+((1-a)*14*U).toFixed(2)+'px)${clear ? " drop-shadow(0 '+(3*U)+'px '+(10*U)+'px rgba(0,0,0,.9)) drop-shadow(0 0 '+(30*U)+'px rgba(0,0,0,.55))" : ''} drop-shadow(0 0 '+(14*U)+'px rgba(150,200,255,.85)) drop-shadow(0 0 '+(46*U)+'px rgba(90,150,255,.55))';
ls[i].style.transform='translateY('+(-oy[i]*(1-a)).toFixed(2)+'px) scale('+(0.12+0.88*a).toFixed(4)+')'}
g.clearRect(0,0,W,H);g.globalCompositeOperation='lighter';
for(let i=0;i<N;i++){const x=(t-i*BEAT)/0.55;if(x>0&&x<1){const r=Math.hypot(W,H)*0.5*burst(x),al=(1-x)*(1-x);
let gr=g.createRadialGradient(W/2,CY,r*0.6,W/2,CY,r);gr.addColorStop(0,'rgba(150,200,255,0)');gr.addColorStop(0.88,'rgba(190,225,255,'+(0.55*al).toFixed(3)+')');gr.addColorStop(1,'rgba(120,170,255,0)');g.fillStyle=gr;g.fillRect(0,0,W,H);
gr=g.createRadialGradient(W/2,CY,0,W/2,CY,260*U);gr.addColorStop(0,'rgba(235,245,255,'+(0.9*al).toFixed(3)+')');gr.addColorStop(1,'rgba(150,200,255,0)');g.fillStyle=gr;g.fillRect(0,0,W,H)}}
g.globalCompositeOperation='source-over';
const out=1-ease((t-(D-0.25))/0.25);st.style.opacity=out.toFixed(3);st.style.transform='scale('+(1+0.02*t/D).toFixed(4)+')'}`)}`;
  }
  if (kind === 'big') {
    // radiant captionPng 'big': glass pill, optional number badge ('1. text'); `pos` 'bottom' | default top (12 %)
    const m = /^(\d)\.\s*(.*)$/.exec(text), body = m ? m[2] : text, left = pos === 'left', top = left ? H * 0.05 : typeof pos === 'number' ? H * pos : pos === 'bottom' ? H * (portrait ? 0.56 : 0.8) : H * 0.12;
    return `${head}<div id="w" style="position:absolute;left:0;right:0;top:${top}px;display:flex;justify-content:${left ? `flex-start;padding-left:${24 * u}px` : 'center'};opacity:0"><div id="p" style="display:flex;align-items:center;gap:${20 * u}px;padding:${16 * u}px ${38 * u}px ${16 * u}px ${m ? 16 * u : 38 * u}px;border-radius:999px;background:linear-gradient(180deg,rgba(18,28,56,.78),rgba(8,12,30,.78));border:${2 * u}px solid rgba(170,205,255,.5);box-shadow:0 ${10 * u}px ${44 * u}px rgba(0,0,0,.5),0 0 ${44 * u}px rgba(110,160,255,.28)">${m ? `<div style="flex:none;width:${66 * u}px;height:${66 * u}px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:${40 * u}px;font-weight:800;color:#07142f;background:linear-gradient(135deg,#a8dcff,#5b8cff)">${m[1]}</div>` : ''}<div style="font-size:${44 * u}px;font-weight:700;color:#fff;white-space:nowrap;text-shadow:0 ${2 * u}px ${10 * u}px rgba(0,0,0,.55)">${body}</div></div></div>${js(fadeInOut('w', 0.3, 0.3))}`;
  }
  if (kind === 'tag') {
    // a small pill under the picture for 0.577 s cuts (the roll-call's generation label): in at once, out with the cut
    return `${head}<div id="w" style="position:absolute;left:0;right:0;bottom:${H * (portrait ? 0.27 : 0.075)}px;display:flex;justify-content:center;opacity:0"><div style="padding:${8 * u}px ${26 * u}px;border-radius:999px;background:rgba(10,16,34,.72);border:${2 * u}px solid rgba(170,205,255,.45);font-size:${30 * u}px;font-weight:700;letter-spacing:${2 * u}px;color:#e9f1ff;white-space:nowrap">${text}</div></div>${js(`const m=document.getElementById('w');window.draw=(t)=>{m.style.opacity=(clamp(t/0.05)*(1-clamp((t-(${D}-0.05))/0.05))).toFixed(3)}`)}`;
  }
  if (kind === 'label') {
    // the chapter label on footage (replaces the full-screen word card): a skewed #5ea2f2 band chip with one heavy word, bottom-left on the
    // wide cut, top-left under the HUD strip on the vertical one. `enter`: the first cut of a chapter wipes it in; the next cuts hold it.
    const size = (portrait ? 74 : 66) * u, x = (portrait ? 104 : 64) * u, right = String(pos).startsWith('right'), at = typeof pos === 'number' ? pos : Number(String(pos).split(':')[1]), y = at ? H * at : portrait ? H * 0.16 : H - 150 * u - size; // pos: a number = the label's height (fraction), 'right' = the right corner, 'right:0.6' = right side at that height
    return `${head}<div id="w" style="position:absolute;${right ? 'right' : 'left'}:${x}px;top:${y}px;display:flex;align-items:center;opacity:0">
<div id="b" style="position:absolute;left:${-24 * u}px;right:${-30 * u}px;top:${-10 * u}px;bottom:${-10 * u}px;transform:skewX(-14deg);transform-origin:0 50%;background:linear-gradient(100deg,#2f6fc0 0%,#5ea2f2 55%,#8cc0ff 100%);box-shadow:0 ${8 * u}px ${26 * u}px rgba(0,10,40,.55),0 0 ${30 * u}px rgba(94,162,242,.45)"></div>
<div id="s" style="position:absolute;left:${-16 * u}px;right:${-40 * u}px;bottom:${-20 * u}px;height:${5 * u}px;transform:skewX(-14deg);background:#fff"></div>
<div id="t" style="position:relative;padding:0 ${10 * u}px;font-size:${size}px;font-weight:900;letter-spacing:${3 * u}px;color:#fff;line-height:1.15;white-space:nowrap;text-shadow:0 ${4 * u}px ${14 * u}px rgba(0,30,90,.55)">${text}</div></div>
${js(`const ENTER=${enter ? 1 : 0},w=document.getElementById('w'),b=document.getElementById('b'),s=document.getElementById('s'),t=document.getElementById('t');const eo=(x)=>1-Math.pow(1-clamp(x),3);
window.draw=(tt)=>{const a=ENTER?eo(tt/0.2):1,c=ENTER?eo((tt-0.06)/0.22):1;w.style.opacity=ENTER?clamp(tt/0.06).toFixed(3):'1';
b.style.clipPath='inset(0 '+((1-a)*100).toFixed(1)+'% 0 0)';s.style.clipPath='inset(0 '+((1-c)*100).toFixed(1)+'% 0 0)';t.style.transform='translateX('+((1-c)*-40*U).toFixed(1)+'px)';t.style.opacity=c.toFixed(3)}`)}`;
  }
  if (kind === 'word') {
    // UNITE's one-word card (reference measured 2026-12-06): a diagonal colour band sweeps in, one heavy Pretendard word, one Pokémon on it.
    // text = the word, art = Pokédex number (official artwork, fetched by the page the way the game's story scenes do). Band #5ea2f2.
    const art = `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${artId}.png`;
    const bandH = (portrait ? 0.34 : 0.46) * H, wordSize = (portrait ? 230 : 250) * u;
    return `${head}<div id="band" style="position:absolute;left:-20%;width:140%;top:${(H - bandH) / 2}px;height:${bandH}px;transform-origin:50% 50%;background:linear-gradient(100deg,#2f6fc0 0%,#5ea2f2 38%,#8cc0ff 100%);opacity:0;box-shadow:0 0 ${60 * u}px rgba(94,162,242,.55)"></div>
<div id="band2" style="position:absolute;left:-20%;width:140%;top:${(H - bandH) / 2 + bandH * 0.86}px;height:${bandH * 0.07}px;background:#fff;opacity:0"></div>
<img id="art" src="${art}" style="position:absolute;${portrait ? 'left:50%;bottom:' + H * 0.2 + 'px;height:' + H * 0.36 + 'px;transform:translateX(-50%)' : 'right:' + W * 0.1 + 'px;bottom:' + H * 0.22 + 'px;height:' + H * 0.62 + 'px'};opacity:0;filter:drop-shadow(0 ${14 * u}px ${30 * u}px rgba(0,20,60,.55))">
<div id="wd" style="position:absolute;${portrait ? 'left:0;right:0;top:' + H * 0.56 + 'px;text-align:center' : 'left:' + W * 0.1 + 'px;top:50%;transform:translateY(-50%)'};font-size:${wordSize}px;font-weight:900;letter-spacing:${4 * u}px;color:#fff;opacity:0;text-shadow:0 ${8 * u}px ${30 * u}px rgba(0,30,90,.6);white-space:nowrap">${text}</div>
${js(`const D=${D},band=document.getElementById('band'),b2=document.getElementById('band2'),art=document.getElementById('art'),wd=document.getElementById('wd');
const easeOut=(x)=>1-Math.pow(1-clamp(x),3),ANG=-9;
window.draw=(t)=>{const out=1-ease((t-(D-0.16))/0.16),a=easeOut(t/0.22);
band.style.opacity=out.toFixed(3);band.style.transform='rotate('+ANG+'deg) translateX('+((1-a)*-110).toFixed(2)+'%)';
b2.style.opacity=(out*a).toFixed(3);b2.style.transform='rotate('+ANG+'deg) translateX('+((1-easeOut((t-0.06)/0.22))*110).toFixed(2)+'%)';
const w=easeOut((t-0.1)/0.25);wd.style.opacity=(w*out).toFixed(3);wd.style.transform=${portrait ? "''" : "'translateY(-50%) '"}+'translateX('+((1-w)*-60*U).toFixed(1)+'px) scale('+(0.94+0.06*w+0.03*clamp(t/D)).toFixed(4)+')';
const r=easeOut((t-0.16)/0.3);art.style.opacity=(r*out).toFixed(3);art.style.transform=${portrait ? "'translateX(-50%) '" : "''"}+'translateY('+((1-r)*60*U).toFixed(1)+'px) scale('+(0.92+0.08*r+0.04*clamp(t/D)).toFixed(4)+')'}`)}`;
  }
  if (kind === 'logo') {
    // UNITE puts its logo once at about 4 s: the Aegis logo the game ships (assets-src/logos/pokemon-aegis.png) alone, ~2 s, a light sweep across it
    const logo = dataUri(resolve(CLIENT, 'assets-src/logos/pokemon-aegis.png'));
    return `${head}<div class="c"><img id="l" src="${logo}" style="width:${(portrait ? 820 : 760) * u}px;opacity:0;filter:drop-shadow(0 0 ${40 * u}px rgba(94,162,242,.55))"></div>
<div id="sw" style="position:absolute;top:-30%;bottom:-30%;width:18%;transform:skewX(-18deg);background:linear-gradient(90deg,rgba(255,255,255,0),rgba(255,255,255,.5) 50%,rgba(255,255,255,0));mix-blend-mode:screen;opacity:0"></div>
${js(`const D=${D},l=document.getElementById('l'),sw=document.getElementById('sw');window.draw=(t)=>{const out=1-ease((t-(D-0.3))/0.3),a=ease(t/0.35);l.style.opacity=(a*out).toFixed(3);l.style.transform='scale('+(0.9+0.1*a+0.04*clamp(t/D)).toFixed(4)+')';
const x=(t-0.35)/0.8;sw.style.left=(-30+150*clamp(x))+'%';sw.style.opacity=(x>0&&x<1)?1:0}`)}`;
  }
  if (kind === 'white') return `${head}<div style="position:absolute;inset:0;background:#fff"></div>${js('window.draw=()=>{}')}`;
  if (kind === 'black') return `${head}${js('window.draw=()=>{}')}`;
  if (kind === 'wordmark') {
    // M: the Pokemon Aegis logo the game ships (assets-src/logos/pokemon-aegis.png, 800 px) + address + where it runs + the not-affiliated line
    const logo = dataUri(resolve(CLIENT, 'assets-src/logos/pokemon-aegis.png'));
    return `${head}<div class="c" style="gap:${30 * u}px${portrait ? `;bottom:${384 * u}px` : ''}"><img id="l" src="${logo}" style="width:${(portrait ? 560 : 470) * u}px;opacity:0">
<div id="a" style="opacity:0;font-size:${50 * u}px;font-weight:700;letter-spacing:${2 * u}px;${lift}">aegis.siwon.it.kr</div>
<div id="n" style="opacity:0;font-size:${34 * u}px;font-weight:600;color:${clear ? '#e3e8f0' : '#c3cad6'};${lift}">설치 없이 브라우저에서 바로 플레이</div>
<div id="d" style="${portrait ? '' : `position:absolute;bottom:${56 * u}px;left:0;right:0;`}opacity:0;font-size:${28 * u}px;font-weight:500;color:${clear ? '#cfd5de' : '#9aa1ad'};padding:0 ${40 * u}px;${lift}">${NOT_AFFILIATED}</div></div>
${js(`const D=${D},ids=['l','a','n','d'].map((i)=>document.getElementById(i));window.draw=(t)=>{const out=1-ease((t-(D-0.4))/0.4);ids.forEach((e,i)=>{e.style.opacity=(ease((t-i*0.25)/0.45)*out).toFixed(3)})}`)}`;
  }
  if (kind === 'promo') {
    // N: the maker's other work (cosmic-gold cards6 'promo' layout, on black)
    const works = [['pokekart.png', 'PokeKart', '포켓몬 카트 레이스', 'pokekart.siwon.it.kr'], ['cosmic-gold.png', 'Cosmic Gold', '하트골드를 3D 로', 'cosmic.siwon.it.kr'], ['radiant-platinum.png', 'Radiant Platinum', '플래티넘을 3D 로', 'radiant.siwon.it.kr']];
    const tw = (portrait ? 560 : 540) * u, th = tw * 9 / 16;
    const tiles = works.map(([f, n, w, l], i) => { const img = asset(f); return `<div id="w${i}" style="opacity:0;display:flex;flex-direction:${portrait ? 'row' : 'column'};align-items:center;gap:${portrait ? 34 * u : 0}px">
<div style="width:${tw}px;height:${th}px;border-radius:${12 * u}px;background:${img ? `url('${img}') center/cover` : '#1d2230'};box-shadow:0 ${10 * u}px ${30 * u}px rgba(0,0,0,.6)"></div>
<div style="text-align:${portrait ? 'left' : 'center'}"><div style="font-size:${(portrait ? 40 : 36) * u}px;font-weight:800;margin-top:${portrait ? 0 : 18 * u}px">${n}</div>
<div style="font-size:${26 * u}px;color:#aab3c2;margin-top:${4 * u}px">${w}</div><div style="font-size:${24 * u}px;color:#7fb2ff;margin-top:${4 * u}px;font-weight:700">${l}</div></div></div>`; }).join('');
    return `${head}<div class="c"><div id="h" style="opacity:0;font-size:${34 * u}px;color:#aab3c2;letter-spacing:${3 * u}px;font-weight:600;margin-bottom:${(portrait ? 50 : 44) * u}px">만든 사람의 다른 작업</div>
<div style="display:flex;flex-direction:${portrait ? 'column' : 'row'};gap:${(portrait ? 46 : 40) * u}px">${tiles}</div></div>
${js(`const D=${D},ids=['h','w0','w1','w2'].map((i)=>document.getElementById(i));window.draw=(t)=>{const out=1-ease((t-(D-0.4))/0.4);ids.forEach((e,i)=>{e.style.opacity=(ease((t-i*0.15)/0.4)*out).toFixed(3)})}`)}`;
  }
  throw new Error(`card ${kind}: disclaimer | note | line | one | burst | word | logo | big | tag | white | black | wordmark | promo`);
}

/** Renders one still per card (at 60% of its length; note over grey so it can be seen) for review. */
async function preview() {
  const F = flags(), aspect = F.aspect ?? '16:9', [W, H] = SIZE[aspect], dir = ensure(resolve(OUT, 'cards', aspectKey(aspect)));
  const browser = await launchBrowser(), page = await browser.newPage({ viewport: { width: W, height: H } });
  await mirrorRaw(page);
  for (const [kind, opts] of [['disclaimer', {}], ['note', {}], ['line', { text: '1025마리 포켓몬이, 길목을 지킨다' }], ['one', { text: '사람들이 사라졌다' }], ['word', { text: '배치', art: 25 }], ['logo', {}], ['burst', { text: '사람이 사라진 성도,|길목을 지키는 건|포켓몬뿐' }], ['big', { text: '1. 1세대부터 9세대까지' }], ['tag', { text: '3세대' }], ['wordmark', {}], ['promo', {}]]) {
    await page.setContent(cardPage(kind, W, H, opts), { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    if (['note', 'big', 'tag'].includes(kind)) await page.evaluate(() => { document.body.style.background = '#556'; });
    await page.evaluate((t) => window.draw(t), (CARD_SECONDS[kind] ?? 1.5) * (kind === 'burst' ? 0.95 : 0.6));
    await page.screenshot({ path: resolve(dir, `${kind}.png`) });
    console.log(resolve(dir, `${kind}.png`));
  }
  await browser.close();
}
if (/cards\.mjs$/.test(process.argv[1] ?? '')) await preview();
