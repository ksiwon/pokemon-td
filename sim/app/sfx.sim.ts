// sim/app/sfx.sim.ts — 예전 설정 저장(효과음 음량이 없던 때)이 그대로 읽히는지.
import { describe, it, expect } from 'vitest';
import { sfxVolumeOf } from '../../src/services/sfx';

describe('효과음 음량', () => {
  it('값이 없으면 절반, 음악을 꺼 둔 사람은 0', () => {
    expect(sfxVolumeOf({ musicVolume: 0.2 })).toBe(0.5);
    expect(sfxVolumeOf({ musicVolume: 0 })).toBe(0);
    expect(sfxVolumeOf(undefined)).toBe(0.5);
  });
  it('적어 둔 값은 그대로, 벗어난 값은 0~1로', () => {
    expect(sfxVolumeOf({ musicVolume: 0, sfxVolume: 0.7 })).toBe(0.7);
    expect(sfxVolumeOf({ sfxVolume: 0 })).toBe(0);
    expect(sfxVolumeOf({ sfxVolume: 9 })).toBe(1);
    expect(sfxVolumeOf({ sfxVolume: NaN })).toBe(0.5);
  });
});
