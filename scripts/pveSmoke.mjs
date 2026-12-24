// scripts/pveSmoke.mjs
//
// AI 대전(PvE) 실구동 점검 — `npm run e2e:pve`
//
// 왜 있나: AI 대전은 "서버 없이, 멀티 규칙으로" 도는 게 전부다. 그 두 가지는 시뮬(sim:pve)이
// 서비스 계층까지만 확인하고, **화면이 실제로 멀티로 뜨는지**는 브라우저에서만 보인다.
// 실제로 났던 일: 준비 화면에 "남은 AI 대전을 접는" 정리 코드를 달았더니, 시작 → 로딩 → 게임으로
// 넘어가는 사이 라우터가 준비 화면을 한 번 더 마운트해 방금 시작한 판을 지웠다. 게임은 떴지만
// **싱글 플레이로** 떴다. 타입 검사도, 빌드도, 시뮬도 초록이었다.
//
// 하는 일(오프라인 모드, 약 4분):
//   메인 → 「타워디펜스 X TFT PvE」 → 준비 → 시작 → [멀티로 떴는가] → 포켓몬 3마리 배치
//   → 3웨이브 뒤 첫 배틀 → 요약 닫기 → 다음 웨이브 → 메뉴에서 나가기 → 메인 메뉴(/)
// 확인하는 것:
//   · 게임 화면이 멀티다(라운드 표시 R0, '웨이브 시작' 버튼 없음)
//   · 첫 배틀 페이즈에 들어가고, 끝난 뒤 다음 웨이브가 이어진다
//   · 나가기 확인창이 뜨고, 수락하면 메인 메뉴로 돌아간다(멀티 두 갈래를 고르던 /multi 는 2026-12-05에 없앴다)
//   · 처음부터 끝까지 Firebase 데이터 요청(RTDB·Firestore·Auth)이 0건이다
//   · 페이지 오류(pageerror)가 0건이다
//   · AI 엔진 웹 워커가 뜨고, 어느 AI도 예전 AI(LegacyAIPlayer)로 물러서지 않는다
//
// 전제: dev 서버가 떠 있어야 한다(5180 또는 5173 — scripts/shots.mjs 와 같다). UI 언어는 한국어.

import { chromium } from 'playwright';

const PORTS = [5180, 5173];
async function findBase() {
  if (process.env.SMOKE_BASE) return process.env.SMOKE_BASE;
  for (const port of PORTS) {
    try {
      const res = await fetch(`http://localhost:${port}/`, { signal: AbortSignal.timeout(1500) });
      if (res.ok) return `http://localhost:${port}`;
    } catch { /* 다음 포트 */ }
  }
  console.error(`dev 서버를 못 찾았다 (${PORTS.join(', ')}). 먼저 \`npm run dev\` 를 띄울 것.`);
  process.exit(1);
}
const BASE = await findBase();
const sleep = ms => new Promise(r => setTimeout(r, ms));
/** RTDB · Firestore · Auth — AI 대전에서는 한 건도 나가면 안 된다. (App Check 토큰 교환은 앱이 뜰 때 나가는 별개의 요청이다.) */
const FIREBASE_DATA = /firebaseio\.com|firebasedatabase\.app|firestore\.googleapis|identitytoolkit|securetoken\.googleapis/;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ko-KR' });
const page = await ctx.newPage();
const pageErrors = [], dataRequests = [];
page.on('pageerror', e => pageErrors.push(String(e).slice(0, 200)));
page.on('request', r => { if (FIREBASE_DATA.test(r.url())) dataRequests.push(`${r.method()} ${r.url().slice(0, 100)}`); });
page.on('websocket', ws => { if (FIREBASE_DATA.test(ws.url())) dataRequests.push(`WS ${ws.url().slice(0, 100)}`); });
// AI 엔진(웹 워커) — 떴는가, 예전 AI로 물러서지 않았는가(src/services/AIPlayer.ts).
const workers = [], aiFallbacks = [];
page.on('worker', w => workers.push(w.url()));
page.on('console', m => { const t = m.text(); if (/engine failed|falling back to legacy/.test(t)) aiFallbacks.push(t.slice(0, 200)); });
await page.addInitScript(() => {
  try { localStorage.setItem('language', 'ko'); localStorage.setItem('pokemon-td-tutorial-multi-v1', 'true'); } catch { /* ignore */ }
});

