// src/game/render/mapScene.ts
// ─────────────────────────────────────────────────────────────────────────────
// 살아 있는 맵 — 정지 그림(배경 SVG, 480×320 도트) 한 장을 도트 하나당 3칸으로 펴서 WebGL 사각형 하나로 그리며 숨을 불어넣는다.
//   · 나무·덤불이 바람에 흔들리고(칸 단위로 밀어 도트가 뭉개지지 않는다), 물이 일렁이고 반짝인다
//   · 구름 그림자가 지나간다(세 단계 + 디더)
//   · 낮 ↔ 노을 ↔ 밤. 게임에 원래 있던 timeOfDay 가 처음으로 화면에 보인다
//   · 빛: 화로·수정·거점·투사체·폭발이 주변을 물들인다(밤·동굴에서 특히)
//
// WebGL 을 못 쓰거나 느린 기기(소프트웨어 렌더러)면 ok=false — 화면이 정지 그림 + 밤 덮개로 대신한다.
// 순수 시각 코드다. 엔진 상태를 바꾸지 않는다.
// ─────────────────────────────────────────────────────────────────────────────
import { rgb } from './pixel';
import type { MapTheme } from './mapThemes';

export interface SceneLight { x: number; y: number; r: number; a: number; color: string }
const W = 960, H = 640, TW = 1440, TH = 960, MAX_L = 24;

const VS = `attribute vec2 a; varying vec2 v; void main(){ v = vec2(a.x*.5+.5, .5-a.y*.5); gl_Position = vec4(a,0.,1.); }`;
const FS = `
precision highp float;
varying vec2 v;
uniform sampler2D uTex, uMask;
uniform float uT, uNight, uDusk, uCloud, uGloom, uDanger, uQ, uSplit;
uniform int uN;
uniform vec4 uL[${MAX_L}];
uniform vec3 uC[${MAX_L}];
const vec2 S = vec2(${TW}., ${TH}.);
float h2(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(h2(i), h2(i+vec2(1.,0.)), f.x), mix(h2(i+vec2(0.,1.)), h2(i+vec2(1.,1.)), f.x), f.y); }
float bayer(vec2 p){ p = mod(floor(p), 4.); float x = p.x, y = p.y;
  float a = mod(x,2.), b = mod(y,2.), c = floor(x/2.), d = floor(y/2.);
  float m = 4.*(mod(a+b,2.)*2. + b) + (mod(c+d,2.)*2. + d); return (m + .5) / 16.; }
void main(){
  vec2 px = floor(v * S / uQ) * uQ + uQ * .5;
  vec4 m = texture2D(uMask, px / S);
  vec2 off = vec2(0.);
  float gust = .5 + .5 * sin(px.x * .008 + px.y * .004 - uT * 1.1);
  if (m.g > .15) off.x = floor(sin(px.x * .045 + px.y * .11 + uT * 2.) * (.2 + .75 * gust) * m.g + .5) * 3.;
  if (m.r > .4) off = floor(vec2(sin(px.y * .16 + uT * 1.4) * 1.3, 0.) + .5) * 3.;
  vec2 q = px + off;
  vec4 m2 = texture2D(uMask, q / S);
  if ((m.r > .4) != (m2.r > .4)) q = px;
  vec3 col = texture2D(uTex, q / S).rgb;
  vec2 cell = floor(px / 3.); // 도트 하나
  float by = bayer(cell);

  // 물 — 흐르는 결 + 반짝임
  if (m.r > .4) {
    float n = vn(vec2(px.x * .035 + uT * .35, px.y * .09 - uT * .22)) + .5 * vn(vec2(px.x * .08 - uT * .5, px.y * .16));
    float band = step(.93, n + by * .1) - step(1.02, n + by * .1);
    col += vec3(.16, .2, .2) * band;
    vec2 g = floor(cell / 5.); float hh = h2(g);
    float tw = step(.965, hh) * step(.86, sin(uT * (1.4 + hh * 2.) + hh * 80.));
    vec2 c = abs(mod(cell, 5.) - 2.);
    if (tw > .5 && c.x + c.y < 1.5) col = mix(col, vec3(1.), .85);
  }

  // 구름 그림자
  if (uCloud > .01) {
    vec2 p = vec2(px.x / 340. - uT * .035, px.y / 230. + uT * .012);
    float n = vn(p) * .62 + vn(p * 2.1 + 7.) * .28 + vn(p * 4.3) * .1;
    float c = floor(clamp((n - .5) * 9., 0., 2.) + by * .9) / 2.;
    col *= 1. - .08 * min(c, 1.) * uCloud * (1. - uNight * .7);
  }

  // 빛 — 다섯 단계 띠 + 디더
  vec3 L = vec3(0.);
  vec2 w = px / S * vec2(${W}., ${H}.);
  for (int i = 0; i < ${MAX_L}; i++) {
    if (i >= uN) break;
    float d = distance(w, uL[i].xy) / uL[i].z;
    if (d < 1.) { float a = (1. - d) * (1. - d * .6); a = floor(a * 6. + by) / 6.; L += uC[i] * a * uL[i].w; }
  }

  // 낮 → 노을 → 밤
  float lum = dot(col, vec3(.3, .59, .11));
  vec3 dusk = mix(col, vec3(lum), .1) * vec3(1.12, .86, .74) + vec3(.05, .015, .03);
  // 밝은 바닥(눈·모래)은 더 누른다 — 같은 비율로 물들이면 눈밭이 새파랗게 뜬다
  // 바닥이 온통 밝은 맵(uSplit > 0)은 길도 그 문턱에 걸치게 한다. 바닥만 눌리면 길과 같은 색이 된다.
  float hi = uSplit > 0. ? smoothstep(.6, .8, lum) : smoothstep(.78, .92, lum);
  vec3 night = mix(col, vec3(lum), .06 + .25 * hi) * mix(vec3(.62, .73, .90), vec3(.60, .67, .84), hi) + vec3(.01, .02, .05);
  if (uSplit > 0.) night += (clamp(lum, uSplit - .12, uSplit + .12) - uSplit) * .5 * smoothstep(.5, .65, lum); // 길은 더 어둡게, 바닥은 더 밝게
  vec3 dark = mix(col, vec3(lum), .12) * vec3(.62, .6, .74);
  vec3 g = mix(mix(col, dusk, uDusk), night, uNight);
  g = mix(g, min(g, dark), uGloom);
  float dim = max(uNight, uGloom);
  g += col * L * mix(.22, 1.15, dim) + L * mix(.03, .07, dim);
  g = mix(g, col * 1.12, m.b * dim * .85);

  // 가장자리 — 옅은 비네트, 위험할 때 붉게
  vec2 e = min(w, vec2(${W}., ${H}.) - w);
  float ed = 1. - clamp(min(e.x, e.y) / 90., 0., 1.);
  g *= 1. - .16 * floor(ed * ed * 4. + by) / 4.;
  g = mix(g, vec3(.75, .06, .08), uDanger * floor(ed * 5. + by) / 5. * .4);
  gl_FragColor = vec4(g, 1.);
}`;

