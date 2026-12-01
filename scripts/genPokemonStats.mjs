// scripts/genPokemonStats.mjs
// 1025마리의 "종족값 합계 + 타입" 표를 PokeAPI에서 받아 src/data/pokemonStats.json 으로 굳힌다.
//
// 왜: 게임에 처음 들어갈 때 이 표가 있어야 레어도·가중치를 계산할 수 있는데, 예전에는 브라우저가
// PokeAPI에 1025번 물어 만들었다(첫 방문자는 "포켓몬 데이터 로딩 중"에서 20~30초). 값은 바뀌지 않는
// 정적 자료라 빌드에 묶어 두면 요청 한 번으로 끝난다(src/api/pokeapi.ts 의 _doPreload).
//
// 사용: npm run data:stats   (포켓몬이 추가돼 MAX_ID 가 바뀔 때만 다시 돌린다)
// 형식은 pokeapi.ts 의 StatOnlyData 와 같다: { id, statTotal, types }.

import { writeFileSync } from 'node:fs';

const MAX_ID = 1025;
const CONCURRENCY = 8;
const OUT = new URL('../src/data/pokemonStats.json', import.meta.url);

async function fetchOne(id) {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const res = await fetch(`https://pokeapi.co/api/v2/pokemon/${id}`, { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const d = await res.json();
      // pokeapi.ts getStatOnly 와 같은 계산 — 여섯 종족값의 합.
      const statTotal = d.stats.slice(0, 6).reduce((sum, s) => sum + (s?.base_stat ?? 0), 0);
      return { id, statTotal, types: d.types.map(t => t.type.name) };
    } catch (e) {
      if (attempt === 5) throw new Error(`#${id}: ${e.message}`);
      await new Promise(r => setTimeout(r, 800 * attempt));
    }
  }
}

const out = new Array(MAX_ID);
let next = 1, done = 0;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (next <= MAX_ID) {
    const id = next++;
    out[id - 1] = await fetchOne(id);
    if (++done % 100 === 0) console.log(`  ${done} / ${MAX_ID}`);
  }
}));

// 하나라도 빠지면 쓰지 않는다 — 빠진 채로 묶이면 그 포켓몬만 영영 레어도가 틀어진다.
const bad = out.filter(e => !e || !(e.statTotal > 0) || !e.types?.length);
if (out.length !== MAX_ID || bad.length) {
  console.error(`✗ 불완전한 표: ${bad.length}건 — 파일을 쓰지 않았다`);
  process.exit(1);
}
// 한 줄에 한 마리 — 다음에 다시 만들었을 때 바뀐 줄만 diff 에 보인다.
writeFileSync(OUT, '[\n' + out.map(e => JSON.stringify(e)).join(',\n') + '\n]\n');
console.log(`✓ ${MAX_ID}마리 → src/data/pokemonStats.json`);
