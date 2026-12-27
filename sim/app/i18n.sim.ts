// sim/app/i18n.sim.ts — 세 언어의 번역 표가 서로 맞는가, 글꼴에 없는 글자는 없는가, 포켓몬 자료의 이름이 언어대로 나오는가.
import { afterEach, describe, expect, it, vi } from 'vitest';
import axios from 'axios';
import { readFileSync, readdirSync } from 'node:fs';
import { brotliDecompressSync } from 'node:zlib';
import ko from '../../src/i18n/translations/ko.json';
import en from '../../src/i18n/translations/en.json';
import ja from '../../src/i18n/translations/ja.json';
import { LANGUAGES, browserLanguage, isLanguage } from '../../src/i18n/language';
import { translateIn } from '../../src/i18n/I18nProvider';
import { AEGIS_STORY_CHAPTERS, SPEAKERS } from '../../src/data/storyChapters';
import { pokeAPI } from '../../src/api/pokeapi';
import { localizeTower } from '../../src/hooks/useLocalNames';

const flat = (o: object, path = ''): [string, string][] =>
  Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[path + k, v] as [string, string]] : flat(v, `${path}${k}.`)));
const tables = { ko: new Map(flat(ko)), en: new Map(flat(en)), ja: new Map(flat(ja)) };
const HANGUL = /[ㄱ-ㅎㅏ-ㅣ가-힣]/;

describe('번역 표', () => {
  it('세 언어의 키가 같고 빈 글이 없다', () => {
    for (const lang of LANGUAGES) {
      expect([...tables[lang].keys()].sort(), lang).toEqual([...tables.ko.keys()].sort());
      for (const [k, v] of tables[lang]) expect(v.trim(), `${lang} ${k}`).toBeTruthy();
    }
  });
  it('넣는 값({name})과 태그가 세 언어에서 같다', () => {
    const slots = (s: string) => (s.match(/\{\w+\}|<\/?\w+[^>]*>/g) ?? []).sort();
    for (const [k, v] of tables.ko) for (const lang of ['en', 'ja'] as const) expect(slots(tables[lang].get(k)!), `${lang} ${k}`).toEqual(slots(v));
  });
  it('영어와 일본어에 한글이 남지 않았고, 영어에 일본 글자가 없다', () => {
    for (const lang of ['en', 'ja'] as const) for (const [k, v] of tables[lang]) {
      if (k !== 'settings.language') expect(v, `${lang} ${k}`).not.toMatch(HANGUL); // 언어를 고르는 칸의 이름은 두 말로 적는다
    }
    for (const [k, v] of tables.en) expect(v, k).not.toMatch(/[ぁ-ヿ一-鿿]/);
  });
  it('조사 고르기는 한국어에만 걸린다', () => {
    expect(translateIn('ja', 'alerts.confirmSell', { level: 5, name: 'ピカチュウ', price: 100 })).toBe('Lv.5 ピカチュウを100Gで売りますか？');
    expect(translateIn('ko', 'alerts.confirmSell', { level: 5, name: '피카츄', price: 100 })).toContain('피카츄를');
  });
  it('처음 여는 언어: 한국어와 일본어 브라우저는 그 언어, 나머지는 영어', () => {
    expect(['ko', 'ko-KR', 'ja', 'ja-JP', 'JA', 'en-US', 'fr', 'zh-TW', 'jam', '', undefined].map(browserLanguage))
      .toEqual(['ko', 'ko', 'ja', 'ja', 'ja', 'en', 'en', 'en', 'en', 'en', 'en']);
    expect([isLanguage('ja'), isLanguage('fr'), isLanguage(null)]).toEqual([true, false, false]);
  });
});

/** woff2 에서 cmap 만 꺼내 그 글꼴이 그릴 수 있는 글자를 모은다(cmap 은 변형되지 않는 표라 그대로 읽힌다). */
function glyphsOf(file: string): Set<number> {
  const b = readFileSync(new URL(`../../public/fonts/${file}`, import.meta.url));
  let p = 48;
  const base128 = () => { let n = 0; for (;;) { const c = b[p++]; n = n * 128 + (c & 127); if (!(c & 128)) return n; } };
  let at = 0, cmapAt = -1;
  for (let i = 0; i < b.readUInt16BE(12); i++) {
    const flags = b[p++], tag = flags & 63;
    let name = String(tag);
    if (tag === 63) { name = b.toString('latin1', p, p + 4); p += 4; }
    const orig = base128(), version = flags >> 6;
    const glyfOrLoca = tag === 10 || tag === 11;
    const len = (glyfOrLoca ? version === 0 : version !== 0) ? base128() : orig;
    if (tag === 0 || name === 'cmap') cmapAt = at;
    at += len;
  }
  const d = brotliDecompressSync(b.subarray(p, p + b.readUInt32BE(20))).subarray(cmapAt);
  const has = new Set<number>();
  for (let i = 0; i < d.readUInt16BE(2); i++) {
    const s = d.subarray(d.readUInt32BE(4 + i * 8 + 4)), format = s.readUInt16BE(0);
    if (format === 12) {
      for (let g = 0; g < s.readUInt32BE(12); g++) for (let c = s.readUInt32BE(16 + g * 12); c <= s.readUInt32BE(20 + g * 12); c++) has.add(c);
    } else if (format === 4) {
      const n = s.readUInt16BE(6) / 2;
      for (let g = 0; g < n; g++) {
        const end = s.readUInt16BE(14 + g * 2), start = s.readUInt16BE(16 + n * 2 + g * 2), delta = s.readUInt16BE(16 + n * 4 + g * 2);
        const ro = 16 + n * 6 + g * 2, range = s.readUInt16BE(ro);
        for (let c = start; c <= end && c < 0xffff; c++) {
          const id = range ? s.readUInt16BE(ro + range + (c - start) * 2) : c;
          if (range ? id : (id + delta) & 0xffff) has.add(c);
        }
      }
    }
  }
  return has;
}

