// sim/ai/pveStrength.sim.ts
// AI 프로필의 PvE 생존력 — 좌석 하나로 멀티 규칙(알바 없음·라이프 0에서 탈락) 웨이브만 치러 탈락 라운드를 잰다.
// 1:1 승률(calibrate.sim.ts)은 배틀·상대 운이 섞여 잡음이 크다. 두뇌(미리보기·노브)를 고칠 때는 이걸 먼저 본다.
//
//   PS_LABEL=hard|medium|easy|ref  PS_N=시드 수(맵마다)  PS_SEED0  PS_MAPS  PS_KNOBS(JSON, calibrate 와 같은 형식)
//   PS_MAX=최대 라운드(기본 30)

import { describe, it, vi } from 'vitest';
import { entrant } from './aiMatch';
import { setRngSource, mulberry32 } from '../../src/utils/rng';
import { multiplayerService } from '../../src/services/MultiplayerService';
import { WaveSystem } from '../../src/game/WaveSystem';
import { SeatEngine } from '../../src/ai/engine/seatEngine';
import { viAdvance } from '../single/runner';
import * as fs from 'fs';
import * as path from 'path';

const LABEL = (process.env.PS_LABEL ?? 'hard') as 'easy' | 'medium' | 'hard' | 'ref';
const N = Number(process.env.PS_N ?? 6);
const SEED0 = Number(process.env.PS_SEED0 ?? 2000);
const MAX = Number(process.env.PS_MAX ?? 30);
const MAPS = (process.env.PS_MAPS ?? 'easy_loop,medium_multi_s,medium_merge,hard_dual_path').split(',');
const OVERRIDE = process.env.PS_KNOBS ? JSON.parse(process.env.PS_KNOBS) : null;
const OUT = process.env.PS_OUT;
const PERSONAS = ['balanced', 'holdout', 'reroller', 'tera', 'worker'];

describe(`PvE 생존력 — ${LABEL}`, () => {
  it('탈락 라운드', async () => {
    const rows: Array<{ map: string; seed: number; elim: number; strat: Record<string, number> }> = [];
    for (const map of MAPS) {
      for (let i = 0; i < N; i++) {
        const seed = SEED0 + i;
        const e = entrant('ai_x', LABEL, PERSONAS[i % PERSONAS.length]);
        if (OVERRIDE) {
          e.profile = {
            ...e.profile, ...OVERRIDE,
            knobs: { ...e.profile.knobs, ...OVERRIDE.knobs },
          };
        }
        setRngSource(mulberry32(seed));
        vi.useFakeTimers({ now: 1_760_000_000_000 });
        const prevRoom = (multiplayerService as any).currentRoomId;
        (multiplayerService as any).currentRoomId = 'sim-pve-strength';
        const strat: Record<string, number> = {};
        let elim = MAX + 1;
        try {
          const eng = new SeatEngine(map, { advance: viAdvance });
          await eng.init();
          await eng.addSeat(e.id, e.profile, e.persona);
          for (let r = 1; r <= MAX; r++) {
            const p = await eng.prepare(e.id, r);
            if (p.strategy) strat[p.strategy] = (strat[p.strategy] ?? 0) + 1;
            const out = await eng.playWave(e.id, r);
            if (out.lives <= 0) { elim = r; break; }
          }
        } finally {
          (multiplayerService as any).currentRoomId = prevRoom;
          try { WaveSystem.getInstance().cancelPendingSpawns(); } catch { /* ignore */ }
          vi.useRealTimers();
          setRngSource(null);
        }
        rows.push({ map, seed, elim, strat });
        console.log(`[ps:${LABEL}] ${map} s${seed} ${e.persona} elim R${elim > MAX ? `>${MAX}` : elim} ${JSON.stringify(strat)}`);
      }
    }
    for (const map of MAPS) {
      const r = rows.filter(x => x.map === map).map(x => x.elim);
      console.log(`[ps:${LABEL}] ${map} 평균 탈락 R${(r.reduce((a, b) => a + b, 0) / r.length).toFixed(1)}  (${r.join(',')})`);
    }
    const all = rows.map(x => x.elim);
    console.log(`[ps:${LABEL}] 전체 평균 R${(all.reduce((a, b) => a + b, 0) / all.length).toFixed(2)}`);
    if (OUT) { fs.mkdirSync(path.dirname(OUT), { recursive: true }); fs.writeFileSync(OUT, JSON.stringify({ label: LABEL, override: OVERRIDE, rows }, null, 2)); }
  });
});