const checks = [];
const check = (name, ok, detail = '') => { checks.push({ name, ok }); console.log(`  ${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  — ${detail}` : ''}`); };
const bodyText = () => page.evaluate(() => document.body.innerText);

try {
  await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' });
  await page.getByText(/오프라인으로 플레이/).first().click();
  await page.waitForURL(u => new URL(u).pathname === '/', { timeout: 15000 });
  // 메뉴 이름은 「타워디펜스 X TFT PvE」 — 줄바꿈 자리를 정하려고 U+00A0 를 섞어 쓰므로 \s 로 맞춘다.
  await page.getByRole('button', { name: /TFT\sPvE/ }).first().click();
  await page.waitForURL(/\/multi\/ai$/);
  await sleep(500);
  await page.getByText('게임 시작', { exact: true }).click();
  await page.waitForURL(/\/game$/, { timeout: 180000 });
  await sleep(3000);

  const hud = await bodyText();
  check('게임 화면이 멀티로 떴다 (라운드 표시가 있고 "웨이브 시작" 버튼이 없다)',
    /\bR0\b/.test(hud) && !/웨이브 시작/.test(hud), hud.match(/골드[\s\S]{0,40}/)?.[0].replace(/\s+/g, ' '));

  // 놓을 자리는 맵 좌표(960×640)로 적고, 화면의 실제 맵 위치로 바꿔 누른다 — 배치가 바뀌어도 같은 칸을 누르게.
  const stageToPage = (gx, gy) => page.evaluate(([gx, gy]) => {
    const r = window.Konva.stages[0].content.getBoundingClientRect();
    const s = r.width / 960;
    return [r.x + gx * s, r.y + gy * s];
  }, [gx, gy]);
  for (const [gx, gy] of [[352, 224], [480, 352], [608, 224]]) {
    // 「포켓몬 (20G)」 — 예전 표기 「(20원)」도 받는다. 괄호까지 맞춰야 상점의 「20G」 칸을 안 누른다.
    await page.locator('button', { hasText: /\(20(원|G)\)/ }).first().click();
    await sleep(2200);
    await page.getByText(/^총합/).first().click();
    // 기술 정보를 받아 오는 동안 창이 떠 있다 — 손에 들릴 때(「취소 (환불)」)까지 기다렸다가 판을 누른다.
    await page.getByText(/취소 \(환불\)/).first().waitFor({ timeout: 15000 });
    await sleep(300);
    const [x, y] = await stageToPage(gx, gy);
    await page.mouse.click(x, y);
    await sleep(700);
  }
  check('포켓몬 3마리를 사서 놓았다', /3\s*\/6/.test(await bodyText()));

  let t = Date.now(), inBattle = false;
  while (Date.now() - t < 240000) {
    if (/TFT 배틀 아레나/.test(await bodyText())) { inBattle = true; break; }
    await sleep(700);
  }
  check('3웨이브 뒤 첫 배틀 페이즈에 들어갔다', inBattle, `${Math.round((Date.now() - t) / 1000)}초`);

  t = Date.now();
  let summary = false, nextRound = null;
  while (Date.now() - t < 180000) {
    const next = page.getByText('다음 라운드로', { exact: true });
    if (await next.count()) { summary = true; await next.first().click().catch(() => {}); await sleep(600); }
    const txt = await bodyText();
    const m = txt.match(/\bR(\d+)\b/);
    if (summary && m && Number(m[1]) >= 4 && !/TFT 배틀 아레나/.test(txt)) { nextRound = m[0]; break; }
    await sleep(700);
  }
  check('배틀 요약이 뜨고, 닫으면 다음 웨이브가 이어진다', summary && nextRound !== null, nextRound ?? '');

  const dialogs = [];
  page.on('dialog', d => { dialogs.push(d.message()); d.accept().catch(() => {}); });
  await page.locator('button', { hasText: '메뉴' }).last().click({ timeout: 8000 });
  await sleep(400);
  await page.getByText(/메인 ?메뉴/).last().click({ timeout: 5000 });
  await sleep(3000);
  check('나가기 확인창이 뜨고, 수락하면 메인 메뉴(/)로 돌아간다',
    dialogs.length === 1 && new URL(page.url()).pathname === '/', new URL(page.url()).pathname);
} catch (err) {
  check('끝까지 진행', false, String(err).slice(0, 200));
}

check('Firebase 데이터 요청 0건 (RTDB · Firestore · Auth)', dataRequests.length === 0, dataRequests.slice(0, 3).join(' | '));
check('페이지 오류 0건', pageErrors.length === 0, pageErrors.slice(0, 2).join(' | '));
check('AI 엔진 워커가 떴고, 예전 AI로 물러선 자리가 없다',
  workers.some(u => /ai-worker/.test(u)) && aiFallbacks.length === 0,
  aiFallbacks[0] ?? (workers.find(u => /ai-worker/.test(u)) ? '' : `워커 없음: ${workers.join(', ')}`));

await browser.close();
const failed = checks.filter(c => !c.ok).length;
console.log(`\n결과: ${checks.length - failed} pass / ${failed} fail`);
process.exit(failed ? 1 : 0);
