// sim/app/pokeapiCache.sim.ts
// PokeAPI 캐시 테스트 — [FIX-POKEAPI-CACHE].
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/pokeapiCache.sim.ts
//
// 예전 getLearnableMoves 는 (종, 레벨) 조합이 처음일 때마다 /pokemon/{id} 전체를 다시 받았고,
// getPokemon/getMove 는 진행 중 요청을 공유하지 않아 같은 종이 연달아 스폰되면 같은 요청이 중복으로 나갔다.
//
// 고정하는 계약:
//   1) buildLevelMoveTable 은 예전 계산(filter(minLevel === level).slice(0,5))과 결과가 완전히 같다
//      — 디스크 캐시의 실제 응답 전부(레벨 -1, 1~100)로 대조한다(시뮬 결정론: 봇이 고르는 기술이 안 바뀐다)
//   2) 같은 id 로 getPokemon 을 동시에 3번 → /pokemon/{id} 요청 1번
//   3) getPokemon 뒤의 getLearnableMoves, 그리고 같은 종의 다른 레벨 → /pokemon/{id} 추가 요청 0번
//   4) 실패는 캐시에 남지 않는다 — 다음 호출이 다시 요청한다
//   5) getMove 도 동시 요청을 하나로 합친다
// 주의: pokeAPI 싱글턴은 캐시를 들고 있다 — 테스트마다 안 겹치는 가짜 id(90001~)를 쓴다.
//   bootstrap 이 axios 어댑터를 디스크 캐시로 바꿔 두므로 spy 는 axios.get 자체에 건다.
import { describe, it, expect, vi, afterEach } from 'vitest';
import axios from 'axios';
import * as fs from 'fs';
import * as path from 'path';
import { pokeAPI, buildLevelMoveTable } from '../../src/api/pokeapi';

/** 예전 getLearnableMoves 의 이름 계산 — 대조 기준(바꾸지 말 것). */
function legacyMoveNames(rawMoves: any[], level: number): string[] {
  return rawMoves
    .map((m: any) => {
      const levels: number[] = m.version_group_details
        .filter((vg: any) => vg.move_learn_method.name === 'level-up')
        .map((vg: any) => vg.level_learned_at)
        .filter((lv: number) => lv > 0);
      return { name: m.move.name, minLevel: levels.length ? Math.min(...levels) : -1 };
    })
    .filter((m: { minLevel: number }) => m.minLevel === level)
    .map((m: { name: string }) => m.name)
    .slice(0, 5);
}

const lvUp = (level: number) => ({ move_learn_method: { name: 'level-up' }, level_learned_at: level });
const machine = { move_learn_method: { name: 'machine' }, level_learned_at: 0 };
const tutor = { move_learn_method: { name: 'tutor' }, level_learned_at: 0 };
const mv = (name: string, ...details: any[]) => ({ move: { name }, version_group_details: details });

describe('buildLevelMoveTable', () => {
  it('같은 기술이 버전 그룹마다 5/7/9 → 5 칸에만 1번', () => {
    const t = buildLevelMoveTable([mv('night-shade', lvUp(5), lvUp(7), lvUp(9))]);
    expect(t.get(5)).toEqual(['night-shade']);
    expect(t.get(7)).toBeUndefined();
    expect(t.get(9)).toBeUndefined();
  });

  it('한 레벨에 7개 → 원래 순서대로 앞의 5개', () => {
    const moves = Array.from({ length: 7 }, (_, i) => mv(`m${i}`, lvUp(12)));
    expect(buildLevelMoveTable(moves).get(12)).toEqual(['m0', 'm1', 'm2', 'm3', 'm4']);
  });

  it('level_learned_at 0(진화 시 습득)·machine·tutor 는 레벨 칸에 들어가지 않는다', () => {
    const t = buildLevelMoveTable([
      mv('evo-move', lvUp(0)),
      mv('tm-move', machine),
      mv('tutor-move', tutor),
      mv('mixed', machine, lvUp(0), lvUp(21)),
    ]);
    expect(t.get(0)).toBeUndefined();
    expect(t.get(21)).toEqual(['mixed']);
    for (const [lv, names] of t) {
      if (lv > 0) expect(names).not.toContain('evo-move');
    }
  });

  it('디스크 캐시의 실제 응답 전부에서 예전 계산과 한 글자도 다르지 않다', () => {
    const dir = path.resolve(__dirname, '../fixtures/http-cache');
    const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => /^pokemon_\d+\.json$/.test(f)) : [];
    let compared = 0;
    for (const f of files) {
      const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      if (!Array.isArray(d.moves)) continue;
      const table = buildLevelMoveTable(d.moves);
      for (let level = -1; level <= 100; level++) {
        expect(table.get(level) ?? [], `${f} Lv${level}`).toEqual(legacyMoveNames(d.moves, level));
      }
      compared++;
    }
    console.log(`  대조한 종: ${compared}`);
    if (files.length > 0) expect(compared).toBeGreaterThan(0);
  });
});

// ─── 네트워크 공유 ───────────────────────────────────────────────────────────

/** 가짜 PokeAPI. id 별 /pokemon 응답과 species·ability·move 응답을 돌려준다. */
function fakePokemon(id: number) {
  return {
    id,
    name: `fake-${id}`,
    height: 10,
    weight: 100,
    stats: [45, 49, 49, 65, 65, 45].map(base_stat => ({ base_stat })),
    types: [{ type: { name: 'grass' } }],
    species: { url: `https://fake/species/${id}` },
    sprites: { front_default: 'x.png', other: {} },
    abilities: [{ ability: { name: 'overgrow', url: `https://fake/ability/overgrow` } }],
    moves: [
      mv(`tackle-${id}`, lvUp(1)),
      mv(`vine-${id}`, lvUp(5), lvUp(7)),
      mv(`leaf-${id}`, lvUp(9)),
      mv(`tm-${id}`, machine),
    ],
  };
}

