// src/utils/defaultName.ts
// 오프라인으로 시작할 때 이름을 정하지 않으면 「플레이어」가 된다. 이 이름은 고른 언어를 따라간다.
// 직접 정한 이름은 건드리지 않는다. 검증: sim/app/defaultName.sim.ts
import type { Localized, Language } from '../i18n/language';
import type { User } from '../types/multiplayer';

/** 이름을 바꿔야 하면 새 유저를, 아니면 null. 표시(defaultName)가 없는 옛 저장은 이름이 기본 이름과 같을 때만 기본으로 본다. */
export function followDefaultName(user: User, names: Localized, lang: Language): User | null {
  const isDefault = user.defaultName ?? Object.values(names).includes(user.displayName);
  return isDefault && user.displayName !== names[lang] ? { ...user, displayName: names[lang], defaultName: true } : null;
}
