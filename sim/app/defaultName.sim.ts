import { describe, expect, it } from 'vitest';
import { followDefaultName } from '../../src/utils/defaultName';
import { translateIn } from '../../src/i18n';
import type { Localized } from '../../src/i18n/language';
import type { User } from '../../src/types/multiplayer';

const name = (l: 'ko' | 'en' | 'ja') => translateIn(l, 'login.defaultOfflineName');
const names: Localized = { ko: name('ko'), en: name('en'), ja: name('ja') };
const user = (displayName: string, defaultName?: boolean): User =>
  ({ uid: 'offline-1', email: '', displayName, photoURL: '', rating: 0, createdAt: 1, ...(defaultName === undefined ? {} : { defaultName }) });

describe('오프라인 기본 이름', () => {
  it('정하지 않은 이름은 언어를 따라가고 uid 는 그대로다', () => {
    const ja = followDefaultName(user(names.ko, true), names, 'ja');
    expect(ja).toMatchObject({ uid: 'offline-1', displayName: names.ja, defaultName: true });
    expect(followDefaultName(ja!, names, 'en')?.displayName).toBe(names.en);
  });
  it('같은 언어면 바꾸지 않는다', () => expect(followDefaultName(user(names.ko, true), names, 'ko')).toBeNull());
  it('표시가 없는 옛 저장은 기본 이름일 때만 바꾼다', () => {
    expect(followDefaultName(user(names.ko), names, 'en')?.displayName).toBe(names.en);
    expect(followDefaultName(user('지우'), names, 'en')).toBeNull();
  });
  it('직접 정한 이름은 기본 이름과 같아도 그대로다', () => expect(followDefaultName(user(names.ko, false), names, 'en')).toBeNull());
});
