// scripts/checkBundle.mjs
// 배포 번들(dist/)에 **들어가면 안 되는 값**이 없는지 본다. `npm run build:check` — 빌드 직후에 돌린다.
//   · App Check 디버그 토큰(.env 의 VITE_FIREBASE_APPCHECK_DEBUG_TOKEN) — App Check 를 무력화하는 값이다.
//     firebase.ts 는 `import.meta.env.DEV` 분기 안에서만 읽어 PROD 빌드에선 빠지지만, import.meta.env 를
//     통째로 참조하는 코드가 생기면 Vite 가 이 값까지 번들에 박는다(포쿠이즈에서 실제로 한 번 실렸다).
//   · .env·.env.local 에만 있고 공개값 목록(.env.production — Cloudflare 빌드가 쓰는 공개 설정)에 없는 값 전부.
//     지금은 디버그 토큰 하나뿐이지만, 나중에 비밀이 .env 에 더해져도 같은 그물에 걸린다.
//   · 서비스 계정 키 조각(`"private_key"`, PEM 머리) — RTDB·Firestore 전체 권한이다.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
if (!existsSync(DIST)) {
  console.error('✗ 번들 점검: dist/ 가 없다 — npm run build 를 먼저 돌릴 것');
  process.exit(1);
}

const walk = dir => readdirSync(dir).flatMap(n => {
  const p = join(dir, n);
  return statSync(p).isDirectory() ? walk(p) : [p];
});
const files = walk(DIST).filter(f => /\.(js|mjs|css|html|json|map|txt)$/.test(f));

/** .env 꼴 파일을 { 키: 값 } 으로(없으면 빈 객체). 따옴표는 벗긴다. */
const readEnv = file => {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2').trim();
  }
  return out;
};

// 공개값: Cloudflare 빌드가 쓰는 .env.production 의 키들(번들에 들어가는 게 정상).
const publicKeys = new Set(Object.keys(readEnv('.env.production')));
// 비밀 후보: 로컬 .env 류 가운데 공개 목록에 없는 값 + 이 프로세스 환경변수의 디버그 토큰(빌드 환경의 다른 변수는 대조하지 않는다).
const local = { ...readEnv('.env'), ...readEnv('.env.local'), ...readEnv('.env.production.local') };
const secrets = new Map();
for (const [k, v] of Object.entries(local)) {
  if (!publicKeys.has(k) && v.length >= 8) secrets.set(k, v);
}
const envToken = process.env.VITE_FIREBASE_APPCHECK_DEBUG_TOKEN ?? '';
if (envToken.length >= 8) secrets.set('VITE_FIREBASE_APPCHECK_DEBUG_TOKEN', envToken);

const NAME_MARKERS = ['VITE_FIREBASE_APPCHECK_DEBUG_TOKEN'];
const KEY_MARKERS = [/"private_key"\s*:/, /-----BEGIN [A-Z ]*PRIVATE KEY-----/];

const problems = [];
for (const f of files) {
  const text = readFileSync(f, 'utf8');
  for (const [k, v] of secrets) {
    if (text.includes(v)) problems.push(`${f}: .env 의 비밀값 ${k} 가 들어 있다`);
  }
  for (const name of NAME_MARKERS) {
    if (text.includes(name)) problems.push(`${f}: 환경변수 이름 ${name} 이 들어 있다(import.meta.env 를 통째로 쓰는 코드가 있는지 볼 것)`);
  }
  for (const re of KEY_MARKERS) {
    if (re.test(text)) problems.push(`${f}: 서비스 계정 키 조각(${re.source})이 들어 있다`);
  }
}

if (problems.length) {
  console.error(['✗ 번들 점검 실패', ...problems].join('\n'));
  process.exit(1);
}
console.log(`✓ 번들 점검 통과 (${files.length}개 파일, 비밀 후보 ${secrets.size}개 대조)`);
