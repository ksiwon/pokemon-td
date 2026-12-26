// src/game/GameManager.ts
import { useGameStore, INITIAL_LIVES_SINGLE } from '../store/gameStore';
import { GamePokemon, Enemy, Projectile, Position, GameMove, StatusEffectType } from '../types/game';
import {
  calculateDamage, getTypeEffectiveness, stabMultiplier, damageRandomFactor,
} from '../utils/typeEffectiveness';
import {
  heldDamageMultiplier, heldCritBonus, heldLifesteal,
  heldRecoilRatio, heldRegenPerSec,
} from '../data/heldItems';
import { hasMegaEvolution, hasGigantamax, MEGA_EVOLUTIONS, GIGANTAMAX_FORMS } from '../data/evolution';
import { saveService } from '../services/SaveService';
import { walletService } from '../services/WalletService';
import { cosmeticsService } from '../services/CosmeticsService';
import { getCriticalChance, getAOEDamageMultiplier } from '../utils/abilities';
import { rng } from '../utils/rng';
import { BALANCE_OVERRIDES } from './balanceOverrides';
import { getBuffedStats } from '../utils/synergyManager';

/**
 * 싱글TD 데미지 난수 on/off. 아레나·AI서비스·카드는 전부 0.85~1.0을 굴리는데
 * 싱글TD만 없어서 "같은 입력이면 항상 같은 데미지"였다(정합성 매트릭스에서 검출).
 * 켜면 평균 딜이 0.925배가 되므로 밸런스 영향이 있다 → 시뮬로 재고 켠다.
 */
export const DAMAGE_VARIANCE_DEFAULT = true;
function singleDamageRandom(): number {
  const on = BALANCE_OVERRIDES.singleDamageVariance ?? DAMAGE_VARIANCE_DEFAULT;
  return on ? damageRandomFactor(rng()) : 1;
}
import { databaseService } from '../services/DatabaseService';
import { getMapById } from '../data/maps';
// 전투 연출(순수 시각·Node에선 꺼짐) — 결과·난수열에 관여하지 않는다.
import { combatFx } from './combatFx';
import {
  facilityTilesOfMap, isWorking, WORK_FREE_WITHDRAW_WAVES,
} from '../utils/facility.utils';
import { pokeAPI } from '../api/pokeapi';
import { multiplayerService } from '../services/MultiplayerService';
import { achievementService, type WaveResult } from '../services/AchievementService';
import { nextMono } from './runLog';
import { WaveSystem } from './WaveSystem'; // [버그3 수정] 추가

// ─── 싱글 TD 상태이상 수치 [FIX-STATUS] ──────────────────────────────────────
/** 행동불가(빙결·잠듦) 지속시간(초). 보스는 BOSS_CC_FACTOR 배. */
const CC_SECONDS_TD = 2.0;
const BOSS_CC_FACTOR = 0.5;
/** 그 밖의 상태이상(화상·독·마비·혼란) 지속시간(초). */
const STATUS_SECONDS_TD = 5.0;
/** 독·화상의 초당 고정 피해(예전 독과 같은 값). */
const DOT_PER_SECOND_TD = 10;
/** 화상 걸린 적의 공격력 배율. */
const BURN_ATTACK_MULT = 0.5;

const isCrowdControl = (type: StatusEffectType): boolean => type === 'freeze' || type === 'sleep';
/** 이 적에게 걸리는 행동불가 시간 = 풀린 뒤의 면역 시간. */
const crowdControlSeconds = (enemy: Pick<Enemy, 'isBoss'>): number =>
  CC_SECONDS_TD * (enemy.isBoss ? BOSS_CC_FACTOR : 1);


/** 타워가 받은 피해 숫자 색(적이 받은 피해와 구분). */
const TOWER_DMG_COLOR = '#ff8a8a';
/** 적이 받은 피해 숫자 색 — 급소·상성을 색으로만 구분한다(예전 GameCanvas 의 Konva 숫자와 같은 규칙). */
function damageNumberColor(isCrit: boolean, eff: number): string {
  if (isCrit && eff >= 2) return '#ff4a2a'; // 급소 + 약점
  if (isCrit) return '#ffc23a';             // 급소
  if (eff >= 4) return '#ff6a5a';           // 4배
  if (eff >= 2) return '#ff9a3a';           // 2배
  if (eff <= 0.15) return '#8a949c';        // 무효(×0.1)
  if (eff <= 0.5) return '#6dbdf2';         // 반감
  return '#ffffff';
}

const noteFaint = () => useGameStore.setState(s => ({ runLog: { ...s.runLog, faints: s.runLog.faints + 1 } }));

export class GameManager {
  private static instance: GameManager;

  // [수정] checkWaveComplete 중복 실행 방지 플래그
  private isCompletingWave = false;

  // [수정] killEnemy 중복 보상 방지: 이미 처리된 적 ID 추적
  private killedEnemyIds = new Set<string>();

  // [수정] saveService.load() 과다 호출 방지: stats 배치 업데이트
  private pendingStats = {
    enemiesKilled: 0,
    totalMoneyEarned: 0,
    bossesDefeated: 0,
  };
  private statFlushTimer: ReturnType<typeof setTimeout> | null = null;

  private initialTotalMoney = 0;

  // [FIX-ID] 단조 증가 ID 카운터 — Date.now()+Math.random() 조합 충돌 방지
  // AOE 공격처럼 같은 ms 안에 다수의 투사체/데미지 번호가 생성될 때도 고유성 보장
  private _nextId = 0;
  private nextId(): number { return ++this._nextId; }

  // 알바 칸(프렌들리숍 ∪ 콘테스트 홀) 점유 여부 — 공격·경험치 차단에 사용.
  // 멀티플레이에는 알바 시스템이 없으므로 isWorking()이 항상 false를 돌려준다.
  private isOnWorkTile(tw: GamePokemon, currentMap: string): boolean {
    return isWorking(tw, currentMap);
  }

  // [먹다남은음식] 초당 회복을 위한 누적(타워별)
  private regenAccum = new Map<string, number>();

  // [FIX-HOLD] 화면 쪽에서 거는 '보류' — 걸려 있는 동안 update 가 아무것도 하지 않는다(적·스폰·시계 전부 멈춤).
  //   스토어의 isPaused 와 따로 두는 이유: isPaused 는 웨이브 종료(checkWaveComplete)와 보상 창
  //   (WaveEndPicker)이 켜고 끄는 플래그다. 수동 일시정지·세로 화면 가드가 같은 플래그를 쓰면
  //   "보상을 고르자 일시정지가 풀린다", "가드가 사라지며 웨이브 사이 정지를 풀어 버린다"처럼 서로를 덮는다.
  //   이유(문자열)별로 걸고 풀어, 하나가 풀려도 다른 보류가 남아 있으면 계속 멈춰 있다.
  private holds = new Set<string>();

  /** 보류를 걸거나 푼다. 멀티플레이에서는 부르지 않는다 — 남들과 같은 시계로 도는 판은 혼자 멈출 수 없다. */
  setHold(reason: string, on: boolean): void {
    if (on) this.holds.add(reason);
    else this.holds.delete(reason);
  }

  isHeld(): boolean { return this.holds.size > 0; }

  /** 한 웨이브를 넘긴 뒤의 업적. 전설 여부는 서버에 물을 수 있어 기다리지 않는다. */
  private checkWaveAchievements(r: WaveResult): void {
    try {
      achievementService.onWaveComplete(r);
      achievementService.onMoneyEarned(this.earnedThisRun());
      achievementService.onSynergyUpdate(useGameStore.getState().activeSynergies);
    } catch (err) {
      console.error('Failed to check achievements:', err);
    }
    void Promise.all(r.towers.map(t => pokeAPI.getRarity(t.pokemonId)))
      .then(list => { if (list.includes('Legend')) saveService.updateAchievement('legendary', 1); })
      .catch(err => console.warn('[GameManager] 전설 업적 확인 실패:', err));
  }