const fakeMove = (name: string) => ({
  name,
  names: [{ language: { name: 'ko' }, name: `기술-${name}` }],
  power: 40, accuracy: 100, effect_chance: null,
  type: { name: 'normal' }, damage_class: { name: 'physical' }, target: { name: 'selected-pokemon' },
  effect_entries: [{ language: { name: 'en' }, short_effect: 'Inflicts regular damage.' }],
});

const tick = () => new Promise(r => setTimeout(r, 0));

function installFakeApi(opts: { failPokemonOnce?: number } = {}) {
  const failed = new Set<number>();
  const spy = vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
    await tick(); // 진짜처럼 비동기 — 동시 호출이 응답 전에 겹치게
    let m = /\/pokemon\/(\d+)$/.exec(url);
    if (m) {
      const id = Number(m[1]);
      if (opts.failPokemonOnce === id && !failed.has(id)) { failed.add(id); throw new Error('network down'); }
      return { data: fakePokemon(id) } as any;
    }
    if (/\/species\//.test(url)) {
      return { data: { names: [{ language: { name: 'ko' }, name: '가짜' }], genera: [], flavor_text_entries: [] } } as any;
    }
    if (/\/ability\//.test(url)) {
      return { data: { name: 'overgrow', names: [], effect_entries: [] } } as any;
    }
    m = /\/move\/(.+)$/.exec(url);
    if (m) return { data: fakeMove(m[1]) } as any;
    throw new Error(`unexpected url ${url}`);
  });
  const count = (re: RegExp) => spy.mock.calls.filter(c => re.test(String(c[0]))).length;
  return { spy, count };
}

afterEach(() => { vi.restoreAllMocks(); });

describe('pokeAPI 요청 공유', () => {
  it('같은 id 로 getPokemon 동시 3번 → /pokemon/{id} 1번, 같은 결과 객체', async () => {
    const { count } = installFakeApi();
    const id = 90001;
    const [a, b, c] = await Promise.all([pokeAPI.getPokemon(id), pokeAPI.getPokemon(id), pokeAPI.getPokemon(id)]);
    expect(count(new RegExp(`/pokemon/${id}$`))).toBe(1);
    expect(count(/\/species\//)).toBe(1);
    expect(a).toBe(b);
    expect(b).toBe(c);
    expect(a.moves.slice(0, 3)).toEqual([`tackle-${id}`, `vine-${id}`, `leaf-${id}`]); // 레벨업 기술이 앞(기존 동작)
  });

  it('getPokemon 뒤 getLearnableMoves(id,5)·(id,9) → /pokemon/{id} 추가 요청 0번', async () => {
    const { count } = installFakeApi();
    const id = 90002;
    await pokeAPI.getPokemon(id);
    const before = count(new RegExp(`/pokemon/${id}$`));
    const lv5 = await pokeAPI.getLearnableMoves(id, 5);
    const lv9 = await pokeAPI.getLearnableMoves(id, 9);
    const lv7 = await pokeAPI.getLearnableMoves(id, 7); // 최소 레벨이 5라 7엔 없다
    expect(count(new RegExp(`/pokemon/${id}$`))).toBe(before);
    expect(lv5.map(m => m.name)).toEqual([`vine-${id}`]);
    expect(lv9.map(m => m.name)).toEqual([`leaf-${id}`]);
    expect(lv7).toEqual([]);
  });

  it('getPokemon 없이 getLearnableMoves 를 여러 레벨로 동시에 → /pokemon/{id} 1번, 이후 0번', async () => {
    const { count } = installFakeApi();
    const id = 90003;
    await Promise.all([1, 5, 9, 20].map(lv => pokeAPI.getLearnableMoves(id, lv)));
    expect(count(new RegExp(`/pokemon/${id}$`))).toBe(1);
    await pokeAPI.getLearnableMoves(id, 9);
    expect(count(new RegExp(`/pokemon/${id}$`))).toBe(1);
  });

  it('실패는 남지 않는다 — 다음 호출이 다시 요청한다', async () => {
    const id = 90004;
    const { count } = installFakeApi({ failPokemonOnce: id });
    await expect(pokeAPI.getPokemon(id)).rejects.toThrow('network down');
    const p = await pokeAPI.getPokemon(id);
    expect(p.id).toBe(id);
    expect(count(new RegExp(`/pokemon/${id}$`))).toBe(2);
  });

  it('getLearnableMoves 의 실패는 [] 이고, 다음 호출은 다시 요청해 기술을 준다', async () => {
    const id = 90005;
    const { count } = installFakeApi({ failPokemonOnce: id });
    expect(await pokeAPI.getLearnableMoves(id, 5)).toEqual([]);
    const again = await pokeAPI.getLearnableMoves(id, 5);
    expect(again.map(m => m.name)).toEqual([`vine-${id}`]);
    expect(count(new RegExp(`/pokemon/${id}$`))).toBe(2);
  });

  it('getMove 동시 요청도 하나로 합친다', async () => {
    const { count } = installFakeApi();
    const name = 'fake-move-90006';
    const [a, b] = await Promise.all([pokeAPI.getMove(name), pokeAPI.getMove(name)]);
    expect(a).toBe(b);
    expect(count(new RegExp(`/move/${name}$`))).toBe(1);
  });
});
