// 조사 고르기(src/i18n/I18nProvider.tsx). 이름이 들어가는 문장은 받침을 미리 알 수 없어 두 꼴로 적고,
// 화면에 낼 때 고른다. 원문에 한 꼴만 적으면 「파이리을」 같은 글이 나간다.
import { describe, expect, it } from 'vitest';
import { pickJosa, translateIn } from '../../src/i18n/I18nProvider';
import ko from '../../src/i18n/translations/ko.json';

describe('pickJosa', () => {
  it.each([
    ['파이리을(를)', '파이리를'], ['꼬부기은(는)', '꼬부기는'], ['라프라스와(과)', '라프라스와'],
    ['식스테일을(를)', '식스테일을'], ['잠만보(이)가', '잠만보가'], ['피죤이(가)', '피죤이'],
    ['폴리곤2을(를)', '폴리곤2를'], ['폴리곤Z은(는)', '폴리곤Z는'], ['지가르데10을(를)', '지가르데10을'],
    ['니드런♂을(를)', '니드런♂을'], ['「새벽」을(를)', '「새벽」을'], ['<strong>야돈</strong>(이)가', '<strong>야돈</strong>이'],
    ['3(으)로', '3으로'], ['7(으)로', '7로'], ['4(으)로', '4로'], ['10(으)로', '10으로'], ['서울(으)로', '서울로'], ['부산(으)로', '부산으로'],
    ['(?)을(를)', '(?)을(를)'],
  ])('%s → %s', (src, out) => expect(pickJosa(src)).toBe(out));

  it('합체 확인 창', () => {
    const s = translateIn('ko', 'alerts.confirmFusion', { base: '큐레무', material: '레시라무', cost: 1 });
    expect(s).toContain('큐레무와 레시라무를');
    expect(s).toContain('레시라무는');
  });
});

it('한국어 원문에서 넣는 값 바로 뒤의 조사는 두 꼴로 적는다', () => {
  const bad: string[] = [];
  const walk = (o: unknown, path: string) => {
    if (typeof o === 'string') {
      if (/\{\w+\}[」』]?(?:<\/\w+>)?(?:이|가|은|는|을|를|과|와|로|으로)(?=[\s.,!?]|$)/.test(o)) bad.push(`${path}: ${o}`);
    } else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, `${path}.${k}`);
  };
  walk(ko, 'ko');
  expect(bad).toEqual([]);
});