export interface SceneFrame { night: number; dusk: number; danger: number; lights: SceneLight[]; t: number }

export class MapScene {
  ok = false;
  private gl: WebGLRenderingContext | null = null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private tex: WebGLTexture | null = null;
  private mask: WebGLTexture | null = null;
  private q = 1;
  private theme: MapTheme | null = null;
  private loaded = false;
  private lbuf = new Float32Array(MAX_L * 4);
  private cbuf = new Float32Array(MAX_L * 3);
  private onLost = (e: Event) => { e.preventDefault(); this.ok = false; this.loaded = false; };

  constructor(private canvas: HTMLCanvasElement) {
    try {
      // 소프트웨어 렌더러면 받지 않는다 — 150만 칸을 CPU 로 칠하면 게임이 느려진다.
      const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, failIfMajorPerformanceCaveat: true, powerPreference: 'low-power' });
      if (!gl) return;
      this.gl = gl;
      const sh = (type: number, src: string) => {
        const s = gl.createShader(type) as WebGLShader; gl.shaderSource(s, src); gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
        return s;
      };
      const p = gl.createProgram() as WebGLProgram;
      gl.attachShader(p, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
      gl.useProgram(p);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      for (const n of ['uTex', 'uMask', 'uT', 'uNight', 'uDusk', 'uCloud', 'uGloom', 'uDanger', 'uQ', 'uSplit', 'uN', 'uL', 'uC']) this.u[n] = gl.getUniformLocation(p, n);
      gl.uniform1i(this.u.uTex, 0); gl.uniform1i(this.u.uMask, 1);
      canvas.addEventListener('webglcontextlost', this.onLost);
      this.ok = true;
    } catch (err) {
      console.warn('[mapScene] WebGL 을 쓸 수 없어 정지 그림으로 보여준다:', err);
      this.gl = null;
    }
  }

  get ready() { return this.ok && this.loaded; }

  /** 화면에 놓이는 폭(기기 px)에 맞춰 해상도를 고른다 — 작은 화면은 절반이면 충분하다. */
  setDisplayWidth(devW: number) {
    const q = devW < 900 ? 1.5 : 1;
    if (this.canvas.width === TW / q && this.q === q) return;
    this.q = q; this.canvas.width = TW / q; this.canvas.height = TH / q;
  }

  /** img 는 도트 한 칸이 정수 배로 떨어지는 SVG. 크기를 못 정하는 브라우저가 있어 캔버스에 펴서 올린다. */
  setMap(img: HTMLImageElement, theme: MapTheme, isObstacle: (tx: number, ty: number) => boolean) {
    const gl = this.gl; if (!gl || !this.ok) return;
    this.theme = theme;
    const up = (unit: number, prev: WebGLTexture | null, src: TexImageSource) => {
      if (prev) gl.deleteTexture(prev);
      const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, w, gl.CLAMP_TO_EDGE);
      for (const f of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, f, gl.LINEAR);
      return t;
    };
    // 투명 칸의 색이 사라지지 않게(마스크는 알파를 쓰지 않는다)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0);
    const flat = document.createElement('canvas'); flat.width = TW; flat.height = TH;
    (flat.getContext('2d') as CanvasRenderingContext2D).drawImage(img, 0, 0, TW, TH);
    this.tex = up(0, this.tex, flat);
    this.mask = up(1, this.mask, buildMask(img, theme, isObstacle));
    this.loaded = true;
  }

  render(f: SceneFrame) {
    const gl = this.gl; if (!gl || !this.ready || !this.theme) return;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.uniform1f(this.u.uT, f.t); gl.uniform1f(this.u.uNight, f.night); gl.uniform1f(this.u.uDusk, f.dusk);
    gl.uniform1f(this.u.uCloud, this.theme.cloud); gl.uniform1f(this.u.uGloom, this.theme.gloom); gl.uniform1f(this.u.uSplit, this.theme.nightSplit ?? 0);
    gl.uniform1f(this.u.uDanger, f.danger); gl.uniform1f(this.u.uQ, this.q);
    const n = Math.min(MAX_L, f.lights.length);
    for (let i = 0; i < n; i++) {
      const l = f.lights[i], c = rgb(l.color);
      this.lbuf.set([l.x, l.y, Math.max(1, l.r), l.a], i * 4);
      this.cbuf.set([c[0] / 255, c[1] / 255, c[2] / 255], i * 3);
    }
    gl.uniform1i(this.u.uN, n); gl.uniform4fv(this.u.uL, this.lbuf); gl.uniform3fv(this.u.uC, this.cbuf);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    const gl = this.gl, cv = this.canvas;
    if (gl) {
      gl.deleteTexture(this.tex); gl.deleteTexture(this.mask);
      // 화면에서 정말 빠졌을 때만 컨텍스트를 돌려준다(StrictMode 는 같은 캔버스로 바로 다시 만든다).
      // 돌려주지 않으면 판을 거듭할수록 쌓여 브라우저 상한(16개)에 걸린다.
      setTimeout(() => { if (!cv.isConnected) gl.getExtension('WEBGL_lose_context')?.loseContext(); }, 1000);
    }
    this.gl = null; this.ok = false; this.loaded = false;
  }
}

