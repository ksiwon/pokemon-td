// Shared bits of the promo pipeline (tools/reels — ported from pokekart tooling/reels): output paths, ffmpeg/ffprobe calls, the browser, the capture server and fonts.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../..');
export const CLIENT = ROOT;
/** Everything the pipeline writes (outside the repo: the sibling folder games-post; REELS_OUT=<folder> keeps earlier takes untouched). */
export const OUT = process.env.REELS_OUT ? resolve(process.env.REELS_OUT) : resolve(ROOT, '../games-post/pokemon-aegis/work');
export const FPS = 30;
export const PORT = 5301;
/** '16:9w' = the wide capture for the vertical cut: desktop layout at 1920x1080 CSS px, drawn at 1.5x (2880x1620 frames) so a 9:16 crop stays sharp. */
export const SIZE = { '16:9': [1920, 1080], '9:16': [1080, 1920], '16:9w': [1920, 1080], '9:16c': [1080, 1920] };
export const SCALE = { '16:9w': 1.5 };
export const aspectKey = (a) => a.replace(':', 'x');
export const takeDir = (aspect, id) => resolve(OUT, 'take', aspectKey(aspect), id);
export const ensure = (d) => { mkdirSync(d, { recursive: true }); return d; };

export function flags(argv = process.argv.slice(2)) {
  const f = { _: [] };
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) f[m[1]] = m[2] ?? true; else f._.push(a);
  }
  return f;
}

