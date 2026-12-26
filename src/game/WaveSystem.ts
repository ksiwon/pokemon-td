// src/game/WaveSystem.ts
import { useGameStore } from "../store/gameStore";
import { Enemy, Position } from "../types/game";
import { getMapById } from "../data/maps";
import { pokeAPI } from "../api/pokeapi";
import { multiplayerService } from "../services/MultiplayerService";
import { BALANCE_OVERRIDES } from "./balanceOverrides";
import { getEnemyBaseStats } from "./enemyStatTable";

/** 난이도·챕터 배율 한 벌. */
interface WaveMult { hp: number; attack: number; reward: number }

const DIFFICULTY_MULTIPLIERS: Record<string, WaveMult> = {
  // [BALANCE] reward: medium=1.0 기준 난이도당 0.1씩 차등 → 고난도에 골드 이득을 줘 선택 이유 부여.
  // [BALANCE 확정 2026-07-12] hp/attack 사다리 0.4~0.85(0.15step): 하단 강화·상단 완화·
  //   medium(0.7) 앵커. 적 지수 1.07과 조합 — 목표 판당 승률 99/80/50/20/1%.
  //   상세·실험 이력: docs/BALANCE.md
  easiest: { hp: 0.4,  attack: 0.4,  reward: 0.8 },
  easy:    { hp: 0.55, attack: 0.55, reward: 0.9 },
  medium:  { hp: 0.7,  attack: 0.7,  reward: 1.0 }, // maps.ts 'medium' 대응
  hard:    { hp: 0.85, attack: 0.85, reward: 1.1 },
  // [BALANCE 2026-12-25] 1.0 → 0.85(어려움과 같게). 전문가 맵(중앙 제단)은 네 갈래 동시 스폰·짧은 길만으로
  //   이미 가장 어렵고, 1.0 에서는 클리어한 사람이 없었다. 비교표: docs/BALANCE.md §2
  expert:  { hp: 0.85, attack: 0.85, reward: 1.2 },
};

// 같은 등급 안에서 유난히 어려운 맵만 따로 낮춘다(체력·공격). 합류 지점은 두 갈래가 동시에 나와
// 0.7 에서 봇 180판 승률이 1%였다 — 같은 등급의 지름길은 13%. 0.55 에서 8%. 표: docs/BALANCE.md §2
// 구불구불 동굴도 0.7 에서 3%라 0.6(11~17%)으로 낮춰 지름길에 맞췄다.
const MAP_MULTIPLIERS: Record<string, number> = { medium_merge: 0.55, medium_multi_s: 0.6 };

// ─── 스토리 모드 챕터별 난이도 배율 ────────────────────────────────────────────
// 30웨이브 기준. 같은 맵의 싱글보다 낮게 둔다 — 1장만 같다(사용자 확정 2026-12-25).
// 실효 난이도 = 챕터배율 × 1.07^(wave-1) (싱글과 같은 곡선). 비교표: docs/BALANCE.md
export const STORY_CHAPTER_MULTIPLIERS: Record<number, WaveMult> = {
  1: { hp: 0.40, attack: 0.40, reward: 1.0 }, // 싱글 0.4
  2: { hp: 0.50, attack: 0.50, reward: 1.0 }, // 0.55
  3: { hp: 0.60, attack: 0.60, reward: 1.0 }, // 0.7
  4: { hp: 0.40, attack: 0.40, reward: 1.0 }, // 0.6 (동굴) — 고스트 적에게 첫 기술(노말)이 거의 듣지 않아 배율보다 어렵다
  5: { hp: 0.50, attack: 0.50, reward: 1.0 }, // 0.55 (합류 지점)
  6: { hp: 0.70, attack: 0.70, reward: 1.0 }, // 0.85
  7: { hp: 0.70, attack: 0.70, reward: 1.0 }, // 0.85
  8: { hp: 0.70, attack: 0.70, reward: 1.0 }, // 0.85
};

