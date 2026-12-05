// sim/ai/calibrate.sim.ts
// AI 난이도 캘리브레이션 — 난이도 AI vs '보통 유저' 기준 봇(REFERENCE_PROFILE), 1:1 멀티 한 판.
// 목표 승률(docs/AI.md): 쉬움 20% · 보통 50% · 어려움 80%.
//
// 실행(난이도마다 따로 — 병렬로 띄워도 된다):
//   CAL_LABEL=hard CAL_N=40 npx vitest run --config vitest.sim.config.ts sim/ai/calibrate.sim.ts
//   CAL_SEED0 : 시드 시작값(기본 1000). 튜닝에 쓴 시드와 검증 시드를 반드시 나눌 것(sim-measurement-pitfalls).
//   CAL_MAPS  : 쉼표 구분 맵 목록(기본: PvE 기본 맵 가중 5종).
//   CAL_OUT   : 결과 JSON 경로(기본 sim/reports/current/ai-calibrate-<label>.json).
//   CAL_KNOBS : AI 쪽 프로필에 덮어쓸 노브(JSON) — 후보 탐색용. 예: '{"skill":1,"knobs":{"candyReserve":50}}'
//
// 한 판의 승패: 마지막까지 남은 쪽. 45라운드까지 둘 다 살면 라이프가 많은 쪽(aiMatch 순위 규칙).
// 진영 편향을 없애려고 시드마다 좌석 순서(먼저 매칭되는 쪽=L)를 번갈아 둔다.

import { describe, it } from 'vitest';
import { runAIMatch, entrant, type Entrant } from './aiMatch';
// ⚠ fs/path 는 aiMatch 뒤에 — 앞에 두면 vitest 가 describe 단계에서 "reading 'config'" 로 죽는다(원인 미상, 재현됨).
import * as fs from 'fs';
import * as path from 'path';

const LABEL = (process.env.CAL_LABEL ?? 'medium') as 'easy' | 'medium' | 'hard' | 'ref';
const N = Number(process.env.CAL_N ?? 20);
const SEED0 = Number(process.env.CAL_SEED0 ?? 1000);
const MAPS = (process.env.CAL_MAPS ?? 'easiest_straight,easy_loop,easiest_straight,medium_multi_s,medium_merge,hard_dual_path')
  .split(',').map(s => s.trim()).filter(Boolean);
const PERSONAS = ['balanced', 'holdout', 'reroller', 'tera', 'worker'];
const OVERRIDE = process.env.CAL_KNOBS ? JSON.parse(process.env.CAL_KNOBS) : null;
const OUT = process.env.CAL_OUT ?? path.resolve(__dirname, `../reports/current/ai-calibrate-${LABEL}.json`);

function wilson(k: number, n: number, z = 1.96): [number, number] {
  if (n === 0) return [0, 1];
  const p = k / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = (z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}

describe(`AI 캘리브레이션 — ${LABEL} vs 기준 봇`, () => {
  it(`${N}판`, async () => {
    const rows: any[] = [];
    let wins = 0;
    const t0 = Date.now();
    for (let i = 0; i < N; i++) {
      const seed = SEED0 + i;
      const mapId = MAPS[i % MAPS.length];
      const ai: Entrant = entrant(`ai_${LABEL}_x`, LABEL, PERSONAS[i % PERSONAS.length]);
      if (OVERRIDE) {
        ai.profile = {
          ...ai.profile, ...OVERRIDE,
          knobs: { ...ai.profile.knobs, ...OVERRIDE.knobs },
          formation: { ...ai.profile.formation, ...OVERRIDE.formation },
        };
      }
      const ref: Entrant = entrant('ref_y', 'ref', PERSONAS[(i * 3 + 1) % PERSONAS.length]);
      const entrants = i % 2 === 0 ? [ai, ref] : [ref, ai];
      const r = await runAIMatch({ seed, mapId, entrants });
      const won = r.placements[ai.id] === 1;
      if (won) wins++;
      const bw = r.battles.filter(b => (b.a === ai.id ? b.aWon : !b.aWon)).length;
      rows.push({
        seed, mapId, aiPersona: ai.persona, refPersona: ref.persona, won, rounds: r.rounds,
        aiElim: r.elimRound[ai.id], refElim: r.elimRound[ref.id],
        aiPve: r.pveLost[ai.id], refPve: r.pveLost[ref.id], aiPvp: r.pvpLost[ai.id], refPvp: r.pvpLost[ref.id],
        battles: `${bw}/${r.battles.length}`,
      });
      console.log(`[cal:${LABEL}] #${i} ${mapId} ${won ? 'WIN ' : 'LOSE'} R${r.rounds} pve ${r.pveLost[ai.id]}/${r.pveLost[ref.id]} pvp ${r.pvpLost[ai.id]}/${r.pvpLost[ref.id]} battles ${bw}/${r.battles.length} (${Math.round((Date.now() - t0) / 1000)}s)`);
    }
    const [lo, hi] = wilson(wins, N);
    const summary = { label: LABEL, override: OVERRIDE, n: N, seed0: SEED0, wins, rate: wins / N, ci95: [lo, hi], maps: MAPS, sec: Math.round((Date.now() - t0) / 1000) };
    console.log(`[cal:${LABEL}] 승률 ${(100 * wins / N).toFixed(1)}% (${wins}/${N}) 95% [${(lo * 100).toFixed(0)}, ${(hi * 100).toFixed(0)}]`);
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ summary, rows }, null, 2));
  });
});
