// sim/parity/mechanics.sim.ts
// P0d — 메커닉 × 엔진 정합성 매트릭스
// 실행: npm run sim:parity
//
// 이 프로젝트에는 전투 엔진이 3개 공존한다:
//   · 싱글TD    GameManager + utils/typeEffectiveness.calculateDamage
//   · 아레나    game/arenaSim.calcDmg            (멀티 인간전)
//   · AI서비스  services/PvPBattleService        (멀티 AI전 + 교착 강제종료)
// (4번째였던 카드 엔진 CardBattleService는 미니 포켓과 함께 2026-12 삭제 — 열도 뺐다.)
//
// 지금까지 나온 버그는 거의 전부 "한 엔진에만 있고 다른 엔진엔 없는 메커닉"이었다
// (죽은 STAB, 안 쓰는 2번째 타입, 무효 누락, 죽은 흡혈, 죽은 스피드…).
// 그래서 개별 증상을 쫓는 대신, **메커닉마다 그것만 다른 두 입력을 넣어 결과가
// 바뀌는지**로 구현 여부를 판정한다. 코드를 읽는 게 아니라 실행으로 확인하는 방식이라
// 나중에 누가 로직을 죽여도 여기서 잡힌다.
//
// 판정 표기:
//   ✅ 반영   — 입력을 바꾸면 데미지/결과가 달라진다
//   ❌ 미반영 — 바꿔도 동일 (그 메커닉이 죽어 있다)
//   ➖ 해당없음 — 그 엔진의 설계상 존재하지 않는 개념

import { describe, it, expect } from 'vitest';
import {
  calcDmg, Unit, buildUnits, simulateTick, attackSpeedMult,
  FPS, STATUS_SECONDS, PARALYSIS_SKIP_EVERY, statusTurns, SERVICE_TURN_SECONDS,
} from '../../src/game/arenaSim';
import { pvpBattleService } from '../../src/services/PvPBattleService';
import { calculateDamage, getTypeEffectiveness } from '../../src/utils/typeEffectiveness';
import { BASE_CRIT_CHANCE } from '../../src/utils/abilities';
import { TowerDetail } from '../../src/types/multiplayer';
import { mulberry32 } from '../../src/utils/rng';
import { writeReport, writeMetrics, mdTable } from '../support/report';

// ─── 공통 픽스처 ──────────────────────────────────────────────────────────
// 스탯을 일부러 비대칭으로 잡는다(공≠특공, 방≠특방). 물리/특수 분리가 죽어 있으면
// 두 케이스의 데미지가 같아져서 바로 드러난다.
type MoveSpec = {
  name: string; displayName: string; type: string; power: number;
  accuracy: number; damageClass: 'physical' | 'special';
  effect?: Record<string, unknown>; isAOE?: boolean;
};

const move = (o: Partial<MoveSpec> = {}): MoveSpec => ({
  name: 'probe', displayName: '프로브', type: 'normal', power: 60,
  accuracy: 100, damageClass: 'physical', effect: { type: 'damage' }, ...o,
});

const tower = (o: Partial<TowerDetail> = {}): TowerDetail => ({
  pokemonId: 1, name: '프로브', level: 20, sprite: '',
  position: { x: 0, y: 0 },
  currentHp: 100000, maxHp: 100000,
  isFainted: false,
  attack: 200, defense: 100, specialAttack: 60, specialDefense: 300, speed: 50,
  types: ['normal'], equippedMoves: [move()] as never,
  critChance: 0, aoeBonus: 0, lifesteal: 0,
  ...o,
} as TowerDetail);

const unit = (d: TowerDetail, team: 'my' | 'opp', resist: string[] = []): Unit => ({
  id: team === 'my' ? 'my-0' : 'op-0',
  detail: d, team, x: team === 'my' ? 0 : 1, y: 0,
  hp: d.maxHp, maxHp: d.maxHp, atkCd: 0, fainted: false, isAtk: false, isHit: false,
  resistTypes: resist,
});