// 첫 두 웨이브는 적의 공격만 덜 세게 한다(싱글·스토리). 한 마리로 시작하는 때라, 그대로면 비싸게 산 첫 포켓몬이
// 첫 웨이브에 쓰러지는 일이 잦았다. 체력과 보상은 그대로다. 전후 비교: docs/BALANCE.md §2
const OPENING_ATTACK = [0.5, 0.75];

// 웨이브별 종족값 범위 (스폰 포켓몬 강도 조절)
const WAVE_STAT_RANGES: Array<{ min: number; max: number }> = [
  { min: 1,   max: 300  }, // 1~5
  { min: 200, max: 380  }, // 6~10
  { min: 280, max: 430  }, // 11~15
  { min: 320, max: 480  }, // 16~20
  { min: 370, max: 510  }, // 21~25
  { min: 410, max: 550  }, // 26~30
  { min: 450, max: 580  }, // 31~35
  { min: 490, max: 600  }, // 36~40
  { min: 520, max: 630  }, // 41~45
  { min: 550, max: 660  }, // 46~50
];

function getStatRange(wave: number): { min: number; max: number } {
  const idx = Math.min(Math.floor((wave - 1) / 5), WAVE_STAT_RANGES.length - 1);
  return WAVE_STAT_RANGES[idx];
}

/** 스폰 간격·보스 대기·스케줄 종료 여유 — 전부 **게임 시간**(ms). */
const SPAWN_INTERVAL_MS = 800;
const BOSS_DELAY_MS = 2000;
const WAVE_END_PAD_MS = 500;
/** 누적 오차 여유. 0.1초 스텝을 8번 더하면 0.7999…가 되어 0.8초 스폰이 한 스텝 밀린다. */
const TIME_EPS_MS = 1e-6;

interface ScheduledSpawn {
  /** 웨이브 시작부터의 게임 시간(ms). */
  at: number;
  kind: 'enemy' | 'boss' | 'end';
  path?: Position[];
}

/** 표에서 읽었든 대체로 만들었든, 배율을 곱하기 전의 적 원본. */
interface EnemyBase {
  pokemonId: number;
  name: string;
  hp: number;
  attack: number;
  defense: number;
  specialAttack: number;
  specialDefense: number;
  speed: number;
  types: string[];
  sprite: string;
}

export class WaveSystem {
  private static instance: WaveSystem;
  private enemyCounter = 0;

  // [FIX-GAMETIME] 스폰 스케줄 — 실시간 setTimeout 이 아니라 **게임 시간** 누적으로 소비한다.
  //   예전에는 스폰 간격이 실시간 800ms 라 배속·프레임과 따로 놀았다:
  //   · 5배속이면 적 간격이 48px → 240px 로 벌어져, 밸런스 시뮬(1배속)보다 훨씬 쉬웠다.
  //   · 탭을 백그라운드로 보내면 게임은 느려지는데 스폰은 실시간이라, 돌아오면 웨이브 전체가 입구에 겹쳐 있었다.
  //   · 일시정지 중에도 적이 계속 나왔다.
  //   지금은 GameManager.update 가 프레임마다 update(delta)를 불러 준다(일시정지·게임오버면 부르지 않는다).
  private schedule: ScheduledSpawn[] = [];
  private cursor = 0;
  private elapsedMs = 0;
  private active: { wave: number; mult: WaveMult } | null = null;

  static getInstance() {
    if (!WaveSystem.instance) {
      WaveSystem.instance = new WaveSystem();
    }
    return WaveSystem.instance;
  }

  // [버그3 수정] 보스가 아직 나오지 않았으면 웨이브 완료 방지 — GameManager 가 조회한다.
  get isBossSpawnPending(): boolean {
    for (let i = this.cursor; i < this.schedule.length; i++) {
      if (this.schedule[i].kind === 'boss') return true;
    }
    return false;
  }