/** 그림에서 '움직일 곳'을 고른다 — R 물 · G 흔들리는 잎 · B 스스로 빛나는 곳. */
function buildMask(img: HTMLImageElement, theme: MapTheme, isObstacle: (tx: number, ty: number) => boolean): HTMLCanvasElement {
  const w = 480, h = 320, z = W / w; // 그림의 도트와 1:1
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const g = cv.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
  g.drawImage(img, 0, 0, w, h);
  const im = g.getImageData(0, 0, w, h), d = im.data;
  const obs = new Uint8Array(15 * 10);
  for (let y = 0; y < 10; y++) for (let x = 0; x < 15; x++) obs[y * 15 + x] = isObstacle(x, y) ? 1 : 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 4, r = d[i], gr = d[i + 1], b = d[i + 2];
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), s = mx ? (mx - mn) / mx : 0;
    const wx = x * z, wy = y * z;
    let water = 0, leaf = 0, glow = 0;
    if (b > r * 1.35 && b >= gr * 0.95 && s > 0.3) for (const q of theme.water) if (wx >= q[0] && wy >= q[1] && wx <= q[2] && wy <= q[3]) { water = 255; break; }
    // 초록(눈 맵은 청록 침엽수까지) — 장애물 칸 안에서만 흔든다. 잔디 바닥까지 밀면 땅이 울렁거린다.
    if (!water && obs[Math.min(9, (wy / 64) | 0) * 15 + Math.min(14, (wx / 64) | 0)]) {
      if (gr > r * 1.06 && gr > b * 1.02) leaf = 255;
      else if (theme.weather === 'snow' && gr >= r && mx > 60) leaf = 170;
    }
    if (mx > 150 && s > 0.3) for (const l of theme.lights) {
      const dd = Math.hypot(wx - l.x, wy - l.y);
      if (dd < 44 && (l.flame ? r > b * 1.5 : b > gr * 1.05 || b > r * 1.2)) { glow = 255; break; }
    }
    d[i] = water; d[i + 1] = leaf; d[i + 2] = glow; d[i + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  // 잎 가장자리는 부드럽게 — 흔들리는 칸과 멈춘 칸의 경계가 잘려 보이지 않게
  const cv2 = document.createElement('canvas'); cv2.width = w; cv2.height = h;
  const g2 = cv2.getContext('2d') as CanvasRenderingContext2D;
  g2.filter = 'blur(0.8px)'; g2.drawImage(cv, 0, 0);
  return cv2;
}