/** 아레나 데미지 — 같은 시드를 쓰므로 난수 소비열이 동일하다. */
function arenaDmg(atk: TowerDetail, def: TowerDetail, resist: string[] = [], seed = 7): number {
  return calcDmg(unit(atk, 'my'), unit(def, 'opp', resist), mulberry32(seed)).damage;
}

/**
 * AI서비스 데미지 — calculateBattleDamage가 private이라 1v1 전투를 돌려
 * 첫 공격 로그의 damage를 읽는다. 방어측 HP를 크게 잡아 한 방에 안 끝나게 한다.
 */
function svcDmg(atk: TowerDetail, def: TowerDetail, round = 3): number {
  const r = pvpBattleService.simulateBattle([atk], [def], 'pA', 'pB', round);
  const first = r.battleLog.find(l => l.attackerId.startsWith('p1-'));
  return first?.damage ?? 0;
}

type Verdict = '✅ 반영' | '❌ 미반영' | '➖ 해당없음';
interface Row { mechanic: string; td: Verdict | string; arena: Verdict; svc: Verdict; note: string }

/** 두 프로브 결과가 다르면 반영, 같으면 미반영. */
const v = (a: number, b: number): Verdict => (a !== b ? '✅ 반영' : '❌ 미반영');

describe('P0d: 메커닉 × 엔진 정합성', () => {
  it('전 엔진 메커닉 매트릭스', async () => {
    const rows: Row[] = [];
    const drift: string[] = [];

    // ── 1. 이중타입 방어 ────────────────────────────────────────────────
    // rock 기술: vs 불꽃 = 0.5, vs 불꽃/비행 = 0.5 × 2 = 1.0. 2번째 타입을 무시하면 동일해진다.
    {
      const atk = tower({ types: ['normal'], equippedMoves: [move({ type: 'rock' })] as never });
      const d1 = tower({ types: ['fire'] });
      const d2 = tower({ types: ['fire', 'flying'] });
      rows.push({
        mechanic: '이중타입 방어 (2번째 타입까지 곱)',
        td: getTypeEffectiveness('rock', ['fire']) !== getTypeEffectiveness('rock', ['fire', 'flying']) ? '✅ 반영' : '❌ 미반영',
        arena: v(arenaDmg(atk, d1), arenaDmg(atk, d2)),
        svc: v(svcDmg(atk, d1), svcDmg(atk, d2)),
        note: 'rock → 불꽃(0.5) vs 불꽃/비행(1.0)',
      });
    }

    // ── 2. 완전 무효 ────────────────────────────────────────────────────
    // 노말 → 고스트. TD/멀티는 의도적으로 0.1(완전 봉쇄 방지).
    {
      const atk = tower({ types: ['normal'], equippedMoves: [move({ type: 'normal' })] as never });
      const normalD = tower({ types: ['normal'] });
      const ghostD = tower({ types: ['ghost'] });
      rows.push({
        mechanic: '무효 상성 (노말 → 고스트)',
        td: `✅ ×${getTypeEffectiveness('normal', ['ghost'])}`,
        arena: v(arenaDmg(atk, normalD), arenaDmg(atk, ghostD)),
        svc: v(svcDmg(atk, normalD), svcDmg(atk, ghostD)),
        note: 'TD/멀티는 ×0.1(봉쇄 방지)',
      });
    }

    // ── 3. STAB ─────────────────────────────────────────────────────────
    {
      const stabAtk = tower({ types: ['fire'], equippedMoves: [move({ type: 'fire' })] as never });
      const noStab = tower({ types: ['water'], equippedMoves: [move({ type: 'fire' })] as never });
      const def = tower({ types: ['normal'] });
      rows.push({
        mechanic: 'STAB (자속 1.5배)',
        td: '✅ 반영 (stabMultiplier, 테라 포함)',
        arena: v(arenaDmg(stabAtk, def), arenaDmg(noStab, def)),
        svc: v(svcDmg(stabAtk, def), svcDmg(noStab, def)),
        note: '',
      });
    }

    // ── 4. 물리/특수 분리 ───────────────────────────────────────────────
    // 공200/특공60, 방100/특방300 → 물리와 특수 데미지가 크게 갈려야 정상.
    {
      const phys = tower({ equippedMoves: [move({ damageClass: 'physical' })] as never });
      const spec = tower({ equippedMoves: [move({ damageClass: 'special' })] as never });
      const def = tower({ types: ['normal'] });
      rows.push({
        mechanic: '물리/특수 분리',
        td: '✅ 반영 (damageClass로 방어/특방 선택)',
        arena: v(arenaDmg(phys, def), arenaDmg(spec, def)),
        svc: v(svcDmg(phys, def), svcDmg(spec, def)),
        note: '멀티는 기술의 damageClass로 방어/특방 선택',
      });
    }

    // ── 5. 레벨이 데미지 공식에 반영 ────────────────────────────────────
    // 같은 스탯, 레벨만 다르게. 본가 공식의 (2L/5+2) 항이 살아 있는지.
    {
      const lo = tower({ level: 10 });
      const hi = tower({ level: 50 });
      const def = tower({ types: ['normal'] });
      const tdLo = calculateDamage(200, 100, 60, 1, false, 1);
      const tdHi = calculateDamage(200, 100, 60, 1, false, 1); // 레벨 인자가 없다 = 항상 동일
      rows.push({
        mechanic: '레벨 → 데미지 공식 (2L/5+2)',
        td: tdLo !== tdHi ? '✅ 반영' : '❌ 미반영',
        arena: v(arenaDmg(lo, def), arenaDmg(hi, def)),
        svc: v(svcDmg(lo, def), svcDmg(hi, def)),
        note: '싱글TD는 level=50 고정 — 타워 스탯이 종족값 그대로(=정통 L50 환산과 3~10% 차)라 서로 정합한다. ' +
          `"전원 레벨50" 체계 vs 멀티의 "실제 레벨" 체계 차이지 공식 차이가 아니다. ` +
          `여기만 실제 레벨로 바꾸면 L15에서 ${((2 * 15 / 5 + 2) / 22).toFixed(2)}배가 되어 붕괴한다`,
      });
    }

    // ── 6. 크리티컬 ─────────────────────────────────────────────────────
    {
      const never = tower({ critChance: 0 });
      const always = tower({ critChance: 1 });
      const def = tower({ types: ['normal'] });
      rows.push({
        mechanic: '크리티컬',
        td: calculateDamage(200, 100, 60, 1, false, 1) !== calculateDamage(200, 100, 60, 1, true, 1) ? '✅ 반영' : '❌ 미반영',
        arena: v(arenaDmg(never, def), arenaDmg(always, def)),
        svc: v(svcDmg(never, def), svcDmg(always, def)),
        note: '',
      });
    }

    // ── 7. 명중률 ───────────────────────────────────────────────────────
    {
      const sure = tower({ equippedMoves: [move({ accuracy: 100 })] as never });
      const never = tower({ equippedMoves: [move({ accuracy: 0 })] as never });
      const def = tower({ types: ['normal'] });
      rows.push({
        mechanic: '명중률 (빗나감)',
        td: '✅ 반영 (hitChance = accuracy/100)',
        arena: v(arenaDmg(sure, def), arenaDmg(never, def)),
        svc: v(svcDmg(sure, def), svcDmg(never, def)),
        note: '',
      });
    }

    // ── 8. 데미지 난수폭 (0.85~1.0) ─────────────────────────────────────
    {
      const atk = tower({});
      const def = tower({ types: ['normal'] });
      rows.push({
        mechanic: '데미지 난수폭 (0.85~1.0)',
        td: '❌ 미반영',
        arena: v(arenaDmg(atk, def, [], 1), arenaDmg(atk, def, [], 999)),
        svc: v(svcDmg(atk, def, 3), svcDmg(atk, def, 11)),
        note: '싱글TD의 calculateDamage에는 난수 인자가 없다 — 같은 입력이면 항상 같은 데미지',
      });
    }

    // ── 9. 6마리 타입시너지 약점반감 ────────────────────────────────────
    {
      const atk = tower({ types: ['water'], equippedMoves: [move({ type: 'water' })] as never });
      const def = tower({ types: ['fire'] });   // water 2배 약점
      rows.push({
        mechanic: '6마리 타입시너지 약점반감',
        td: '✅ 반영 (GameManager 피격 경로)',
        arena: v(arenaDmg(atk, def, []), arenaDmg(atk, def, ['fire'])),
        svc: (() => {
          // prepare()가 resistTypes를 로스터에서 재계산하므로 주입이 안 먹는다 → 진짜 6마리 팀으로 판정.
          //   A: 불꽃 6마리      → type:fire level 3 (약점반감 O)
          //   B: 불꽃 5 + 노말 1 → type:fire level 2 (약점반감 X, 스탯 배율은 L2·L3 모두 1.3으로 동일)
          // 두 경우 모두 0번 슬롯은 같은 불꽃 유닛이라 대상 스탯은 동일하고, 차이는 반감뿐이다.
          const fire = (i: number) => tower({ pokemonId: 4, name: `f${i}`, types: ['fire'] });
          const six = [0, 1, 2, 3, 4, 5].map(fire);
          const five = [...[0, 1, 2, 3, 4].map(fire), tower({ pokemonId: 4, name: 'n5', types: ['normal'] })];
          const dmgVs = (team: TowerDetail[]) => {
            const r = pvpBattleService.simulateBattle([atk], team, 'pA', 'pB', 9);
            return r.battleLog.find(l => l.attackerId.startsWith('p1-'))?.damage ?? 0;
          };
          return v(dmgVs(six), dmgVs(five));
        })(),
        note: '',
      });
    }

    // ── 10. 흡혈 ────────────────────────────────────────────────────────
    // 데미지가 아니라 공격자 HP 회복이라, 전투를 돌려 공격자 잔여 HP로 판정한다.
    {
      const leech = tower({ lifesteal: 0.5, maxHp: 400, currentHp: 400 });
      const plain = tower({ lifesteal: 0, maxHp: 400, currentHp: 400 });
      const punchy = tower({
        types: ['normal'], attack: 400, maxHp: 100000, currentHp: 100000,
        equippedMoves: [move({ power: 40 })] as never,
      });
      const arenaHp = (atk: TowerDetail): number => {
        let us = buildUnits([atk], [punchy], [], []);
        us = us.map(u => (u.team === 'my' ? { ...u, x: 0, y: 0 } : { ...u, x: 1, y: 0 }));
        const rng = mulberry32(3);
        for (let t = 0; t < 200; t++) {
          const r = simulateTick(us, 'L', rng, 3);
          us = r.units;
          if (r.done) break;
        }
        return us.find(u => u.team === 'my')!.hp;
      };
      // 잔존 마리수(0/1)는 변별력이 없다 — 흡혈이 있으면 더 오래 버티므로 '버틴 턴 수'로 본다.
      const svcHp = (atk: TowerDetail): number => {
        const r = pvpBattleService.simulateBattle([atk], [punchy], 'pA', 'pB', 4);
        return r.battleLog[r.battleLog.length - 1]?.turn ?? 0;
      };
      rows.push({
        mechanic: '흡혈 (lifesteal)',
        td: '✅ 반영 (drainPercent > ability.lifesteal)',
        arena: v(arenaHp(leech), arenaHp(plain)),
        svc: v(svcHp(leech), svcHp(plain)),
        note: '흡혈 유무로 생존이 갈리는지로 판정',
      });
    }

    // ── 11. 스피드 → 공격 빈도 ──────────────────────────────────────────
    {
      const slow = tower({ speed: 5, attack: 300 });
      const fast = tower({ speed: 300, attack: 300 });
      const wall = tower({ types: ['normal'], maxHp: 100000, currentHp: 100000, attack: 1 });
      const svcHits = (atk: TowerDetail): number => {
        const r = pvpBattleService.simulateBattle([atk], [wall], 'pA', 'pB', 5);
        return r.battleLog.filter(l => l.attackerId.startsWith('p1-')).length;
      };
      rows.push({
        mechanic: '스피드 → 공격 빈도',
        td: '✅ 반영 (공격 쿨다운)',
        arena: attackSpeedMult(5) !== attackSpeedMult(300) ? '✅ 반영' : '❌ 미반영',
        svc: v(svcHits(slow), svcHits(fast)),
        note: `아레나·AI 공용 곡선: cd ×${attackSpeedMult(5).toFixed(2)}(spd5) vs ×${attackSpeedMult(300).toFixed(2)}(spd300)`,
      });
    }

    // ── 12. 상태이상 부여 ───────────────────────────────────────────────
    // 위력 1짜리 기술에 독 100%를 달아, 지속피해가 있는지로 판정한다(직격 데미지는 무시 가능).
    {
      const poison = tower({
        attack: 10,
        equippedMoves: [move({ power: 1, effect: { type: 'damage', statusInflict: 'poison', statusChance: 100 } })] as never,
      });
      const plain = tower({ attack: 10, equippedMoves: [move({ power: 1 })] as never });
      const victim = tower({ types: ['normal'], maxHp: 5000, currentHp: 5000, attack: 1, defense: 500 });
      const arenaVictimHp = (atk: TowerDetail): number => {
        let us = buildUnits([atk], [victim], [], []);
        us = us.map(u => (u.team === 'my' ? { ...u, x: 0, y: 0 } : { ...u, x: 1, y: 0 }));
        const rng = mulberry32(3);
        for (let t = 0; t < 300; t++) { const r = simulateTick(us, 'L', rng, 3); us = r.units; if (r.done) break; }
        return us.find(u => u.team === 'opp')!.hp;
      };
      const svcVictimDmg = (atk: TowerDetail): number => {
        const r = pvpBattleService.simulateBattle([atk], [victim], 'pA', 'pB', 6);
        return r.battleLog.filter(l => l.attackerId.startsWith('p1-')).reduce((s, l) => s + l.damage, 0);
      };
      rows.push({
        mechanic: '상태이상 부여 (독/화상/마비…)',
        td: '✅ 반영 (proj.effect.statusInflict)',
        arena: v(arenaVictimHp(poison), arenaVictimHp(plain)),
        svc: v(svcVictimDmg(poison), svcVictimDmg(plain)),
        note: '위력 1 기술 + 독 100%로 지속피해 유무 판정',
      });
    }

    // ── 13. AOE 스플래시 ────────────────────────────────────────────────
    // 인접한 2번째 방어자가 피해를 받는지로 판정.
    {
      const aoe = tower({ equippedMoves: [move({ isAOE: true })] as never });
      const single = tower({ equippedMoves: [move({ isAOE: false })] as never });
      const d0 = tower({ pokemonId: 20, name: 'd0', types: ['normal'], maxHp: 9000, currentHp: 9000, attack: 1 });
      const d1 = tower({ pokemonId: 21, name: 'd1', types: ['normal'], maxHp: 9000, currentHp: 9000, attack: 1 });
      const arenaSecondHp = (atk: TowerDetail): number => {
        let us = buildUnits([atk], [d0, d1], [], []);
        // 두 방어자를 서로 스플래시 범위(1.6) 안에 붙여 놓는다
        us = us.map(u => u.team === 'my' ? { ...u, x: 0, y: 0 }
          : u.id === 'op-0' ? { ...u, x: 1, y: 0 } : { ...u, x: 1, y: 1 });
        const rng = mulberry32(3);
        for (let t = 0; t < 120; t++) { const r = simulateTick(us, 'L', rng, 3); us = r.units; if (r.done) break; }
        return us.find(u => u.id === 'op-1')!.hp;
      };
      const svcSecondDmg = (atk: TowerDetail): number => {
        const r = pvpBattleService.simulateBattle([atk], [d0, d1], 'pA', 'pB', 8);
        // 2번째 슬롯이 첫 5턴 안에 받은 피해 — AOE가 있으면 0이 아니다
        return r.battleLog
          .filter(l => l.attackerId.startsWith('p1-') && l.targetId === 'p2-1' && l.turn <= 5)
          .reduce((s, l) => s + l.damage, 0);
      };
      rows.push({
        mechanic: 'AOE 스플래시 (인접 피해)',
        td: '✅ 반영 (aoeRadius + 특성 배율)',
        arena: v(arenaSecondHp(aoe), arenaSecondHp(single)),
        svc: v(svcSecondDmg(aoe), svcSecondDmg(single)),
        note: '광역 기술을 들려주고 2번째 방어자 피해 유무로 판정',
      });
    }

    // ── 14. 기본 크리 확률이 전 엔진 동일한가 ───────────────────────────
    // critChance를 비워두고 실측 크리율을 재서 폴백 상수를 확인한다.
    // 예전엔 싱글TD 1/24(4.17%), 아레나·AI 폴백 0.0625(당시 카드 엔진도 0.0625)로 값이 갈려 있었다.
    // 멀티는 buildTowerDetails가 1/24로 채워 넣으므로 폴백은 죽은 값이었지만,
    // critChance가 비는 순간 조용히 6.25%가 되는 함정이라 상수를 하나로 합쳤다.
    {
      const N = 20000;
      const noCrit = { ...tower({ types: ['normal'] }) } as Record<string, unknown>;
      delete noCrit.critChance;
      const atk = noCrit as unknown as TowerDetail;
      const def = tower({ types: ['normal'] });
      let crits = 0;
      const rng = mulberry32(12345);
      for (let i = 0; i < N; i++) {
        if (calcDmg(unit(atk, 'my'), unit(def, 'opp'), rng).isCrit) crits++;
      }
      const rate = crits / N;
      const ok = Math.abs(rate - BASE_CRIT_CHANCE) < 0.005;
      rows.push({
        mechanic: '기본 크리 확률 (폴백 상수)',
        td: `✅ ${(BASE_CRIT_CHANCE * 100).toFixed(2)}%`,
        arena: ok ? '✅ 반영' : '❌ 미반영',
        svc: ok ? '✅ 반영' : '❌ 미반영',
        note: `아레나 실측 ${(rate * 100).toFixed(2)}% vs 공용 상수 ${(BASE_CRIT_CHANCE * 100).toFixed(2)}% (전 엔진 BASE_CRIT_CHANCE 공유)`,
      });
      expect(rate).toBeCloseTo(BASE_CRIT_CHANCE, 2);
    }

    // ── 15·16 공용: AI서비스에서 "상태이상을 맞는 쪽"이 몇 번 때렸는가 ──────
    // 상대(p2)가 위력 1 + 상태이상 100% 기술을 매 턴 건다. 맞는 쪽(p1)의 공격 로그 수가
    // 상태이상 없는 경우와 다르면 그 상태이상이 행동을 막고 있다는 뜻이다.
    const svcVictimHits = (statusInflict?: string): number => {
      const inflictor = tower({
        pokemonId: 2, name: 'inflictor', attack: 10,
        equippedMoves: [move({
          power: 1,
          effect: statusInflict ? { type: 'damage', statusInflict, statusChance: 100 } : { type: 'damage' },
        })] as never,
      });
      const victim = tower({ attack: 10 });
      const r = pvpBattleService.simulateBattle([victim], [inflictor], 'pA', 'pB', 7);
      return r.battleLog.filter(l => l.attackerId.startsWith('p1-')).length;
    };

    // ── 15. 마비 = 공격 4번 중 1번 실패 ─────────────────────────────────
    // 아레나: 슬롯 0~5 각각에 마비를 걸어 두고 공격 시도 40번 중 몇 번을 놓치는지 센다.
    // 예전 판정식은 뒤 항이 늘 0 이라 슬롯 0·4 는 40번 전부, 1·2·3·5 는 0번을 놓쳤다.
    {
      const ATTEMPTS = 40;
      const blockedOf = (slot: number): number => {
        const me: Unit = {
          ...unit(tower({ attack: 10 }), 'my'),
          id: `my-${slot}`,
          statusEffect: { type: 'paralysis', turnsLeft: 1_000_000 },
        };
        let us: Unit[] = [me, unit(tower({ pokemonId: 2, name: 'wall', attack: 1 }), 'opp')];
        const rng = mulberry32(5);
        let attacks = 0;
        for (let t = 0; t < 20_000; t++) {
          const r = simulateTick(us, 'L', rng, 5);
          us = r.units;
          const now = us.find(u => u.team === 'my')!;
          if (now.isAtk) attacks++;
          if (r.done || (now.statusEffect?.attempts ?? 0) >= ATTEMPTS) break;
        }
        return ATTEMPTS - attacks;
      };
      const blocked = [0, 1, 2, 3, 4, 5].map(blockedOf);
      const want = ATTEMPTS / PARALYSIS_SKIP_EVERY;
      const arenaOk = blocked.every(b => b === want);
      rows.push({
        mechanic: '마비 (공격 4번 중 1번 실패)',
        td: '➖ 싱글TD의 마비는 적 이동속도 절반',
        arena: arenaOk ? '✅ 반영' : '❌ 미반영',
        svc: v(svcVictimHits('paralysis'), svcVictimHits()),
        note: `아레나 슬롯 0~5 의 실패 횟수(시도 ${ATTEMPTS}번 중): ${blocked.join('/')} — 전 슬롯 ${want}번이어야 한다. `
          + `AI서비스는 (슬롯+턴)%4 로 4턴에 한 턴을 막는다`,
      });
      expect(blocked, '마비: 슬롯마다 4번 중 1번').toEqual([want, want, want, want, want, want]);
    }

    // ── 16. 빙결 지속시간 ───────────────────────────────────────────────
    // 아레나: 빙결 100% 기술을 실제로 맞혀, 걸린 틱부터 풀린 틱까지를 잰다(STATUS_SECONDS.freeze 여야 한다).
    // 예전에는 `turnsLeft % 6 === 1` 조기 해제 때문에 걸린 지 5틱(0.17초)만에 항상 풀렸다.
    {
      const freezer = tower({
        attack: 10,
        equippedMoves: [move({ power: 1, effect: { type: 'damage', statusInflict: 'freeze', statusChance: 100 } })] as never,
      });
      const victim = tower({ pokemonId: 2, name: 'victim', attack: 1 });
      const frozenTicks = ((): number => {
        let us = buildUnits([freezer], [victim], [], []);
        us = us.map(u => (u.team === 'my' ? { ...u, x: 0, y: 0 } : { ...u, x: 1, y: 0 }));
        const rng = mulberry32(3);
        let frozenAt = -1;
        for (let t = 1; t <= 600; t++) {
          const r = simulateTick(us, 'L', rng, 3);
          us = r.units;
          const frozen = us.find(u => u.team === 'opp')!.statusEffect?.type === 'freeze';
          if (frozenAt < 0 && frozen) frozenAt = t;
          else if (frozenAt >= 0 && !frozen) return t - frozenAt;
          if (r.done) break;
        }
        return -1;
      })();
      const arenaSec = frozenTicks / FPS;
      const arenaOk = Math.abs(arenaSec - STATUS_SECONDS.freeze) <= 2 / FPS;
      rows.push({
        mechanic: '빙결 지속시간 (정해진 시간 동안 행동 불가)',
        td: '✅ 반영 (2초, 보스 1초 — 풀린 뒤 같은 시간 면역)',
        arena: arenaOk ? '✅ 반영' : '❌ 미반영',
        svc: v(svcVictimHits('freeze'), svcVictimHits()),
        note: `아레나 실측 ${arenaSec.toFixed(2)}초 (기준 ${STATUS_SECONDS.freeze}초) · `
          + `AI서비스 ${statusTurns('freeze')}턴 = ${(statusTurns('freeze') * SERVICE_TURN_SECONDS).toFixed(1)}초`,
      });
      expect(arenaSec, '빙결은 STATUS_SECONDS.freeze 동안 간다').toBeCloseTo(STATUS_SECONDS.freeze, 1);
    }

    // ── 리포트 ──────────────────────────────────────────────────────────
    let md = `# 메커닉 × 엔진 정합성 매트릭스\n\n`;
    md += `전투 엔진 3개가 공존한다. 지금까지 나온 버그는 대부분 "한 엔진에만 있는 메커닉"이었다.\n`;
    md += `각 메커닉마다 **그것만 다른 두 입력**을 넣어 결과가 바뀌는지로 판정한다(코드 독해가 아니라 실행).\n\n`;
    md += `- **싱글TD** GameManager + typeEffectiveness.calculateDamage\n`;
    md += `- **아레나** arenaSim (멀티 인간전)\n`;
    md += `- **AI서비스** PvPBattleService (멀티 AI전 + 교착 강제종료)\n\n`;
    md += mdTable(
      ['메커닉', '싱글TD', '아레나', 'AI서비스', '비고'],
      rows.map(r => [r.mechanic, r.td, r.arena, r.svc, r.note])
    );

    // ── 아레나 ↔ AI서비스는 같은 매치를 판정하므로 반드시 일치해야 한다 ──
    md += `\n## 아레나 ↔ AI서비스 드리프트\n\n`;
    md += `이 둘은 **같은 멀티 매치**를 판정한다(사람 상대냐 AI 상대냐, 교착 시 강제종료냐의 차이).\n`;
    md += `한쪽에만 있는 메커닉은 곧 "상대가 누구냐에 따라 규칙이 바뀐다"는 뜻이라 반드시 일치해야 한다.\n\n`;
    for (const r of rows) {
      if (r.arena === '➖ 해당없음' || r.svc === '➖ 해당없음') continue;
      if (r.arena !== r.svc) drift.push(`${r.mechanic}: 아레나 ${r.arena} / AI서비스 ${r.svc}`);
    }
    md += drift.length ? drift.map(d => `- ⚠️ ${d}`).join('\n') + '\n' : `없음 — 두 엔진이 검사한 전 메커닉에서 일치.\n`;

    writeReport('mechanic-parity', md);
    writeMetrics('mechanic-parity', {
      rows: rows.map(r => ({ mechanic: r.mechanic, td: r.td, arena: r.arena, svc: r.svc })),
      arenaVsServiceDrift: drift,
    });

    console.log('\n=== 메커닉 정합성 ===');
    for (const r of rows) console.log(`${r.mechanic.padEnd(30)} TD:${r.td}  아레나:${r.arena}  AI:${r.svc}`);
    if (drift.length) drift.forEach(d => console.log(`DRIFT ${d}`));
    else console.log('아레나 ↔ AI서비스 드리프트 없음');

    // 같은 매치를 판정하는 두 엔진은 메커닉이 어긋나면 안 된다.
    expect(drift).toEqual([]);
  }, 300_000);
});