  // 아직 스케줄에 남은 스폰이 있는가.
  // [FIX-SPAWN-OFFLINE] 예전에는 "진행 중인 비동기 스폰 수"를 셌고, 취소(0으로 리셋) 뒤에 끝난 스폰이
  //   그 수를 음수로 만들어 다음 게임의 첫 웨이브가 끝나지 않는 경로가 있었다. 스폰이 동기라 셀 것이 없다.
  get hasPendingSpawns(): boolean {
    return this.cursor < this.schedule.length;
  }

  // 새 웨이브 시작 전·게임 초기화 시 남은 스케줄을 버린다.
  cancelPendingSpawns() {
    this.schedule = [];
    this.cursor = 0;
    this.elapsedMs = 0;
    this.active = null;
  }

  startWave(wave: number) {
    this.cancelPendingSpawns();

    const { currentMap, setSpawning } = useGameStore.getState();
    const map = getMapById(currentMap);
    if (!map || map.paths.length === 0) return;

    setSpawning(true);

    // 난이도: 스토리 모드면 챕터 번호 기준, 아니면 맵 difficulty 기준
    const { storyChapterNumber } = useGameStore.getState();
    let mult: WaveMult = (storyChapterNumber !== null && STORY_CHAPTER_MULTIPLIERS[storyChapterNumber])
      ? STORY_CHAPTER_MULTIPLIERS[storyChapterNumber]
      : (DIFFICULTY_MULTIPLIERS[map.difficulty] ?? DIFFICULTY_MULTIPLIERS['medium']);
    const mapMult = MAP_MULTIPLIERS[map.id];
    if (mapMult !== undefined && storyChapterNumber === null) mult = { hp: mapMult, attack: mapMult, reward: mult.reward };
    // 시뮬 밸런스 실험 오버라이드 (스토리 제외) — 프로덕션은 미설정이라 원값 유지
    const ovrMult = BALANCE_OVERRIDES.difficultyMult?.[map.difficulty];
    if (ovrMult !== undefined && storyChapterNumber === null) {
      mult = { hp: ovrMult, attack: ovrMult, reward: mult.reward };
    }
    const opening = multiplayerService.getCurrentRoomId() ? undefined : OPENING_ATTACK[wave - 1];
    if (opening !== undefined) mult = { ...mult, attack: mult.attack * opening };
    const count = this.getEnemyCount(wave);
    const pathsToUse = map.paths as Position[][];

    // 전 모드 3의 배수 웨이브마다 보스(중간 보스). 스토리도 동일.
    // 단 wave30 보스는 '최종 보스'(고정 에이스 + 대폭 강화) — spawnEnemy에서 분기.
    const isBossWave = wave % 3 === 0;

    const schedule: ScheduledSpawn[] = [];
    let lastSpawnTime = 0;
    for (let i = 0; i < count; i++) {
      const at = Math.floor(i / pathsToUse.length) * SPAWN_INTERVAL_MS;
      schedule.push({ at, kind: 'enemy', path: pathsToUse[i % pathsToUse.length] });
      lastSpawnTime = at;
    }
    if (isBossWave) {
      const at = Math.ceil(count / pathsToUse.length) * SPAWN_INTERVAL_MS + BOSS_DELAY_MS;
      schedule.push({ at, kind: 'boss', path: pathsToUse[0] });
      lastSpawnTime = at;
    }
    // [FIX-7] 마지막 스폰 뒤 여유를 두고 isSpawning 을 내린다(그 전에는 웨이브 완료 판정 금지).
    schedule.push({ at: lastSpawnTime + WAVE_END_PAD_MS, kind: 'end' });

    this.schedule = schedule; // 만든 순서가 곧 시간 순서다(at 은 단조 증가)
    this.cursor = 0;
    this.elapsedMs = 0;
    this.active = { wave, mult };
  }