it('화면에 나가는 글자가 모두 글꼴에 있다', () => {
  const has = glyphsOf('Galmuri11.woff2'), bold = new Set([...glyphsOf('Galmuri11-Bold.woff2'), ...glyphsOf('Galmuri11-JP-Bold.woff2')]);
  expect(['가', 'あ', 'ー', '漢', 'A'].map(c => has.has(c.codePointAt(0)!))).toEqual([true, true, true, true, true]);
  const story = AEGIS_STORY_CHAPTERS.flatMap(c => [c.title, c.subtitle, c.location, c.bossName!,
    ...[...c.openingDialogue, ...(c.crashDialogue ?? []), ...c.endingDialogue].flatMap(l => [l.speaker, l.text])]);
  for (const lang of LANGUAGES) {
    // 그림 글자(⭐ 📦 …)는 기기의 그림 글꼴로 나온다.
    const text = [...tables[lang].values(), ...story.map(s => s[lang])].join('').replace(/\p{Extended_Pictographic}|\ufe0f|\u2060|✓/gu, '');
    expect([...new Set(text)].filter(c => c > ' ' && !has.has(c.codePointAt(0)!)), lang).toEqual([]);
    if (lang === 'ja') expect([...new Set(text)].filter(c => /[\u3000-\u30ff\u4e00-\u9fff]/.test(c) && !bold.has(c.codePointAt(0)!)), '굵은 글').toEqual([]);
  }
});

describe('포켓몬 자료의 이름', () => {
  afterEach(() => vi.restoreAllMocks());
  const cache = new URL('../fixtures/http-cache/', import.meta.url);
  const read = (f: string) => JSON.parse(readFileSync(new URL(f, cache), 'utf8'));
  const jaOf = (names: { name: string; language: { name: string } }[]) =>
    names.find(n => n.language.name === 'ja')?.name ?? names.find(n => n.language.name === 'ja-hrkt')?.name;

  it('포켓몬 1025종에 일본어 이름이 있다', () => {
    const files = readdirSync(cache).filter(f => f.startsWith('pokemon-species_'));
    expect(files.length).toBe(1025);
    expect(files.filter(f => !jaOf(read(f).names))).toEqual([]);
  });
  it('이름은 부른 언어로 나오고, 언어끼리 섞이지 않는다', async () => {
    const names = async (id: number) => Promise.all(LANGUAGES.map(async l => (await pokeAPI.getPokemon(id, l)).displayName));
    expect(await names(25)).toEqual(['피카츄', 'Pikachu', 'ピカチュウ']);
    expect(await names(250)).toEqual(['칠색조', 'Ho-Oh', 'ホウオウ']);
    expect(await names(25)).toEqual(['피카츄', 'Pikachu', 'ピカチュウ']);
  });
  it('일본어는 ja 를 쓰고, 없으면 ja-hrkt, 그것도 없으면 영어를 쓴다', async () => {
    const name = (code: string, n: string) => ({ name: n, language: { name: code } });
    const rows: Record<string, ReturnType<typeof name>[]> = {
      'sim-both': [name('ja-hrkt', 'かな'), name('en', 'Both'), name('ja', '漢字')],
      'sim-kana': [name('en', 'Kana'), name('ja-hrkt', 'かな')],
      'sim-none': [name('ko', '없음'), name('en', 'None')],
    };
    vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
      const id = url.split('/').at(-1)!;
      return { data: { name: id, names: rows[id], effect_entries: [], type: { name: 'normal' }, damage_class: { name: 'physical' }, target: { name: 'user' } } };
    });
    expect(await Promise.all(Object.keys(rows).map(async id => (await pokeAPI.getMove(id, 'ja')).displayName))).toEqual(['漢字', 'かな', 'None']);
  });
  it('스토리에 나오는 포켓몬의 이름은 각 언어판의 이름과 같다', async () => {
    const ids = { heracross: 214, delibird: 225, luvdisc: 370, hoOh: 250 } as const;
    for (const [who, id] of Object.entries(ids)) for (const lang of LANGUAGES) {
      expect(SPEAKERS[who as keyof typeof ids][lang]).toBe((await pokeAPI.getPokemon(id, lang)).displayName);
    }
  });
  it('먼저 놓은 포켓몬도 언어를 바꾸면 새 언어의 이름이 된다', async () => {
    vi.spyOn(pokeAPI, 'getMove').mockResolvedValue({ displayName: 'たいあたり' } as never);
    const tower = { pokemonId: 25, displayName: '피카츄', equippedMoves: [{ name: 'tackle', displayName: '몸통박치기' }] } as never;
    const out = (await localizeTower(tower, 'ja'))(tower);
    expect([out.displayName, out.equippedMoves[0].displayName]).toEqual(['ピカチュウ', 'たいあたり']);
    expect((await localizeTower(out, 'ja'))(out)).toBe(out);
  });
});
