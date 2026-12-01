// scripts/shotsMulti.mjs
// 멀티 화면 점검(AI 대전 경로) — 오프라인으로 들어가 모드 선택 → AI 대전 준비 → 게임 → 결과 창까지 찍는다.
// AI 대전은 이 기기 안에서만 돌아 로그인도 서버도 필요 없다. 그래서 어느 포트에서든 돈다.
//
// 결과 창은 한 판을 끝까지 돌리면 너무 오래 걸려서, 인메모리 저장소에 직접 "AI 전원 탈락"을 써서 부른다.
// (dev 서버에서는 페이지 안에서 앱과 같은 모듈 인스턴스를 import 할 수 있다)
//
// 전제:  dev 서버가 떠 있을 것(SHOTS_BASE 로 주소 지정, 기본 http://localhost:5181)
// 사용:  node scripts/shotsMulti.mjs   →  shots/multi-*.png

import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.SHOTS_BASE ?? 'http://localhost:5181';
const LANG = process.env.SHOTS_LANG ?? 'ko';
const OUT = 'shots';
const SIZES = { desktop: { width: 1280, height: 900 }, mobile: { width: 390, height: 844 }, landscape: { width: 844, height: 390 } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];
const T = LANG === 'ko'
  ? { offline: '오프라인으로 플레이', multi: /멀티/, pve: 'AI 대전', pvp: '유저 대전', start: '게임 시작', over: '게임 종료', skip: '다시 보지 않기', modeMark: '두 모드의 규칙은 같습니다' }
  : { offline: 'Play Offline', multi: /Multi/, pve: 'vs AI', pvp: 'vs Players', start: 'Start Game', over: 'Game Over', skip: 'show again', modeMark: 'Both modes share' };

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();

for (const [label, viewport] of Object.entries(SIZES)) {
  if (process.env.SHOTS_ONLY && process.env.SHOTS_ONLY !== label) continue;
  const ctx = await browser.newContext({ viewport, locale: LANG === 'ko' ? 'ko-KR' : 'en-US' });
  await ctx.addInitScript(lang => {
    localStorage.setItem('language', lang);
    // 칭호와 테두리를 끼운 상태로 시작한다 — 결과 창의 이름표를 보기 위해서.
    if (!localStorage.getItem('pokemon-td-cosmetics-v1')) {
      localStorage.setItem('pokemon-td-cosmetics-v1', JSON.stringify({
        version: 1, titles: ['champion'], frames: ['plain', 'gold'], title: 'champion', frame: 'gold',
      }));
    }
  }, LANG);
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/firebase|appcheck|403|net::ERR|requestStorageAccess|Failed to load resource/i.test(m.text())) problems.push(`[${label}] console: ${m.text().slice(0, 200)}`); });
  page.on('pageerror', e => problems.push(`[${label}] pageerror: ${e.message.slice(0, 200)}`));
  const shot = async name => {
    await sleep(400);
    await page.screenshot({ path: `${OUT}/multi-${name}@${label}${LANG === 'ko' ? '' : '.' + LANG}.png` });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) problems.push(`[${name}@${label}] 가로 넘침 ${over}px`);
    console.log(`  📷 multi-${name}@${label}`);
  };

  try {
    await page.goto(BASE);
    await page.getByText(T.offline, { exact: false }).first().click();
    await page.getByRole('button', { name: T.multi }).first().waitFor({ timeout: 15000 });
    await shot('menu');

    await page.getByRole('button', { name: T.multi }).first().click();
    // 처음 들어가면 멀티 가이드가 먼저 뜬다 — 한 장 찍고 닫는다.
    await sleep(600);
    const skip = page.getByText(T.skip, { exact: false });
    if (await skip.count()) {
      await shot('guide');
      await skip.first().click();            // 체크박스
      await page.getByRole('button', { name: '✕' }).first().click();
      await sleep(300);
    }
    await page.getByText(T.modeMark, { exact: false }).first().waitFor({ timeout: 10000 });
    await shot('mode-select');

    await page.getByRole('button', { name: new RegExp(T.pve) }).first().click();
    await page.getByRole('button', { name: T.start, exact: true }).waitFor({ timeout: 10000 });
    await shot('pve-setup');

    // 세로로 든 폰에서는 게임 화면이 '가로로 돌려주세요'를 띄운다(기존 규칙) — 준비 화면까지만 본다.
    if (label === 'mobile') {
      // 끝까지 내린 모습도 본다 — 떠 있는 설정 버튼이 마지막 줄을 가리지 않는지.
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('*')) {
          if (el.scrollHeight > el.clientHeight + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowY)) el.scrollTop = el.scrollHeight;
        }
        window.scrollTo(0, document.body.scrollHeight);
      });
      await shot('pve-setup-bottom');
      await ctx.close();
      continue;
    }

    await page.getByRole('button', { name: T.start, exact: true }).click();
    // 로딩 → 게임 화면. 캔버스가 뜰 때까지.
    await page.waitForSelector('canvas', { timeout: 30000 });
    await sleep(6000);
    await shot('pve-game');

    // AI 를 전부 탈락시켜 결과 창을 부른다.
    const forced = await page.evaluate(async () => {
      const mem = await import('/src/services/rtdb/memoryRtdb.ts');
      const states = mem.readServer('gameStates');
      const roomId = states && Object.keys(states)[0];
      if (!roomId) return { ok: false, why: 'gameStates 없음' };
      const players = states[roomId].players;
      const list = Array.isArray(players) ? players.map((p, i) => [String(i), p]) : Object.entries(players);
      let n = 0;
      for (const [key, p] of list) {
        if (!String(p.userId).startsWith('ai_')) continue;
        await mem.update(mem.ref(null, `gameStates/${roomId}/players/${key}`), { lives: 0, isAlive: false });
        n++;
      }
      return { ok: true, roomId, killed: n, names: list.map(([, p]) => p.userId) };
    });
    console.log('   강제 종료:', JSON.stringify(forced));
    await page.getByText(T.over, { exact: false }).first().waitFor({ timeout: 90000 });
    await shot('pve-gameover');
  } catch (e) {
    problems.push(`[${label}] 흐름 중단: ${String(e.message).split('\n')[0]}`);
    await page.screenshot({ path: `${OUT}/multi-FAILED@${label}.png` }).catch(() => {});
    const txt = await page.evaluate(() => document.body.innerText.slice(0, 600)).catch(() => '');
    console.log('   화면 글자:', txt.replace(/\n+/g, ' | '));
  }
  await ctx.close();
}

await browser.close();
console.log(problems.length ? `\n문제 ${problems.length}건:\n` + problems.map(p => ' - ' + p).join('\n') : '\n문제 없음');
process.exit(problems.length ? 1 : 0);