  /**
   * 게임 시간을 `deltaSec`(배속이 곱해진 값)만큼 흘려, 그 사이에 예정된 스폰을 실행한다.
   * GameManager.update 가 프레임마다 부른다. 프레임이 길었으면 밀린 스폰이 한꺼번에 나오는데,
   * 프레임 dt 에 상한(0.1초)이 있어 5배속이어도 한 프레임에 한 간격 분량을 넘지 않는다.
   */
  update(deltaSec: number) {
    if (!this.active || this.cursor >= this.schedule.length) return;
    this.elapsedMs += deltaSec * 1000;
    const { wave, mult } = this.active;
    while (this.cursor < this.schedule.length
      && this.schedule[this.cursor].at <= this.elapsedMs + TIME_EPS_MS) {
      const item = this.schedule[this.cursor++];
      if (item.kind === 'end') {
        useGameStore.getState().setSpawning(false);
        this.active = null;
      } else {
        this.spawnEnemy(wave, item.path!, item.kind === 'boss', mult);
      }
    }
  }

  private getEnemyCount(wave: number) {
    return Math.floor(5 + wave * 1.5);
  }

  /** 적 한 마리를 **동기적으로** 만든다 — 네트워크를 타지 않는다(enemyStatTable.ts 머리말). */
  private spawnEnemy(wave: number, path: Position[], isBoss: boolean, mult: WaveMult) {
    let pokemonId = this.getEnemyPokemonId(wave);
    const { storyChapterNumber, addEnemy } = useGameStore.getState();
    // 최종 보스(wave30)만 챕터 고정 에이스. 중간 보스(3·6·…·27)는 랜덤 타입 적.
    if (isBoss && wave === 30 && storyChapterNumber !== null) {
      // 스토리 모드 최종 보스 고정 ID 매핑 (Ch1 -> 피죤 등)
      const bossIdMap: Record<number, number> = {
        1: 17,  // 피죤 (Pidgeotto)
        2: 123, // 스라크 (Scyther)
        3: 241, // 밀탱크 (Miltank)
        4: 94,  // 팬텀 (Gengar)
        5: 62,  // 강챙이 (Poliwrath)
        6: 208, // 강철톤 (Steelix)
        7: 221, // 메꾸리 (Piloswine)
        8: 230, // 킹드라 (Kingdra)
      };
      if (bossIdMap[storyChapterNumber]) {
        pokemonId = bossIdMap[storyChapterNumber];
      }
    }

    const fromTable = getEnemyBaseStats(pokemonId);
    const base: EnemyBase = fromTable
      ? { ...fromTable, pokemonId: fromTable.id }
      : this.fallbackBase(wave, isBoss);
    if (!fromTable) {
      console.warn(`[WaveSystem] 스탯표에 없는 종(#${pokemonId}) — 같은 배율의 대체 적으로 스폰`);
    }

    // 지수적 스케일링 — 모드 분기 (확정 근거·실험 이력: docs/BALANCE.md).
    // [BALANCE 확정 2026-07-12] 싱글/멀티 1.07: 타워 +5%/레벨보다 약간 가파르게 —
    //   사탕·시너지·도구·테라·스왑으로 벌충 가능한 기울기. w50: 27.5x(×0.7=19.2x).
    // 스토리도 같은 곡선을 쓴다(예전 1.08 — 30웨이브에서 싱글보다 31% 강했다).
    const waveMultiplier = Math.pow(1.07, wave - 1);

    const baseHp = base.hp * waveMultiplier * mult.hp;
    const baseAttack = base.attack * waveMultiplier * mult.attack;
    // [FIX] 방어/특방은 '적 내구력'이므로 hp 배율에 묶는다(기존엔 mult.attack 사용).
    //   현재 전 프리셋이 hp==attack이라 수치 무변 — 향후 비대칭 튜닝 대비 의미 정정.
    const baseDefense = base.defense * waveMultiplier * mult.hp;
    const baseSpecialAttack = base.specialAttack * waveMultiplier * mult.attack;
    const baseSpecialDefense = base.specialDefense * waveMultiplier * mult.hp;

    // [수정] 보스 보상: 일반 적의 5배. mult.reward 레버 반영(현재 전 난이도 1.0 → 수치 무변).
    const reward = Math.round((isBoss ? 50 : 10) * (mult.reward ?? 1));

    // [최종 보스] 스토리 한정 wave30 보스만 대폭 강화(×8hp/×4stat/−10라이프).
    //   싱글/멀티는 wave30도 일반 보스(×4/×2/−3) — 스토리 전용 스파이크 누출 방지.
    // [BALANCE] 스토리 최종보스 하향: 히어로풀이 2~3마리로 고정이라 ×8HP/×4스탯은 경로시간 내
    //   처치 불가('가짜 킬')였음 → ×6HP/×3스탯으로 낮춰 실제 승부가 되게. 실패 페널티(−10)는 유지.
    const isFinalBoss = isBoss && wave === 30 && storyChapterNumber !== null;
    const hpMult = isFinalBoss ? 6 : (isBoss ? 4 : 1);
    const statMult = isFinalBoss ? 3 : (isBoss ? 2 : 1);
    const livesTaken = isFinalBoss ? 10 : (isBoss ? 3 : 1);

    // [보스 강화] HP 5배, 공격/특공/방어/특방 2.5배, 이동속도 40
    const enemy: Enemy = {
      id: `enemy-${this.enemyCounter++}`,
      name: base.name,
      pokemonId: base.pokemonId,
      hp: baseHp * hpMult,
      maxHp: baseHp * hpMult,
      baseAttack: baseAttack * statMult,
      attack: baseAttack * statMult,
      defense: baseDefense * statMult,
      specialAttack: baseSpecialAttack * statMult,
      specialDefense: baseSpecialDefense * statMult,
      speed: base.speed,
      position: { ...path[0] },
      path: [...path],
      pathIndex: 0,
      isNamed: isBoss,
      isBoss,
      reward,
      moveSpeed: isFinalBoss ? 20 : (isBoss ? 40 : 60),
      types: base.types,
      sprite: base.sprite,
      range: 80,
      attackCooldown: 0,
      livesTaken,
    };
    addEnemy(enemy);
  }

