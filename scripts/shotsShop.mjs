// scripts/shotsShop.mjs
// 꾸미기 상점 화면 점검 — 오프라인으로 들어가 상점을 열고, 실제로 사고 끼워 보며 찍는다.
// 로그인이 필요 없어서 어느 포트에서든 돈다.
//
// 전제:  dev 서버가 떠 있을 것(SHOTS_BASE 로 주소 지정, 기본 http://localhost:5181)
// 사용:  node scripts/shotsShop.mjs   →  shots/shop-*.png

import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.SHOTS_BASE ?? 'http://localhost:5181';
const OUT = 'shots';
const SIZES = { desktop: { width: 1280, height: 900 }, mobile: { width: 390, height: 844 }, landscape: { width: 844, height: 390 } };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const problems = [];

await mkdir(OUT, { recursive: true });
const browser = await chromium.launch();

for (const [label, viewport] of Object.entries(SIZES)) {
  const ctx = await browser.newContext({ viewport, locale: 'ko-KR' });
  // 지갑을 미리 채워 둔다(미니 포켓 시절 세이브에서 이관되는 경로로).
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('pokemon-td-cards-v1') && !localStorage.getItem('pokemon-td-wallet-v1')) {
      localStorage.setItem('pokemon-td-cards-v1', JSON.stringify({ version: 1, wallet: { coins: 3000, starShards: 120 } }));
    }
    localStorage.setItem('language', 'ko');
  });
  const page = await ctx.newPage();
  page.on('console', m => { if (m.type() === 'error' && !/firebase|appcheck|403|net::ERR|requestStorageAccess/i.test(m.text())) problems.push(`[${label}] console: ${m.text().slice(0, 160)}`); });
  page.on('pageerror', e => problems.push(`[${label}] pageerror: ${e.message.slice(0, 160)}`));
  const shot = async name => {
    await sleep(350);
    await page.screenshot({ path: `${OUT}/shop-${name}@${label}.png` });
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    if (over > 1) problems.push(`[${name}@${label}] 가로 넘침 ${over}px`);
    console.log(`  📷 shop-${name}@${label}`);
  };

  await page.goto(BASE);
  await page.getByText('오프라인으로 플레이', { exact: false }).first().click();
  await page.waitForSelector('text=꾸미기 상점', { timeout: 15000 });
  await shot('menu');

  await page.getByRole('button', { name: /꾸미기 상점/ }).click();
  await page.waitForSelector('text=지금 내 이름표');
  await shot('titles');

  // 가장 싼 칭호를 산다 → 잔액이 줄고 '끼움'이 뜬다
  const coinsBefore = await page.evaluate(() => JSON.parse(localStorage.getItem('pokemon-td-wallet-v1')).coins);
  await page.getByRole('button', { name: '사기', exact: true }).first().click();
  await sleep(300);
  const after = await page.evaluate(() => ({
    wallet: JSON.parse(localStorage.getItem('pokemon-td-wallet-v1')),
    cos: JSON.parse(localStorage.getItem('pokemon-td-cosmetics-v1')),
  }));
  if (after.wallet.coins !== coinsBefore - 100) problems.push(`[${label}] 칭호 구매 후 코인 ${coinsBefore} → ${after.wallet.coins} (100이 빠져야 한다)`);
  if (after.cos.title !== 'rookie') problems.push(`[${label}] 산 칭호가 끼워지지 않음: ${JSON.stringify(after.cos)}`);
  await shot('titles-bought');

  await page.getByRole('button', { name: '테두리', exact: true }).click();
  await shot('frames');
  await page.getByRole('button', { name: '사기', exact: true }).first().click();
  await sleep(300);
  const frame = await page.evaluate(() => JSON.parse(localStorage.getItem('pokemon-td-cosmetics-v1')).frame);
  if (frame === 'plain') problems.push(`[${label}] 산 테두리가 끼워지지 않음`);
  await shot('frames-bought');

  // 닫으면 메인 메뉴 상단 이름표에 바로 반영된다
  await page.getByRole('button', { name: '✕' }).click();
  await shot('menu-after');
  const plate = await page.locator('header').innerText();
  // 가로로 눕힌 폰에서는 상단 바가 좁아 이름표를 숨긴다(기존 규칙) — 거기서는 확인하지 않는다.
  if (label !== 'landscape' && !plate.includes('새내기 트레이너')) problems.push(`[${label}] 메뉴 상단 이름표에 칭호가 안 보임: ${plate.slice(0, 80)}`);

  // 새로고침해도 남아 있다
  await page.reload();
  await page.waitForSelector('text=꾸미기 상점', { timeout: 15000 }).catch(async () => {
    await page.getByText('오프라인으로 플레이', { exact: false }).first().click();
    await page.waitForSelector('text=꾸미기 상점');
  });
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('pokemon-td-cosmetics-v1')));
  if (kept.title !== 'rookie' || kept.frame === 'plain') problems.push(`[${label}] 새로고침 뒤 꾸미기가 사라짐: ${JSON.stringify(kept)}`);
  await ctx.close();
}

await browser.close();
console.log(problems.length ? `\n문제 ${problems.length}건:\n${[...new Set(problems)].join('\n')}` : '\n문제 없음 (구매·끼우기·새로고침 유지·가로 넘침 확인)');
process.exit(problems.length ? 1 : 0);
