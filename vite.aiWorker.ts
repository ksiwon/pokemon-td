// vite.aiWorker.ts
// AI 엔진 웹 워커(src/ai/worker/aiWorker.ts)를 esbuild 로 **따로** 묶는 Vite 플러그인.
//
// 왜 Vite 의 기본 워커 번들(new Worker(new URL(...)))을 쓰지 않나:
//   개발 서버에서는 워커와 메인 스레드가 같은 모듈 그래프를 쓴다. 그래서 '워커에서만 Firebase·지갑·업적
//   모듈을 빈 껍데기로 바꾸기'가 개발 모드에서는 불가능하다(worker.plugins 는 빌드에서만 돈다).
//   워커 안에서 진짜 Firebase 가 초기화되면 인증·Firestore 연결이 하나 더 생기고, AI의 업적·지갑이
//   사람의 저장소로 새어 나갈 길이 생긴다. 그래서 개발·빌드 모두 이 플러그인이 같은 방식으로 묶는다.
//
// 쓰는 쪽: `import aiWorkerUrl from 'virtual:ai-worker-url'` → new Worker(aiWorkerUrl, { type: 'module' })
//   · 개발: /@ai-worker/ai-worker.js — 요청마다 새로 묶어 준다(소스를 고치면 다음 판에 바로 반영).
//   · 빌드: assets/ai-worker-[hash].js 로 내보낸다(/assets/* 는 영구 캐시 — 해시가 버전을 대신한다).

import path from 'node:path';
import { build, type Plugin as EsbuildPlugin } from 'esbuild';
import type { Plugin } from 'vite';

const VIRTUAL_ID = 'virtual:ai-worker-url';
const RESOLVED_ID = '\0' + VIRTUAL_ID;
const DEV_PATH = '/@ai-worker/ai-worker.js';

/** 워커에서 껍데기로 바꾸는 모듈(파일 이름 기준). 고르는 기준은 stubs/ 의 각 파일 머리말. */
const STUBBED = ['SaveService', 'WalletService', 'DatabaseService', 'AchievementService', 'MultiplayerService', 'CosmeticsService'];

function stubPlugin(root: string): EsbuildPlugin {
  const stubDir = path.resolve(root, 'src/ai/worker/stubs');
  const re = new RegExp(`(^|/)(${STUBBED.join('|')})$`);
  return {
    name: 'ai-worker-stubs',
    setup(b) {
      b.onResolve({ filter: re }, args => {
        const name = args.path.match(re)![2];
        return { path: path.join(stubDir, `${name}.ts`) };
      });
      // Vite 전용 `?url` import — 스탯표 주소는 부팅 때 메인 스레드가 넘긴다(stubs/statsUrl.ts).
      b.onResolve({ filter: /pokemonStats\.json\?url$/ }, () => ({ path: path.join(stubDir, 'statsUrl.ts') }));
      b.onResolve({ filter: /\?(url|raw)$/ }, args => ({ errors: [{ text: `ai-worker: unsupported import ${args.path}` }] }));
    },
  };
}

async function bundleWorker(root: string, prod: boolean, version: string): Promise<string> {
  const res = await build({
    entryPoints: [path.resolve(root, 'src/ai/worker/aiWorker.ts')],
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: 'es2020',
    write: false,
    minify: prod,
    sourcemap: prod ? false : 'inline',
    logLevel: 'silent',
    define: {
      'import.meta.env': JSON.stringify({ DEV: !prod, PROD: prod, MODE: prod ? 'production' : 'development' }),
      __APP_VERSION__: JSON.stringify(version),
    },
    plugins: [stubPlugin(root)],
  });
  return res.outputFiles[0].text;
}

export function aiWorkerPlugin(version: string): Plugin {
  let root = process.cwd();
  let isBuild = false;
  return {
    name: 'ai-worker',
    configResolved(cfg) {
      root = cfg.root;
      isBuild = cfg.command === 'build';
    },
    resolveId(id) {
      return id === VIRTUAL_ID ? RESOLVED_ID : null;
    },
    async load(id) {
      if (id !== RESOLVED_ID) return null;
      if (!isBuild) return `export default ${JSON.stringify(DEV_PATH)};`;
      const code = await bundleWorker(root, true, version);
      const ref = this.emitFile({ type: 'asset', name: 'ai-worker.js', source: code });
      return `export default import.meta.ROLLUP_FILE_URL_${ref};`;
    },
    configureServer(server) {
      server.middlewares.use(DEV_PATH, (_req, res) => {
        bundleWorker(root, false, version).then(code => {
          res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          res.setHeader('Cache-Control', 'no-store');
          res.end(code);
        }, err => {
          res.statusCode = 500;
          res.end(`/* ai-worker bundle failed */\nthrow new Error(${JSON.stringify(String(err?.message ?? err))});`);
        });
      });
    },
  };
}