/** ffmpeg with errors on stderr; argv without the leading binary. */
export const ff = (argv, opts = {}) => execFileSync('ffmpeg', ['-y', '-v', 'error', ...argv], { stdio: ['ignore', 'ignore', 'inherit'], maxBuffer: 1 << 28, ...opts });
/** ffmpeg whose stdout is wanted (raw frames, PCM). */
export const ffOut = (argv) => execFileSync('ffmpeg', ['-v', 'error', ...argv], { maxBuffer: 1 << 30 });
export const duration = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());
/** Integrated loudness (EBU R128, LUFS) of a file. */
export function lufs(file) {
  const err = spawnSync('ffmpeg', ['-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const i = [...err.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1), tp = [...err.matchAll(/Peak:\s+(-?[\d.]+) dBFS/g)].at(-1);
  if (!i) throw new Error(`${file}: loudness not measured`);
  return { i: Number(i[1]), truePeak: tp ? Number(tp[1]) : null };
}
/** H.264 settings for every intermediate and final file (30 fps, yuv420p, visually lossless). */
export const ENC = ['-r', String(FPS), '-c:v', 'libx264', '-crf', '14', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-color_range', 'tv'];

/** Playwright's full Chromium (GPU through ANGLE/D3D11); falls back to Playwright's default build. */
export async function launchBrowser(extra = []) {
  const { chromium } = await import('playwright');
  const base = process.env.LOCALAPPDATA ? resolve(process.env.LOCALAPPDATA, 'ms-playwright') : null;
  let executablePath;
  if (base && existsSync(base)) {
    const { readdirSync } = await import('node:fs');
    const dirs = readdirSync(base).filter((d) => /^chromium-\d+$/.test(d)).sort((a, b) => Number(b.split('-')[1]) - Number(a.split('-')[1]));
    for (const d of dirs) { const exe = resolve(base, d, 'chrome-win64/chrome.exe'); if (existsSync(exe)) { executablePath = exe; break; } }
  }
  const angle = process.platform === 'win32' ? 'd3d11' : process.platform === 'darwin' ? 'metal' : 'default';
  return chromium.launch({ ...(executablePath ? { executablePath } : {}), args: [`--use-angle=${angle}`, '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...extra] });
}

/** True when something answers on the capture port. */
export async function serverUp(port = PORT) {
  try { const r = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(3000) }); return r.ok; } catch { return false; }
}
/**
 * Starts the capture server (vite.reels.config.ts) unless one already answers on the port. Returns a stop() that only stops a
 * server this call started.
 */
export async function startServer(port = PORT) {
  if (await serverUp(port)) return { started: false, stop: async () => {} };
  const vite = resolve(ROOT, 'node_modules/vite/bin/vite.js');
  const child = spawn(process.execPath, [vite, '--config', resolve(ROOT, 'tools/reels/vite.reels.config.ts'), '--port', String(port), '--strictPort'], { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  let log = '';
  child.stdout.on('data', (d) => { log += d; }); child.stderr.on('data', (d) => { log += d; });
  for (let i = 0; i < 120; i++) {
    if (await serverUp(port)) break;
    if (child.exitCode !== null) throw new Error(`capture server exited:\n${log.slice(-2000)}`);
    await new Promise((r) => setTimeout(r, 500));
  }
  if (!(await serverUp(port))) { child.kill(); throw new Error(`capture server did not answer on ${port}:\n${log.slice(-2000)}`); }
  const stop = async () => {
    if (child.exitCode !== null) return;
    // Windows: kill the whole tree (vite + esbuild service)
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); else child.kill();
  };
  return { started: true, stop, pid: child.pid };
}

/**
 * Pretendard (the card face, as in radiant/cosmic): the locally installed OTFs, embedded as data URIs (setContent pages are
 * about:blank and may not load file://). Falls back to the jsDelivr CSS when no local copy exists.
 */
export function pretendardCss() {
  const dirs = [process.env.LOCALAPPDATA && resolve(process.env.LOCALAPPDATA, 'Microsoft/Windows/Fonts'), 'C:/Windows/Fonts', process.env.HOME && resolve(process.env.HOME, 'Library/Fonts'), '/Library/Fonts'].filter(Boolean);
  const faces = [];
  for (const [w, name] of [[500, 'Medium'], [600, 'SemiBold'], [700, 'Bold'], [800, 'ExtraBold'], [900, 'Black']]) {
    const file = dirs.map((d) => resolve(d, `Pretendard-${name}.otf`)).find((f) => existsSync(f));
    if (file) faces.push(`@font-face{font-family:Pretendard;font-weight:${w};src:url(data:font/otf;base64,${readFileSync(file).toString('base64')}) format('opentype')}`);
  }
  if (faces.length) return `<style>${faces.join('')}</style>`;
  return '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.min.css">';
}
/** A TTF/OTF path ffmpeg drawtext can read (labels on review sheets), escaped for a filter argument. */
export function labelFont() {
  const cands = [process.env.LOCALAPPDATA && resolve(process.env.LOCALAPPDATA, 'Microsoft/Windows/Fonts/Pretendard-Bold.otf'), '/System/Library/Fonts/AppleSDGothicNeo.ttc', 'C:/Windows/Fonts/malgunbd.ttf', 'C:/Windows/Fonts/malgun.ttf', 'C:/Windows/Fonts/arial.ttf'].filter(Boolean);
  const f = cands.find((c) => existsSync(c));
  return f ? f.replace(/\\/g, '/').replace(/:/g, '\\:') : null;
}
/**
 * raw.githubusercontent.com (PokeAPI sprites, official artwork) fails its TLS handshake on some networks (seen 2026-12-07 on the Mac):
 * every request to it is answered from the same file on jsDelivr's GitHub mirror instead. `target` = a Playwright context or page.
 */
export async function mirrorRaw(target) {
  await target.route(/^https:\/\/raw\.githubusercontent\.com\//, async (route) => {
    const m = /^https:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)\/(.*)$/.exec(route.request().url());
    if (!m) return route.continue();
    for (let i = 0; i < 3; i++) {
      try { const response = await route.fetch({ url: `https://cdn.jsdelivr.net/gh/${m[1]}/${m[2]}@${m[3]}/${m[4]}`, timeout: 30000 }); return route.fulfill({ response, headers: { ...response.headers(), 'access-control-allow-origin': '*' } }); } catch { /* retry */ }
    }
    return route.abort();
  });
}