  /**
   * [수정] 경량 스탯 캐시 사용 - 추가 API 호출 없음
   * 스토리 모드에서는 챕터 enemyTypes로 타입 편향 필터링 적용
   */
  private getEnemyPokemonId(wave: number): number {
    const { min, max } = getStatRange(wave);
    const { storyEnemyTypes } = useGameStore.getState();

    if (storyEnemyTypes && storyEnemyTypes.length > 0) {
      return pokeAPI.getEnemyPokemonIdByTypeAndStat(min, max, storyEnemyTypes);
    }
    return pokeAPI.getEnemyPokemonIdByStatRange(min, max);
  }

  /**
   * 스탯표에 없는 종일 때의 대체 원본. 표가 1~1025 를 전부 담고 있어 정상 경로에서는 오지 않는다.
   * [FIX-SPAWN-OFFLINE] 예전 대체 적은 (50+12w) 고정식이라 웨이브 지수 배율(1.07^(w-1))이 빠져 있었다
   *   — w50 expert 에서 HP 650 대 정상 약 2,500. 지금은 그 웨이브 종족값 범위의 **가운데 값**을
   *   여섯 스탯에 고르게 나눠 원본으로 삼고, 배율은 spawnEnemy 가 정상 적과 똑같이 곱한다.
   */
  private fallbackBase(wave: number, isBoss: boolean): EnemyBase {
    const { min, max } = getStatRange(wave);
    const each = Math.round((min + max) / 2 / 6);
    return {
      pokemonId: 0,
      name: isBoss ? `Boss ${wave}` : `Enemy ${wave}`,
      hp: each,
      attack: each,
      defense: each,
      specialAttack: each,
      specialDefense: each,
      speed: each,
      types: ['normal'],
      sprite: '',
    };
  }
}
