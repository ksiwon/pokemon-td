// scripts/genEnemyBaseStats.mjs
// 1025마리 + 게임이 쓰는 폼(메가·거다이맥스·합체)의 "이름 + 종족값 6종 + 타입" 표를
// src/data/enemyBaseStats.json 으로 굳힌다.
//
// 왜: 웨이브의 적은 예전에 스폰될 때마다 PokeAPI(pokemon + species + 특성 N건)를 불렀다.
// 네트워크가 끊기면 배율이 빠진 약한 대체 적이 나와서, 로딩 뒤에 pokeapi.co 만 막으면 후반 웨이브를
// 그냥 넘길 수 있었다(그 기록이 전당·랭킹·코인으로 남았다). 적에게 필요한 값은 바뀌지 않는 정적
// 자료라 빌드에 묶어 두면 스폰이 네트워크와 무관해진다(src/game/enemyStatTable.ts 가 읽는다).
//
// 사용:
//   node scripts/genEnemyBaseStats.mjs           시뮬 HTTP 캐시(sim/fixtures/http-cache)에서 만든다 — 네트워크 0
//   node scripts/genEnemyBaseStats.mjs --fetch   캐시에 없는 것은 PokeAPI 에서 받는다
// 포켓몬이 추가돼 MAX_ID 가 바뀌거나 src/data/evolution.ts 에 새 폼(10000번대)이 생기면 다시 돌린다
// (scripts/genPokemonStats.mjs 와 같이).
//
// 형식: { "species": [ … 한 줄에 한 마리, n번째 = id n+1 … ], "forms": { "10033": 행, … } }
//   행 = ["bulbasaur",[45,49,49,65,65,45],["grass","poison"]]
//         이름         hp atk def spa spd spe   타입
//
// 폼이 왜 들어가는가: 적의 종은 pokeAPI 의 스탯 캐시에서 고르는데, 그 캐시에는 플레이어(와 AI)가
// 메가진화·합체로 불러온 10000번대 폼도 쌓인다(로컬 저장소에도 남는다). 표에 폼이 없으면 그 폼이
// 적으로 뽑힐 때마다 이름·그림 없는 대체 적이 나온다. 게임 데이터가 가리키는 폼을 전부 싣는다.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MAX_ID = 1025;
const CONCURRENCY = 8;
const OUT = new URL('../src/data/enemyBaseStats.json', import.meta.url);
const CACHE_DIR = new URL('../sim/fixtures/http-cache/', import.meta.url);
const STAT_TABLE = new URL('../src/data/pokemonStats.json', import.meta.url);
const EVOLUTION_TS = new URL('../src/data/evolution.ts', import.meta.url);
const allowFetch = process.argv.includes('--fetch');

const toRow = d => [
  d.name,
  d.stats.slice(0, 6).map(s => s?.base_stat ?? 0),
  d.types.map(t => t.type.name),
];

async function loadOne(id) {
  const cached = new URL(`pokemon_${id}.json`, CACHE_DIR);
  if (existsSync(cached)) return toRow(JSON.parse(readFileSync(cached, 'utf8')));
  if (!allowFetch) throw new Error(`#${id}: 캐시에 없다 — npm run sim:prefetch 를 먼저 돌리거나 --fetch 를 붙인다`);
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${id}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return toRow(await res.json());
    } catch (e) {
      if (attempt === 5) throw new Error(`#${id}: ${e.message}`);
      await new Promise(r => setTimeout(r, 800 * attempt));
    }
  }
}

const out = new Array(MAX_ID);
let next = 1;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (next <= MAX_ID) {
    const id = next++;
    out[id - 1] = await loadOne(id);
  }
}));

// 게임 데이터가 가리키는 폼 id — evolution.ts 의 `to: 10033` · `result: 10155` 꼴을 전부 모은다.
const formIds = [...new Set(
  [...readFileSync(EVOLUTION_TS, 'utf8').matchAll(/\b(?:to|result)\s*:\s*(1\d{4})\b/g)].map(m => Number(m[1])),
)].sort((a, b) => a - b);
const forms = {};
for (const id of formIds) forms[id] = await loadOne(id);

// 하나라도 이상하면 쓰지 않는다 — 빠진 채로 묶이면 그 종만 대체 적으로 나온다.
const rowOk = row => Array.isArray(row) && typeof row[0] === 'string' && row[0].length > 0
  && Array.isArray(row[1]) && row[1].length === 6 && row[1].every(n => Number.isInteger(n) && n > 0)
  && Array.isArray(row[2]) && row[2].length >= 1;
const bad = [];
out.forEach((row, i) => { if (!rowOk(row)) bad.push(i + 1); });
for (const id of formIds) if (!rowOk(forms[id])) bad.push(id);
if (formIds.length === 0) bad.push('forms(evolution.ts 에서 폼 id 를 하나도 찾지 못했다)');
// 종 선택은 pokemonStats.json(종족값 합계·타입)으로 한다 — 두 표가 어긋나면 "합계 범위로 고른 종"의
// 실제 강도가 달라진다. 같은 출처에서 나왔는지 대조한다.
const totals = JSON.parse(readFileSync(STAT_TABLE, 'utf8'));
for (const s of totals) {
  const row = out[s.id - 1];
  if (!row) continue;
  const sum = row[1].reduce((a, b) => a + b, 0);
  if (sum !== s.statTotal || row[2].join(',') !== s.types.join(',')) bad.push(s.id);
}
if (out.length !== MAX_ID || totals.length !== MAX_ID || bad.length) {
  console.error(`✗ 불완전하거나 pokemonStats.json 과 어긋난 표: ${[...new Set(bad)].slice(0, 20).join(', ')} — 파일을 쓰지 않았다`);
  process.exit(1);
}

writeFileSync(OUT,
  '{"species":[\n' + out.map(r => JSON.stringify(r)).join(',\n') + '\n],\n"forms":{\n'
  + formIds.map(id => `"${id}":${JSON.stringify(forms[id])}`).join(',\n') + '\n}}\n');
console.log(`✓ ${MAX_ID}마리 + 폼 ${formIds.length}종 → ${fileURLToPath(OUT)}`);
