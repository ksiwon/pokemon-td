// vitest.e2e.config.ts — 실제 firebase SDK + 에뮬레이터 + 실제 MultiplayerService. 실행: npm run rules:e2e
// 시뮬(vitest.sim.config.ts)과 다른 점은 하나다: firebase/database 를 갈아 끼우지 않는다.
import { defineConfig } from 'vitest/config';
import path from 'path';
const r = (p: string) => path.resolve(__dirname, p);
export default defineConfig({
  resolve: {
    alias: [
      { find: /^.*[/\\]config[/\\]firebase$/, replacement: r('sim/e2e/firebase.ts') },
      { find: /^.*[/\\]AuthService$/, replacement: r('sim/support/mocks/AuthService.ts') },
      { find: /^.*[/\\]DatabaseService$/, replacement: r('sim/support/mocks/DatabaseService.ts') },
      { find: /^virtual:ai-worker-url$/, replacement: r('sim/support/mocks/aiWorkerUrl.ts') },
    ],
  },
  test: {
    environment: 'node', include: ['sim/e2e/**/*.e2e.ts'], setupFiles: ['sim/support/bootstrap.ts'],
    disableConsoleIntercept: true, testTimeout: 180_000, hookTimeout: 60_000, sequence: { concurrent: false }, fileParallelism: false,
  },
});