  /** 이 판에서 지금까지 번 골드. */
  earnedThisRun(): number {
    return saveService.load().stats.totalMoneyEarned + this.pendingStats.totalMoneyEarned - this.initialTotalMoney;
  }

  /** 저장해 둔 판을 이어 한다 — 앞서 번 골드만큼 출발점을 당긴다. */
  resumeRun(earned: number): void {
    this.resetState();
    this.initialTotalMoney -= earned;
  }

  static getInstance() {
    if (!GameManager.instance) {
      GameManager.instance = new GameManager();
      GameManager.instance.initialTotalMoney = saveService.load().stats.totalMoneyEarned;
    }
    return GameManager.instance;
  }

  /**
   * [BUG-C2] 게임 재시작 시 싱글턴 내부 상태 초기화.
   * gameStore.reset()에서 호출됨.
   * pendingStats / statFlushTimer / isCompletingWave 가 이전 게임에서 누적되던 버그 수정.
   */
  resetState() {
    combatFx.clear();
    // 「데미지 숫자 표시」 설정 — 예전엔 저장만 되고 아무도 읽지 않아 꺼도 숫자가 떴다.
    combatFx.showNumbers = saveService.load().settings?.showDamageNumbers !== false;
    this.isCompletingWave = false;
    this.killedEnemyIds.clear();
    this.pendingStats = { enemiesKilled: 0, totalMoneyEarned: 0, bossesDefeated: 0 };
    if (this.statFlushTimer) {
      clearTimeout(this.statFlushTimer);
      this.statFlushTimer = null;
    }
    this._nextId = 0;
    this.regenAccum.clear();
    this.holds.clear();
    this.initialTotalMoney = saveService.load().stats.totalMoneyEarned;
  }


