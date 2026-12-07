// sim/app/gridDefault.sim.ts
// 「그리드 표시」 기본값 끔(2026-12-07) 회귀 테스트.
// 실행: npx vitest run --config vitest.sim.config.ts sim/app/gridDefault.sim.ts
//
// 고정하는 계약:
//   1) 세이브가 없으면 그리드는 꺼져 있다
//   2) 옛 세이브(settingsRev 없음)의 showGrid: true는 옛 기본값이 내려간 것이라 한 번 끈다
//   3) 이주 뒤 다시 켜면 다음 로드에도 켜진 채다(두 번 끄지 않는다)
//   4) 옛 세이브에서 이미 끈 사람은 그대로 꺼져 있다
//   5) 이주는 설정 말고 다른 것(통계·AP)을 건드리지 않는다
import { describe, it, expect, beforeEach } from 'vitest';
import { saveService } from '../../src/services/SaveService';

const KEY = 'pokemon-td-save';
/** 싱글턴의 메모리 캐시를 비워 새로고침처럼 localStorage에서 다시 읽게 한다. */
const reload = () => { saveService.flush(); (saveService as unknown as { _cache: unknown })._cache = null; return saveService.load(); };
const legacy = (showGrid: boolean) => JSON.stringify({
  stats: { totalPlayTime: 0, enemiesKilled: 42, pokemonUsed: 0, highestWave: 7, totalMoneyEarned: 0, evolutionsAchieved: 0, bossesDefeated: 0, mapClears: {} },
  achievements: [], unlockedMaps: ['beginner'], highScores: [], totalAP: 0,
  settings: { musicVolume: 0.5, gameSpeed: 2, showDamageNumbers: true, showGrid, autoSave: true, language: 'ko' },
});

describe('그리드 표시 기본값', () => {
  beforeEach(() => { localStorage.removeItem(KEY); (saveService as unknown as { _cache: unknown })._cache = null; });

  it('세이브가 없으면 꺼져 있다', () => {
    expect(saveService.load().settings.showGrid).toBe(false);
  });

  it('옛 세이브의 true(옛 기본값)는 한 번 끄고, 다른 값은 그대로 둔다', () => {
    localStorage.setItem(KEY, legacy(true));
    const d = reload();
    expect(d.settings.showGrid).toBe(false);
    expect(d.settings.gameSpeed).toBe(2);
    expect(d.stats.enemiesKilled).toBe(42);
    expect(reload().settings.showGrid).toBe(false);
  });

  it('이주 뒤 다시 켜면 켜진 채로 남는다', () => {
    localStorage.setItem(KEY, legacy(true));
    reload();
    saveService.save({ settings: { ...saveService.load().settings, showGrid: true } });
    expect(reload().settings.showGrid).toBe(true);
    expect(reload().settings.showGrid).toBe(true);
  });

  it('옛 세이브에서 이미 끈 사람은 꺼진 채다', () => {
    localStorage.setItem(KEY, legacy(false));
    expect(reload().settings.showGrid).toBe(false);
  });
});