  // [FIX-HANG] Firestore 쓰기는 회선 단절 시(오프라인 모드 아님) 서버 ACK까지 영원히
  //   pending일 수 있음 → checkWaveComplete의 finally가 실행되지 않아 isCompletingWave가
  //   true로 고착되고 이후 웨이브 정산 전체가 멈추는 문제 방지용 타임아웃 래퍼.
  private withTimeout<T>(p: Promise<T>, ms = 8000): Promise<T> {
    return Promise.race([
      p,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('firestore-timeout')), ms)
      ),
    ]);
  }

  // stats를 배치로 모아서 0.5초마다 한 번에 저장
  private flushStats() {
    if (this.statFlushTimer) clearTimeout(this.statFlushTimer);
    this.statFlushTimer = setTimeout(() => {
      if (
        this.pendingStats.enemiesKilled > 0 ||
        this.pendingStats.totalMoneyEarned > 0 ||
        this.pendingStats.bossesDefeated > 0
      ) {
        const cur = saveService.load().stats;
        saveService.updateStats({
          enemiesKilled: cur.enemiesKilled + this.pendingStats.enemiesKilled,
          totalMoneyEarned: cur.totalMoneyEarned + this.pendingStats.totalMoneyEarned,
          bossesDefeated: cur.bossesDefeated + this.pendingStats.bossesDefeated,
        });
        this.pendingStats = { enemiesKilled: 0, totalMoneyEarned: 0, bossesDefeated: 0 };
      }
    }, 500);
  }

  update(dt: number) {
    const { isPaused, gameOver, gameSpeed, isWaveActive } = useGameStore.getState();
    if (isPaused || gameOver || this.holds.size > 0) return;

    const delta = dt * gameSpeed;
    // 연출 길이·입자 수를 배속에 맞춘다(순수 시각 — 시뮬에서는 아무 일도 하지 않는다).
    combatFx.setTimeScale(gameSpeed);
    // [FIX-GAMETIME] 플레이 시계(gameTime — 클리어 타임·스피드런 업적의 근거)는 **게임 시간**으로,
    //   **웨이브가 도는 동안에만** 흐른다.
    //   · 예전에는 실시간(dt)을 더했다. 스폰이 실시간일 때는 웨이브 길이가 실시간에 묶여 있어 둘이 거의 같았다.
    //     스폰을 게임 시간으로 옮긴 지금 실시간으로 재면 5배속 클리어 기록이 1/5 로 줄어 기존 기록과 비교할 수
    //     없게 된다. 게임 시간으로 재면 배속과 무관하게 같은 눈금이다.
    //   · 웨이브 사이 대기 중에는 더하지 않는다 — 대기 중 매 프레임 스토어가 바뀌어 화면 전체가 다시
    //     그려지던 원인 하나였고(멀티는 웨이브 사이에도 isPaused 가 아니다), 정비 시간은 기록에 넣지 않는다.
    //   incrementGameTime 은 초를 받아 ms 로 쌓는다.
    if (isWaveActive) useGameStore.getState().incrementGameTime(delta);

    // [FIX-GAMETIME] 스폰 스케줄도 같은 게임 시간으로 흘린다(WaveSystem.update 머리말).
    //   적 이동보다 먼저 — 이번 프레임에 나온 적이 같은 프레임에 첫걸음을 뗀다(예전 타이머 스폰과 같은 순서).
    WaveSystem.getInstance().update(delta);

    this.updateCooldowns(delta);
    this.updateStatusEffects(delta);
    this.updateEnemies(delta);
    this.updateTowers(delta);
    this.updateProjectiles(delta);
    this.checkWaveComplete();
  }

  // [FIX-MUT] 직접 변이(mutation) 제거 → setState를 통한 불변 업데이트
  // [FIX-IDLE] 줄일 쿨다운이 하나도 없으면 state 를 그대로 돌려준다(zustand 는 같은 객체면 알리지 않는다).
  //   예전에는 변화가 없어도 매 프레임 새 towers 배열을 만들어, 웨이브 사이 대기 중에도 towers 를 구독하는
  //   화면(게임 화면·캔버스·상점)이 60fps 로 다시 그려졌고 멀티는 타워 업로드 이펙트까지 매 프레임 돌았다.
  private updateCooldowns(dt: number) {
    useGameStore.setState(state => {
      let changed = false;
      const towers = state.towers.map(tower => {
        if (tower.isFainted) return tower;
        const needsUpdate = tower.equippedMoves.some(m => m.currentCooldown > 0);
        if (!needsUpdate) return tower;
        changed = true;
        return {
          ...tower,
          equippedMoves: tower.equippedMoves.map(m =>
            m.currentCooldown > 0
              ? { ...m, currentCooldown: Math.max(0, m.currentCooldown - dt) }
              : m
          ),
        };
      });
      return changed ? { towers } : state;
    });
  }

  private updateStatusEffects(dt: number) {
    const deadEnemyIds: string[] = [];

    useGameStore.setState(state => {
      let towersUpdated = false;
      const nextTowers = state.towers.map(t => {
        if (!t.statusEffect) return t;
        towersUpdated = true;
        const remaining = t.statusEffect.duration - dt;

        if (remaining <= 0) {
          return {
            ...t,
            statusEffect: undefined,
            attack: t.statusEffect.type === 'burn' ? t.baseAttack : t.attack,
          };
        } else if (t.statusEffect.tickDamage) {
          const dmg = t.statusEffect.tickDamage * dt;
          const newHp = Math.max(0, t.currentHp - dmg);
          if (newHp <= 0 && !t.isFainted) {
            return {
              ...t,
              currentHp: 0,
              isFainted: true,
              statusEffect: { ...t.statusEffect, duration: remaining },
            };
          } else {
            return {
              ...t,
              currentHp: newHp,
              statusEffect: { ...t.statusEffect, duration: remaining },
            };
          }
        } else {
          return {
            ...t,
            statusEffect: { ...t.statusEffect, duration: remaining },
          };
        }
      });

      let enemiesUpdated = false;
      const nextEnemies = state.enemies.map(e => {
        // [FIX-STATUS] 행동불가 면역 시간은 매 프레임 흐른다 — 다른 상태이상(독·화상…)이 걸려 있는 동안에도.
        const immune = e.ccImmune && e.ccImmune - dt > 0 ? e.ccImmune - dt : undefined;
        if (!e.statusEffect) {
          // 걸린 것도 면역도 없으면 그대로 둔다(대기 중 불필요한 스토어 갱신 방지).
          if (!e.ccImmune) return e;
          enemiesUpdated = true;
          return { ...e, ccImmune: immune };
        }
        enemiesUpdated = true;
        const remaining = e.statusEffect.duration - dt;

        if (remaining <= 0) {
          // [FIX-STATUS] 빙결·잠듦이 풀리면 걸려 있던 시간만큼 행동불가에 면역(연속 정지 방지).
          return {
            ...e,
            statusEffect: undefined,
            ccImmune: isCrowdControl(e.statusEffect.type) ? crowdControlSeconds(e) : immune,
          };
        } else if (e.statusEffect.tickDamage) {
          const dmg = e.statusEffect.tickDamage * dt;
          const newHp = Math.max(0, e.hp - dmg);
          if (newHp <= 0) deadEnemyIds.push(e.id);
          return {
            ...e,
            hp: newHp,
            ccImmune: immune,
            statusEffect: { ...e.statusEffect, duration: remaining },
          };
        } else {
          return {
            ...e,
            ccImmune: immune,
            statusEffect: { ...e.statusEffect, duration: remaining },
          };
        }
      });

      if (!towersUpdated && !enemiesUpdated) return state;

      return {
        towers: towersUpdated ? nextTowers : state.towers,
        enemies: enemiesUpdated ? nextEnemies : state.enemies,
      };
    });

    deadEnemyIds.forEach(id => this.killEnemy(id));
  }

  private updateEnemies(dt: number) {
    const { enemies, lives } = useGameStore.getState();
    if (lives <= 0) return;

    let lifeLost = 0;
    const leaked: Enemy[] = [];
    const toRemoveIds = new Set<string>();
    const enemyUpdates = new Map<string, Partial<Enemy>>();

    enemies.forEach(enemy => {
      if (enemy.stall) { enemyUpdates.set(enemy.id, { stall: enemy.stall > dt ? enemy.stall - dt : undefined }); return; }
      if (enemy.statusEffect?.type === 'sleep' || enemy.statusEffect?.type === 'freeze') return;

      const speedMult = enemy.statusEffect?.type === 'paralysis' ? 0.5 : 1;
      let newPos = enemy.position;
      let newPathIndex = enemy.pathIndex;
      let isRemoved = false;

      if (enemy.pathIndex < enemy.path.length - 1) {
        const targetPos = enemy.path[enemy.pathIndex + 1];
        const { reached, newPos: computedPos } = this.moveEnemy(enemy, targetPos, dt, speedMult);
        newPos = computedPos;
        if (reached) {
          newPathIndex = enemy.pathIndex + 1;
        }
      } else {
        // 목표 지점 도달
        toRemoveIds.add(enemy.id);
        lifeLost += enemy.livesTaken ?? 1;
        leaked.push(enemy);
        isRemoved = true;
      }

      if (!isRemoved) {
        let newAttackCooldown = enemy.attackCooldown;
        if (newAttackCooldown > 0) {
          newAttackCooldown = Math.max(0, newAttackCooldown - dt);
        } else if (enemy.statusEffect?.type !== 'confusion') {
          // [FIX-STATUS] 혼란: 걷기는 하지만 타워를 공격하지 못한다(예전에는 걸려도 아무 효과가 없었다).
          const target = this.findTargetTower(enemy, newPos);
          if (target) {
            this.enemyAttackTower(enemy, target);
            newAttackCooldown = 2.0;
          }
        }
        
        enemyUpdates.set(enemy.id, {
          position: newPos,
          pathIndex: newPathIndex,
          attackCooldown: newAttackCooldown
        });
      }
    });

    if (toRemoveIds.size > 0 || enemyUpdates.size > 0) {
      // [WAVE-RECORD-FIX] 게임오버 '전환' 감지용. setState updater 안에서 직접
      //   비동기 쓰기를 하면 updater가 재실행될 때 중복 전송될 수 있어, 플래그만 세우고
      //   setState 밖에서 1회 전송한다.
      let justGameOver = false;

      useGameStore.setState(state => {
        let newLives = state.lives;
        let isGameOver = state.gameOver;
        let isWaveActive = state.isWaveActive;

        if (lifeLost > 0) {
          newLives = Math.max(0, state.lives - lifeLost);
          console.log(`[GameManager] Enemy reached end. Current lives: ${newLives}`);
          if (newLives <= 0 && state.lives > 0) {
            const multiRoomId = multiplayerService.getCurrentRoomId();
            if (!multiRoomId) {
              isGameOver = true;
              isWaveActive = false;
              justGameOver = true;
            }
          }
        }

        let runLog = state.runLog;
        if (leaked.length > 0) {
          const leaks = { ...runLog.leaks };
          for (const e of leaked) leaks[e.pokemonId] = { name: e.name, lives: (leaks[e.pokemonId]?.lives ?? 0) + (e.livesTaken ?? 1) };
          runLog = { ...runLog, leaks };
        }

        return {
          runLog,
          lives: newLives,
          gameOver: isGameOver,
          isWaveActive: isWaveActive,
          enemies: state.enemies
            .filter(e => !toRemoveIds.has(e.id))
            .map(e => {
              const updates = enemyUpdates.get(e.id);
              return updates ? { ...e, ...updates } : e;
            })
        };
      });

      // 연출 정리: 출구로 빠져나간 적의 모션·방향 기억을 지운다(처치된 적은 killEnemy 가 지운다) + 목숨 손실 흔들림.
      if (toRemoveIds.size > 0) toRemoveIds.forEach(id => combatFx.forget(id));
      if (lifeLost > 0) combatFx.shake(5);

      // [WAVE-RECORD-FIX] 최고 웨이브 기록의 마지막 조각을 여기서 채운다.
      //   기존에는 completeWave의 `wave % 5 === 0`에서만 리더보드를 갱신했기 때문에
      //   도달 웨이브가 항상 5의 배수로 내림됐다(예: 64웨이브 도달 → 60으로 기록,
      //   최대 4웨이브 손실). 게임오버는 런당 1회뿐이라 Firestore 쓰기 부담도 없다.
      if (justGameOver) {
        const { wave, currentMap } = useGameStore.getState();
        // state.wave는 nextWave()에서 '웨이브 시작 시' 올라간다 → 게임오버 시점의 wave는
        // 실패 중인 웨이브 번호다. 기록 기준은 completeWave와 동일하게 '클리어한 웨이브'이므로 -1.
        //   예) 64웨이브 클리어 후 65웨이브에서 전멸 → wave=65 → 64로 기록.
        const clearedWave = wave - 1;
        if (clearedWave > 0) {
          // [FIX-LB-LOG] 실패를 삼키지 않는다 — 예전에는 빈 catch 라서 첫 기록이 통째로 거절당해도
          //   (clearTime: undefined) 아무 흔적이 없었다. 게임오버 연출은 막지 않고 경고만 남긴다.
          this.withTimeout(databaseService.updateLeaderboard(currentMap, undefined, clearedWave))
            .catch(err => console.warn('[GameManager] 리더보드 기록 실패(게임오버):', err));
        }
      }
    }
  }

  private moveEnemy(enemy: Enemy, targetPos: Position, dt: number, speedMult: number): { reached: boolean; newPos: Position } {
    const dx = targetPos.x - enemy.position.x;
    const dy = targetPos.y - enemy.position.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 5) return { reached: true, newPos: targetPos };

    const move = enemy.moveSpeed * speedMult * dt;
    const ratio = Math.min(move / dist, 1);
    return {
      reached: false,
      newPos: {
        x: enemy.position.x + dx * ratio,
        y: enemy.position.y + dy * ratio,
      }
    };
  }

  private findTargetTower(enemy: Enemy, explicitPos?: Position): GamePokemon | undefined {
    const pos = explicitPos ?? enemy.position;

    const { towers } = useGameStore.getState();
    let closest: GamePokemon | null = null;
    let minDist = Infinity;

    for (const tower of towers) {
      if (tower.isFainted) continue;
      const dx = tower.position.x - pos.x;
      const dy = tower.position.y - pos.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < minDist && dist <= enemy.range * 2) {
        minDist = dist;
        closest = tower;
      }
    }
    return closest || undefined;
  }

  private enemyAttackTower(enemy: Enemy, tower: GamePokemon) {
    const { updateTower, activeSynergies, towers } = useGameStore.getState();
    const buffedStats = getBuffedStats(tower, activeSynergies);
    const enemyAttackType = enemy.types[0] || 'normal';
    // 테라스탈 타일 점유 시 방어 상성은 테라타입 단일로 계산(원전 충실형)
    const defenseTypes = tower.teraType ? [tower.teraType] : tower.types;
    let eff = getTypeEffectiveness(enemyAttackType, defenseTypes);

    let finalDamageMultiplier = 1.0;
    const sixPieceTypeSynergies = activeSynergies.filter(
      s => s.id.startsWith('type:') && s.level === 3
    );
    for (const syn of sixPieceTypeSynergies) {
      const synergyType = syn.id.split(':')[1];
      if (tower.types.includes(synergyType)) {
        const singleTypeEff = getTypeEffectiveness(enemyAttackType, [synergyType]);
        if (singleTypeEff === 2) {
          finalDamageMultiplier = 0.5;
          break;
        }
      }
    }

    // [통일] 데미지 난수 — 아레나·AI서비스·카드는 모두 0.85~1.0을 굴리는데 싱글TD만 없었다.
    // 적은 공격과 특수공격 중 높은 쪽으로 때린다 — 특수로 치는 적은 특방으로 받는다. 난이도 영향은 docs/BALANCE.md §2.
    const special = enemy.specialAttack > enemy.attack;
    // [FIX-STATUS] 화상: 물리 공격력 절반(아레나 calcDmg 의 burnPenalty 와 같은 값).
    const enemyAttack = special ? enemy.specialAttack
      : enemy.statusEffect?.type === 'burn' ? enemy.attack * BURN_ATTACK_MULT : enemy.attack;
    const dmg = calculateDamage(
      enemyAttack, special ? buffedStats.specialDefense : buffedStats.defense, 40, eff, false, 1, singleDamageRandom()
    );
    // [BUG-FIX] ability.effect === 'tank' 적용: 피해 감소 특성 반영
    const tankMultiplier = tower.ability?.effect === 'tank' ? (tower.ability.value ?? 0.75) : 1.0;
    const finalDmg = Math.max(1, Math.floor(dmg * finalDamageMultiplier * tankMultiplier));
    const newHp = Math.max(0, tower.currentHp - finalDmg);

    // 연출: 적의 공격 → 짧은 투사체 → 타워 피격. 아군 공격보다 눈에 덜 띄게(작고 흐린 투사체, 링·자국 없는 파편,
    //   화면 흔들림 없음) — 적 여럿이 2초마다 치는 잔펀치가 아군의 타격과 같은 무게로 화면을 덮지 않도록.
    //   판정(HP·기절)은 지금 즉시지만, 기절 표시와 숫자는 투사체가 닿는 순간에 맞춘다.
    const splashHits: Array<{ id: string; pos: Position; dmg: number; fainted: boolean }> = [];
    let fxFlight = 0;
    {
      const from = { ...enemy.position }, to = { ...tower.position };
      const dist = Math.hypot(to.x - from.x, to.y - from.y);
      const cls = dist < 80 ? 'physical' : 'special';
      const flight = combatFx.scaleMs(Math.min(260, 90 + dist * 0.9));
      const fainted = newHp <= 0;
      fxFlight = flight;
      combatFx.cast(enemy.id, from, to, enemyAttackType, cls, { reach: 14, quick: true, keepFacing: true });
      if (fainted) combatFx.deferFaint(tower.id, flight);
      combatFx.shot(from, to, enemyAttackType, cls, flight, () => {
        combatFx.impact(to, enemyAttackType, cls, { from, eff, scale: 0.5, plain: true });
        combatFx.hit(tower.id, to, from, { eff, enemy: true });
        combatFx.number({ x: to.x, y: to.y - 26 }, String(finalDmg), { color: TOWER_DMG_COLOR, size: eff >= 2 ? 18 : 16, key: tower.id });
        if (fainted) combatFx.faint(to, true);
        for (const sh of splashHits) {
          combatFx.number({ x: sh.pos.x, y: sh.pos.y - 26 }, String(sh.dmg), { color: TOWER_DMG_COLOR, size: 14, key: sh.id });
          if (sh.fainted) combatFx.faint(sh.pos, true);
        }
      }, { big: !!enemy.isBoss, scale: 0.7, dim: true, drops: false });
    }

    if (newHp <= 0) {
      updateTower(tower.id, { currentHp: 0, isFainted: true });
      noteFaint();
      useGameStore.getState().updateEnemy(enemy.id, { targetTowerId: undefined });
    } else {
      updateTower(tower.id, { currentHp: newHp });

      // ── 지닌 도구(일회성 열매): 피격 반응 ─────────────────────────
      // 의문열매: 효과가 굉장한 공격을 맞으면 HP 25% 회복(1회 소모)
      if (tower.heldItem === 'enigma-berry' && eff > 1) {
        const healed = Math.min(tower.maxHp, newHp + Math.floor(tower.maxHp * 0.25));
        updateTower(tower.id, { currentHp: healed, heldItem: undefined });
      } else if (tower.heldItem === 'sitrus-berry' && newHp / tower.maxHp < 0.5) {
        // 자뭉열매: HP 50% 미만으로 떨어지면 20% 회복 후 소모
        const healed = Math.min(tower.maxHp, newHp + Math.floor(tower.maxHp * 0.20));
        updateTower(tower.id, { currentHp: healed, heldItem: undefined });
      }
    }

    // 인접 타워 광역 피해: 주 피격 타워 주변 100px(약 1.5타일) 이내 타워에 주 피해의 30%
    const splashRadius = 100;
    const splashDmg = Math.floor(finalDmg * 0.3);
    if (splashDmg > 0) {
      towers.forEach(otherTower => {
        if (otherTower.id === tower.id || otherTower.isFainted) return;
        const dx = otherTower.position.x - tower.position.x;
        const dy = otherTower.position.y - tower.position.y;
        if (Math.sqrt(dx * dx + dy * dy) > splashRadius) return;

        const otherNewHp = Math.max(0, otherTower.currentHp - splashDmg);
        updateTower(otherTower.id, { currentHp: otherNewHp, isFainted: otherNewHp <= 0 });
        if (otherNewHp <= 0) noteFaint();

        // 스플래시 피해 수치 — 투사체가 닿을 때 같이 띄운다(위 onArrive).
        splashHits.push({ id: otherTower.id, pos: { ...otherTower.position }, dmg: splashDmg, fainted: otherNewHp <= 0 });
        if (otherNewHp <= 0) combatFx.deferFaint(otherTower.id, fxFlight);
      });
    }
  }

  private updateTowers(dt: number) {
    const { towers, enemies, updateTower, currentMap } = useGameStore.getState();
    // 알바 포켓몬(프렌들리숍·콘테스트 홀 점유)은 근무 중이라 공격하지 않는다.
    const isWorking = (tw: GamePokemon) => this.isOnWorkTile(tw, currentMap);
    towers.forEach(tower => {
      if (tower.currentHp <= 0 && !tower.isFainted) {
        updateTower(tower.id, { currentHp: 0, isFainted: true });
        return;
      }
      if (tower.isFainted) return;

      // 먹다남은음식: 초당 일정 비율 회복(전투 중 유지)
      const regen = heldRegenPerSec(tower.heldItem);
      if (regen > 0 && tower.currentHp < tower.maxHp) {
        const acc = (this.regenAccum.get(tower.id) ?? 0) + tower.maxHp * regen * dt;
        if (acc >= 1) {
          const heal = Math.floor(acc);
          updateTower(tower.id, { currentHp: Math.min(tower.maxHp, tower.currentHp + heal) });
          this.regenAccum.set(tower.id, acc - heal);
        } else {
          this.regenAccum.set(tower.id, acc);
        }
      }

      if (isWorking(tower)) return; // 알바는 공격 생략

      const target = this.findTarget(tower, enemies);
      if (target) {
        const move = tower.equippedMoves.find(m => m.currentCooldown <= 0);
        if (move) {
          this.towerAttack(tower, target, move);
        }
      }
    });
  }

  private findTarget(tower: GamePokemon, enemies: Enemy[]): Enemy | null {
    const range = tower.range * 64;
    let closest: Enemy | null = null;
    let minDist = Infinity;

    for (const enemy of enemies) {
      const dx = enemy.position.x - tower.position.x;
      const dy = enemy.position.y - tower.position.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist <= range && dist < minDist) {
        minDist = dist;
        closest = enemy;
      }
    }
    return closest;
  }

  private towerAttack(tower: GamePokemon, target: Enemy, move: GameMove) {
    // [BUG-FIX] ability.effect === 'speed' 적용: 공격 속도 증가 특성 반영
    let speedStat = tower.speed;
    if (tower.ability?.effect === 'speed') {
      speedStat = Math.min(speedStat * (tower.ability.value ?? 1.5), 290); // 최대 쿨다운 0.2 하한 보호
    }
    const speedMultiplier = Math.max(0.2, 1 - speedStat / 300);

    // 연출: 기술을 쓰는 몸짓(명중 여부와 무관). 실제 투사체는 아래 addProjectile — 화면이 타입별로 그린다.
    //   quick = 엔진 투사체가 이 순간 이미 떠나므로 예비 동작을 짧게(정점 80ms), 특수기는 기 모으기 대신 총구 섬광.
    combatFx.cast(tower.id, tower.position, target.position, move.type, move.damageClass === 'physical' ? 'physical' : 'special', { quick: true });

    const m = tower.equippedMoves.find(m => m.name === move.name);
    if (m) {
      const hitChance = m.accuracy / 100;
      if (rng() > hitChance) {
        // 연출: 빗나간 공격도 날아가서 스쳐 지나간다(엔진 투사체는 만들지 않는다 — 연출 전용, 난수·판정 무관).
        //   MISS 글자와 비켜서는 몸짓은 쏜 순간이 아니라 지나치는 순간에, 적의 그때 위치에서.
        {
          const from = { ...tower.position }, at = { ...target.position };
          const ddx = at.x - from.x, ddy = at.y - from.y, d = Math.hypot(ddx, ddy) || 1;
          const ux = ddx / d, uy = ddy / d;
          // 적은 아래쪽으로 비켜서므로(combatFx.dodge) 탄은 위쪽으로 22px 비껴 26px 더 지나간다.
          let sx = -uy, sy = ux;
          if (sy > 0) { sx = -sx; sy = -sy; }
          const start = { x: from.x + ux * 20, y: from.y + uy * 20 };
          const end = { x: at.x + sx * 22 + ux * 26, y: at.y + sy * 22 + uy * 26 };
          // 엔진 투사체와 같은 속도(400px/s, 배속 반영).
          const flight = Math.max(60, (d + 6) / 0.4 / Math.max(1, useGameStore.getState().gameSpeed));
          const targetId = target.id, lift = target.isBoss ? 40 : 26;
          combatFx.shot(start, end, move.type, move.damageClass === 'physical' ? 'physical' : 'special', flight, undefined, { scale: 0.85, drops: false });
          combatFx.later(Math.max(0, flight * (d - 20) / (d + 6) - 40), () => {
            const live = useGameStore.getState().enemies.find(e => e.id === targetId);
            const pos = live ? live.position : at;
            combatFx.dodge(targetId, pos, from);
            combatFx.number({ x: pos.x, y: pos.y - lift }, 'MISS', { color: '#aab2bd', size: 14 });
          });
        }
        // [FIX-MUT] 직접 변이 제거 → updateTower 경유
        useGameStore.getState().updateTower(tower.id, {
          equippedMoves: tower.equippedMoves.map(mv =>
            mv.name === move.name
              ? { ...mv, currentCooldown: mv.cooldown * speedMultiplier }
              : mv
          ),
        });
        return;
      }
      // [FIX-MUT] 직접 변이 제거 → updateTower 경유
      useGameStore.getState().updateTower(tower.id, {
        equippedMoves: tower.equippedMoves.map(mv =>
          mv.name === move.name
            ? { ...mv, currentCooldown: mv.cooldown * speedMultiplier }
            : mv
        ),
      });
    }

    const { activeSynergies } = useGameStore.getState();
    const buffedStats = getBuffedStats(tower, activeSynergies);
    const attackPower =
      move.damageClass === 'physical' ? buffedStats.attack : buffedStats.specialAttack;

    useGameStore.getState().addProjectile({
      id: `proj-${this.nextId()}`,
      from: { ...tower.position },
      to: { ...target.position },
      current: { ...tower.position },
      // 치리열매: 이번 1회 공격 위력 ×1.5
      damage: move.power * (tower.heldItem === 'liechi-berry' ? 1.5 : 1),
      type: move.type,
      effect: move.effect,
      speed: 400,
      targetId: target.id,
      isAOE: move.isAOE,
      aoeRadius: move.aoeRadius,
      attackPower,
      damageClass: move.damageClass,
      attackerTypes: tower.types,
      attackerId: tower.id,
    } as any);

    // ── 지닌 도구: 발사 시점 효과 ───────────────────────────────────
    // 치리열매: 1회 사용 후 소모
    if (tower.heldItem === 'liechi-berry') {
      useGameStore.getState().updateTower(tower.id, { heldItem: undefined });
    }
    // 생명의구슬: 공격마다 최대 HP의 일부 소모(HP 1 하한)
    const recoil = heldRecoilRatio(tower.heldItem);
    if (recoil > 0) {
      const cost = Math.floor(tower.maxHp * recoil);
      const newHp = Math.max(1, tower.currentHp - cost);
      if (newHp !== tower.currentHp) useGameStore.getState().updateTower(tower.id, { currentHp: newHp });
    }
  }

  private updateProjectiles(dt: number) {
    const { enemies } = useGameStore.getState();

    // [BUG-FIX] 직접 변이(mutation) 제거 → setState를 통한 불변 업데이트
    // 충돌·제거 대상과 이동 대상을 분리 후 단일 setState로 처리
    const toRemoveIds = new Set<string>();
    const hits: Array<{ proj: Projectile; target: Enemy }> = [];
    // 대상이 먼저 쓰러져 갈 곳을 잃은 투사체 — 허공에서 그냥 사라지지 않게 작은 파편으로 꺼뜨린다(연출만).
    const fizzled: Projectile[] = [];

    useGameStore.setState(state => {
      // [FIX-IDLE] 날아가는 것이 없으면 아무것도 바꾸지 않는다(대기 중 매 프레임 알림 방지).
      if (state.projectiles.length === 0) return state;
      const updatedProjectiles = state.projectiles.map(proj => {
        const target = enemies.find(e => e.id === proj.targetId);
        if (!target) {
          if (!toRemoveIds.has(proj.id)) fizzled.push(proj);
          toRemoveIds.add(proj.id);
          return proj;
        }
        const dx = target.position.x - proj.current.x;
        const dy = target.position.y - proj.current.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 10) {
          hits.push({ proj, target });
          toRemoveIds.add(proj.id);
          return proj;
        }
        const move = proj.speed * dt;
        const ratio = Math.min(move / dist, 1);
        return {
          ...proj,
          current: {
            x: proj.current.x + dx * ratio,
            y: proj.current.y + dy * ratio,
          },
        };
      }).filter(p => !toRemoveIds.has(p.id));
      return { projectiles: updatedProjectiles };
    });

    // 충돌 처리는 setState 밖에서 실행
    hits.forEach(({ proj, target }) => this.projectileHit(proj, target));
    fizzled.forEach(proj => combatFx.impact({ ...proj.current }, proj.type,
      proj.damageClass === 'physical' ? 'physical' : 'special', { from: proj.from, scale: 0.45, plain: true }));
  }

  private projectileHit(proj: Projectile, enemy: Enemy) {
    combatFx.impact({ ...proj.current }, proj.type, proj.damageClass === 'physical' ? 'physical' : 'special', {
      from: proj.from,
      eff: getTypeEffectiveness(proj.type, enemy.types),
      aoeRadius: proj.isAOE ? proj.aoeRadius : undefined,
    });
    if (proj.isAOE && proj.aoeRadius) {
      this.applyAOEDamage(proj.current, proj.aoeRadius, proj);
    } else {
      this.applyDamage(proj, enemy);
    }
  }

  private applyAOEDamage(center: Position, radius: number, proj: Projectile) {
    const { enemies } = useGameStore.getState();
    const affected = enemies.filter(e => {
      const dx = e.position.x - center.x;
      const dy = e.position.y - center.y;
      return Math.sqrt(dx * dx + dy * dy) <= radius;
    });
    affected.forEach(e => this.applyDamage(proj, e));
  }

  private applyDamage(proj: Projectile, enemy: Enemy) {
    // [FIX-STALE-HP] 같은 프레임에 여러 투사체가 동일 적에 명중하면, hits 스냅샷의
    //   낡은 hp 기준으로 각자 newHp를 계산해 먼저 맞은 데미지가 덮어써졌음.
    //   최신 상태에서 재조회해 누적 피해가 정확히 반영되게 한다.
    const freshEnemy = useGameStore.getState().enemies.find(e => e.id === enemy.id);
    if (!freshEnemy) return; // 이미 처치/제거된 적
    enemy = freshEnemy;

    const { towers, updateTower } = useGameStore.getState();
    const eff = getTypeEffectiveness(proj.type, enemy.types);

    const attacker = proj.attackerId
      ? towers.find(t => t.id === proj.attackerId)
      : undefined;
    const held = attacker?.heldItem;
    const critChance = getCriticalChance(attacker?.ability) + heldCritBonus(held); // 초점렌즈
    const isCrit = rng() < critChance;
    // 테라스탈 반영 자속 배율. 명중 시점의 타워 상태(teraType)를 사용; 타워가 없으면 투사체에 실린 원래타입으로 폴백.
    const atkTypes = attacker?.types ?? proj.attackerTypes;
    const stab = stabMultiplier(atkTypes, attacker?.teraType, proj.type);

    const defense =
      proj.damageClass === 'physical' ? enemy.defense : enemy.specialDefense;
    let dmg = calculateDamage(
      proj.attackPower, defense, proj.damage, eff, isCrit, stab, singleDamageRandom()
    );

    // 지닌 도구 데미지 배율 (생명의구슬/달인의띠/힘의머리띠/박식안경)
    if (held) {
      dmg = Math.floor(dmg * heldDamageMultiplier(held, eff > 1, proj.damageClass));
    }

    if (proj.isAOE && attacker?.ability) {
      const aoeMultiplier = getAOEDamageMultiplier(attacker.ability);
      dmg = Math.floor(dmg * aoeMultiplier);
    }

    const newHp = Math.max(0, enemy.hp - dmg);
    useGameStore.getState().updateEnemy(enemy.id, { hp: newHp });
    combatFx.hit(enemy.id, enemy.position, proj.from, { crit: isCrit, eff, light: proj.isAOE && proj.targetId !== enemy.id });

    // 흡혈(drainPercent > ability.lifesteal, + 조개껍질방울) + 전투 통계를 한 번에 반영.
    // [STATS-FIX 2026-07-12] kills/damageDealt는 생성 시 0으로만 세팅되고 아무 데서도
    //   증가하지 않아 포켓몬 관리 패널에 항상 0으로 표시되던 버그 — 여기서 집계한다.
    //   같은 프레임 다중 명중의 낡은 스냅샷 문제를 피하려고 최신 상태를 재조회(흡혈도 동일 수혜).
    if (attacker) {
      const freshAtk = useGameStore.getState().towers.find(t => t.id === attacker.id);
      if (freshAtk) {
        const updates: Partial<typeof freshAtk> = {
          damageDealt: (freshAtk.damageDealt ?? 0) + dmg,
        };
        if (!freshAtk.isFainted) {
          const drainRatio = (proj.effect.drainPercent
            ?? (freshAtk.ability?.effect === 'lifesteal' ? (freshAtk.ability.value ?? 0) : 0))
            + heldLifesteal(freshAtk.heldItem);
          if (drainRatio > 0) {
            updates.currentHp = Math.min(freshAtk.maxHp, freshAtk.currentHp + Math.floor(dmg * drainRatio));
          }
        }
        // 킬 귀속: 이 명중이 막타면 +1 (killEnemy가 removeEnemy를 동기 실행하므로 중복 귀속 없음)
        if (newHp <= 0 && !this.killedEnemyIds.has(enemy.id)) {
          updates.kills = (freshAtk.kills ?? 0) + 1;
        }
        updateTower(attacker.id, updates);
      }
    }

    combatFx.number({ x: enemy.position.x, y: enemy.position.y - (enemy.isBoss ? 40 : 26) }, String(dmg),
      { color: damageNumberColor(isCrit, eff), size: isCrit ? 22 : eff >= 2 ? 18 : 16, key: enemy.id });

    // 상태이상 부여 — 확률 굴림은 예전과 같은 자리·같은 횟수(난수열 불변), 적용 규칙만 inflictStatus 가 정한다.
    if (proj.effect.statusInflict && proj.effect.statusChance != null) {
      if (rng() * 100 < proj.effect.statusChance) {
        this.inflictStatus(enemy.id, proj.effect.statusInflict);
      }
    }

    if (newHp <= 0) {
      if (isCrit && enemy.isBoss && !this.killedEnemyIds.has(enemy.id) && !multiplayerService.getCurrentRoomId()) achievementService.onCritBossKill();
      this.killEnemy(enemy.id, proj.from);
    }
  }

  /**
   * 적에게 상태이상을 건다. [FIX-STATUS]
   *
   * 예전 문제(전부 실제 동작이었다):
   *   · 명중할 때마다 지속시간을 새로 덮어썼다 → 얼음 기술 타워가 여럿이면 보스도 거의 내내 멈춰 있었다.
   *   · 화상·혼란은 걸리기만 하고 효과가 없었다(지속 피해는 독 하나뿐이었다).
   * 지금 규칙:
   *   · 이미 상태이상이 걸린 적에게는 새로 걸리지 않는다(갱신·교체 없음 — 풀린 뒤에 다시 걸 수 있다).
   *   · 빙결·잠듦(행동불가)은 풀린 뒤 같은 시간만큼 다시 걸리지 않고, 보스에게는 절반만 간다.
   *   · 화상 = 독과 같은 지속 피해 + 적 공격력 절반(enemyAttackTower) / 혼란 = 타워를 공격하지 못함(updateEnemies).
   *   · 마비(이동 절반)·독은 그대로.
   */
  private inflictStatus(enemyId: string, type: StatusEffectType) {
    const { enemies, updateEnemy } = useGameStore.getState();
    const enemy = enemies.find(e => e.id === enemyId);
    if (!enemy || enemy.statusEffect) return;
    const cc = isCrowdControl(type);
    if (cc && (enemy.ccImmune ?? 0) > 0) return;
    updateEnemy(enemyId, {
      statusEffect: {
        type,
        duration: cc ? crowdControlSeconds(enemy) : STATUS_SECONDS_TD,
        tickDamage: type === 'poison' || type === 'burn' ? DOT_PER_SECOND_TD : undefined,
      },
    });
  }

  // [수정] 중복 보상 방지: killedEnemyIds로 이미 처리된 적 추적
  // [수정 5] 업적 체크 시 pendingStats의 미저장 값도 포함하여 올바른 누적치로 체크
  private killEnemy(id: string, hitFrom?: Position) {
    if (this.killedEnemyIds.has(id)) return;
    this.killedEnemyIds.add(id);

    const { enemies, removeEnemy, addMoney, addXpToTower } = useGameStore.getState();
    const enemy = enemies.find(e => e.id === id);
    if (!enemy) return;

    const reward = enemy.reward ?? 10;
    addMoney(reward);
    // 연출: 엔진은 이 프레임에 적을 지우므로, 마지막 모습(흰 섬광 → 밀려나며 사라짐 → 연기)은 연출 캔버스가 그린다.
    //   스프라이트 원본은 왼쪽을 본다 → 오른쪽으로 걷던 적은 뒤집어서.
    combatFx.corpse(enemy.sprite, { ...enemy.position }, hitFrom, {
      boss: enemy.isBoss, flip: combatFx.facing(id) === 1, lift: combatFx.lift(id),
    });
    if (enemy.isBoss) combatFx.shake(6, undefined, true);
    combatFx.forget(id);
    removeEnemy(id);
    useGameStore.setState(state => ({ combo: state.combo + 1 }));

    // [BUG-1 FIX] isFainted 타워는 XP 지급 제외(쓰러진 상태 레벨업 방지).
    // 알바 포켓몬(숍·콘테스트 홀)도 근무 중이라 경험치를 받지 않는다.
    // 시뮬 밸런스 실험 오버라이드(xpPerKill/xpSplit) — 프로덕션은 미설정 = 10/50 유지.
    const baseXp = BALANCE_OVERRIDES.xpPerKill ?? 10;
    const xpAmount = enemy.isBoss ? baseXp * 5 : baseXp;
    const curMap = useGameStore.getState().currentMap;
    const recipients = useGameStore.getState().towers
      .filter(t => !t.isFainted && !this.isOnWorkTile(t, curMap));
    const each = BALANCE_OVERRIDES.xpSplit && recipients.length > 0
      ? Math.max(1, Math.round(xpAmount / recipients.length))
      : xpAmount;
    recipients.forEach(t => {
      addXpToTower(t.id, each);
    });

    // [수정 5] pendingStats 증가
    this.pendingStats.enemiesKilled++;
    this.pendingStats.totalMoneyEarned += reward;
    if (enemy.isBoss) this.pendingStats.bossesDefeated++;
    this.flushStats();

    // [A2-FIX] pendingStats flush 딜레이(500ms)로 인해 localStorage가 stale일 수 있음.
    //   저장값 + 미flush 누적값 합산 → 정확한 현재 처치 수를 onKill에 직접 전달.
    const savedStats = saveService.load().stats;
    const accumulatedKills = savedStats.enemiesKilled + this.pendingStats.enemiesKilled;
    const accumulatedBosses = savedStats.bossesDefeated + this.pendingStats.bossesDefeated;
    achievementService.onKill(enemy.name, enemy.isBoss, accumulatedKills, accumulatedBosses);
    // [FIX-6] setTimeout 5초 딜레이 클리어 제거 — checkWaveComplete.finally에서
    // killedEnemyIds.clear()가 일괄 처리하므로 개별 setTimeout 불필요 (타이밍 중복 방지)
  }

  // [수정] checkWaveComplete: isCompletingWave 플래그로 중복 실행 방지
  // [수정] 멀티플레이에서 isPaused: true 설정 안 함 (BattlePhaseUI가 페이즈 전환 담당)
  // [FIX] 보스뿐 아니라 일반 적의 async 스폰도 완료될 때까지 웨이브 종료 방지
  private async checkWaveComplete() {
    const { enemies, isWaveActive, isSpawning, lives } = useGameStore.getState();

    // [FIX] hasPendingSpawns: 보스 + 일반 적의 async 스폰 모두 체크
    const waveSystem = WaveSystem.getInstance();
    if (!isWaveActive || isSpawning || enemies.length !== 0 || waveSystem.hasPendingSpawns) return;
    if (this.isCompletingWave) return;

    // [FIX-3] 멀티플레이에서 라이프가 0이 된 경우(탈락 상태) 웨이브 완료 처리 방지
    // GameLayout의 defeatedRef 구독이 처리하기 전에 markWaveCompleted가 호출되는
    // 레이스 컨디션을 방지. 탈락자가 아직 살아있는 것으로 카운트되면 안 됨.
    const multiRoomId = multiplayerService.getCurrentRoomId();
    if (multiRoomId && lives <= 0) return;

    this.isCompletingWave = true;

    try {
      const { healAllTowers, setWaveEndItemPick, towers, wave, gameTime, currentMap, lives: currentLives, difficulty, money, combo } =
        useGameStore.getState();

      const isMultiplayer = !!multiRoomId; // 위에서 선언한 multiRoomId 재사용

      // 웨이브 종료 처리
      // 멀티플레이: isPaused 설정 안 함 (BattlePhaseUI가 카운트다운 관리)
      // 싱글플레이: isPaused: true로 설정
      useGameStore.setState({
        isWaveActive: false,
        combo: 0,
        isPaused: !isMultiplayer,
      });

      healAllTowers();

      if (!isMultiplayer) {
        useGameStore.setState(s => ({ runLog: { ...s.runLog, mono: nextMono(s.runLog.mono, s.towers) } }));
      }

      // [알바] 프렌들리숍·콘테스트 홀에 올라간 타워의 누적 근무 웨이브 +1 → 상점 등급/레어도 부스트 해금
      //   (멀티플레이는 알바 시스템 자체가 없어 isOnWorkTile이 항상 false)
      for (const tw of towers) {
        if (this.isOnWorkTile(tw, currentMap)) {
          const nextWaves = (tw.shopWavesHeld ?? 0) + 1;
          useGameStore.getState().updateTower(tw.id, { shopWavesHeld: nextWaves });

          // 회수 프롬프트는 5·10·15웨이브에서만. 15(최고 등급)부터는 잠금이 풀려
          // 웨이브 사이에 언제든 직접 뺄 수 있으므로 더 물어볼 필요가 없다.
          if (nextWaves % 5 === 0 && nextWaves <= WORK_FREE_WITHDRAW_WAVES) {
            const fac = facilityTilesOfMap(currentMap);
            const tx = Math.floor(tw.position.x / 64);
            const ty = Math.floor(tw.position.y / 64);
            const isClerk = fac.shopTiles.some(s => s.x === tx && s.y === ty);

            useGameStore.getState().addClerkOrScoutPrompt({
              towerId: tw.id,
              waves: nextWaves,
              pokemonName: tw.displayName,
              facilityKey: isClerk ? 'shop' : 'contest'
            });
          }
        }
      }

      const itemChoices = this.buildWaveEndItems(towers, wave);
      setWaveEndItemPick(itemChoices);

      // [지갑][경제] 웨이브 클리어 코인 — 싱글 전용, 도달 웨이브 비례(져도 도달분 적립).
      //   (미니 포켓 시절부터 같은 액수. 모드는 지웠고 재화는 WalletService로 옮겼다.)
      if (!isMultiplayer) {
        walletService.grantRewards({ coins: 4 + Math.floor(wave / 6) });
      }

      // 업적은 클리어 처리보다 먼저 본다 — 마지막 웨이브는 아래에서 바로 끝나, 50웨이브 업적(스피드런·무결점)에 닿지 못했다.
      if (!isMultiplayer) {
        this.checkWaveAchievements({ wave, lives: currentLives, initialLives: INITIAL_LIVES_SINGLE, gameTime, difficulty, towers, money, combo, run: useGameStore.getState().runLog });
        if (useGameStore.getState().storyChapterNumber === null) {
          const prev = achievementService.recordMapWave(currentMap, wave);
          cosmeticsService.earnWaveTitle(wave);
          useGameStore.setState(s => (s.runLog.prevBest === null ? { runLog: { ...s.runLog, prevBest: prev } } : {}));
        }
      }

      // 웨이브 클리어 (싱글플레이 전용)
      // 멀티플레이는 PvP 모드라 "50웨이브 클리어" 개념 자체가 없다.
      // 스토리 모드: storyTotalWaves 기준 / 일반 모드: 50웨이브
      const { storyTotalWaves, storyChapterNumber } = useGameStore.getState();
      const clearWave = storyTotalWaves ?? 50;
      const isStoryClear = !isMultiplayer && storyChapterNumber !== null && wave === clearWave;
      const isNormalClear = !isMultiplayer && storyChapterNumber === null && wave === 50;

      if (isStoryClear || isNormalClear) {
        useGameStore.setState({
          wave50Clear: !isStoryClear,  // 일반 모드만 wave50Clear
          storyClear: isStoryClear,    // 스토리 모드 클리어
        });
        // [지갑][경제] 클리어 보너스 — 싱글 완주는 큰 보상. 일반/스토리 공통.
        walletService.grantRewards({ coins: 350, starShards: 50 });
        // [전당등록] 싱글 플레이(일반 모드) 결과만 전당/리더보드에 반영.
        // 스토리 모드 클리어는 전당등록 대상이 아니다.
        if (isNormalClear) {
          // [OFFLINE-FIX] 로컬 업적/보상을 Firestore 쓰기보다 '먼저' 확정한다.
          //   예전엔 addHallOfFameEntry/updateLeaderboard await 뒤에 있어, 쿼터 초과로 그 쓰기가
          //   throw하면 catch가 삼켜 wave50 업적과 별조각 보상이 통째로 유실됐음.
          saveService.updateAchievement('wave50', 50);
          try {
            const map = getMapById(currentMap);
            const pokemonUsed = towers.map(t => t.displayName);
            await this.withTimeout(databaseService.addHallOfFameEntry(
              currentMap,
              map?.name || 'Unknown Map',
              wave,
              pokemonUsed,
              gameTime
            ));
            await this.withTimeout(databaseService.updateLeaderboard(currentMap, gameTime, wave));
          } catch (err) {
            console.error('Failed to save Wave 50 clear data:', err);
          }
        }
        return;
      }

      if (!isMultiplayer) {
        // [FREE-TIER] 리더보드 업데이트: 매 웨이브가 아닌 5웨이브마다 1회만 업데이트.
        // 50웨이브 완주 시 50회 → 10회로 Firestore 쓰기 80% 절감.
        if (wave % 5 === 0) {
          try {
            await this.withTimeout(databaseService.updateLeaderboard(currentMap, undefined, wave));
          } catch (err) {
            // 진행은 막지 않는다(오프라인·쿼터·타임아웃). 다만 삼키지 않고 남긴다. [FIX-LB-LOG]
            console.warn('[GameManager] 리더보드 기록 실패(웨이브 정산):', err);
          }
        }
      }
    } finally {
      this.isCompletingWave = false;
      // 다음 웨이브를 위해 killedEnemyIds 초기화
      this.killedEnemyIds.clear();
    }
  }

  private buildWaveEndItems(towers: GamePokemon[], _wave: number) {
    const { hasMegaEvolution: _hasMega, hasGigantamax: _hasGiga } = { hasMegaEvolution, hasGigantamax };
    const itemChoices = [
      {
        id: 'rare_candy',
        name: 'waveEnd.candyName',
        type: 'candy' as const,
        cost: 0,
        effect: 'waveEnd.candyDesc',
      },
      {
        id: 'revive_shard',
        name: 'waveEnd.reviveName',
        type: 'revive' as const,
        cost: 0,
        effect: 'waveEnd.reviveDesc',
      },
    ];

    // 스토리 모드에서는 메가스톤 / 다이버섯 미등장
    const isStoryMode = useGameStore.getState().storyChapterNumber !== null;
    if (isStoryMode) return itemChoices;

    const megaEligible = towers.filter(t => hasMegaEvolution(t.pokemonId));
    if (megaEligible.length > 0 && rng() < 0.1 * megaEligible.length) {
      const randomPokemon = megaEligible[Math.floor(rng() * megaEligible.length)];
      const megaData = MEGA_EVOLUTIONS.find(m => m.from === randomPokemon.pokemonId);
      if (megaData) {
        itemChoices.push({
          id: `mega_stone_${megaData.item}`,
          // 다른 보상 아이템과 같이 번역 키를 담는다 — 포켓몬 이름은 파라미터로 넘긴다.
          name: 'waveEnd.megaStoneName',
          type: 'mega-stone' as any,
          cost: 0,
          effect: 'waveEnd.megaStoneEffect',
          i18nParams: { name: randomPokemon.displayName },
          targetPokemonId: randomPokemon.pokemonId,
        } as any);
      }
    }

    const gigaEligible = towers.filter(t => hasGigantamax(t.pokemonId));
    if (gigaEligible.length > 0 && rng() < 0.1 * gigaEligible.length) {
      const randomPokemon = gigaEligible[Math.floor(rng() * gigaEligible.length)];
      const gigaData = GIGANTAMAX_FORMS.find(g => g.from === randomPokemon.pokemonId);
      if (gigaData) {
        itemChoices.push({
          id: `max_mushroom_${randomPokemon.pokemonId}`,
          name: 'waveEnd.maxMushroomName',
          type: 'max-mushroom' as any,
          cost: 0,
          effect: 'waveEnd.maxMushroomEffect',
          i18nParams: { name: randomPokemon.displayName },
          targetPokemonId: randomPokemon.pokemonId,
        } as any);
      }
    }

    return itemChoices;
  }
}