// src/components/multiplayer/TFTBattleArena.tsx
// 6x6 TFT 스타일 배틀 — V5 결정론 재설계 + V7 사람 매치 완주 보장 + V8 타이머 안정화
// ──────────────────────────────────────────────────────────────────

import React, { useState, useEffect, useLayoutEffect, useRef, useCallback, useMemo } from 'react';
import styled, { keyframes } from 'styled-components';
import { Emoji } from '../shared/Emoji';
import { TypeBadge } from '../shared/TypeBadge';
import { LiveSprite, headGap } from '../shared/LiveSprite';
import { multiplayerService } from '../../services/MultiplayerService';
import { TowerDetail, PvPBattleResult } from '../../types/multiplayer';
import { calculateActiveSynergies } from '../../utils/synergyManager';
import { lMedia } from '../../utils/responsive.utils';
import { GamePokemon, Synergy } from '../../types/game';
import { useGameStore } from '../../store/gameStore';
import { useTranslation } from '../../i18n';
import { useLocalNames } from '../../hooks/useLocalNames';
import { C, FONT, SP, SCALE, ICON } from '../../styles/tokens';
import { win, winThin, btn, pixelText, pixelBold, focusRing } from '../../styles/pixel';
// [SIM-EXTRACT] 전투 순수 로직은 src/game/arenaSim.ts로 이동 — 밸런스 시뮬 하네스와 공유.
//   여기서는 렌더링/타이머/네트워크 오케스트레이션만 담당한다.
import {
  COLS, ROWS, CELL, TICK_MS, FPS,
  mulberry32, Unit, FloatTxt, L_POS, R_POS,
  buildUnits, simulateTick, arenaWinner, sortTeamDeterministic, ArenaAttackEvent,
} from '../../game/arenaSim';
import { PixelSurface } from '../../game/render/pixel';
import { paintArenaFloor } from '../../game/render/arenaFloor';
import { CombatFx, LUNGE_WINDUP_MS, LUNGE_HIT_MS, CHARGE_MS } from '../../game/combatFx';

const PREP_TIME = 30;
const REVEAL_TIME = 5;

const MAX_CATCHUP_TICKS = FPS * 10;
/** 따라잡기(탭 복귀 등)로 몰아 돈 틱 중 연출할 최근 틱 수 — 그보다 오래된 공격은 건너뛴다. */
const FX_RECENT_TICKS = 8;
/** 특수기 투사체가 날아가는 시간(ms) — 기 모으기(CHARGE_MS) 뒤에 떠난다. */
const SPECIAL_FLIGHT_MS = 110;
/** 공격이 닿는 시점(틱 기준 ms) — 물리 = 찌르기 정점, 특수 = 기 모으기 + 비행. 숫자·피격을 여기에 맞춘다. */
const HIT_MS_PHYSICAL = LUNGE_HIT_MS;
const HIT_MS_SPECIAL = CHARGE_MS + SPECIAL_FLIGHT_MS;
/** 쓰러진 유닛이 흐려지기 시작하는 시점 — 가장 늦은 명중(특수 220ms) 바로 뒤. 판정은 틱에서 이미 났지만 맞기도 전에 흐려지지 않게. */
const FAINT_FADE_DELAY_MS = 230;
/** 승패 덮개가 뜨기 시작하는 시점 — 마지막 일격의 섬광(~360ms)·흐려짐(~410ms)·연기가 보인 뒤. */
const DONE_OVERLAY_DELAY_MS = 650;
/** 화면용 플로트 — 급소는 이모지 접두 대신 크기로 구분한다(시뮬의 텍스트는 그대로 두고 화면에서만 바꾼다). */
type FloatView = FloatTxt & { crit: boolean };
const unitPx = (u: { x: number; y: number }) => ({ x: u.x * CELL + CELL / 2, y: u.y * CELL + CELL / 2 });

const floatUp = keyframes`0%{opacity:0;transform:translateX(-50%) translateY(10px);}20%{opacity:1;transform:translateX(-50%) translateY(0);}100%{opacity:0;transform:translateX(-50%) translateY(-50px);}`;
const doneIn = keyframes`from{opacity:0;}to{opacity:1;}`;
const revealPulse = keyframes`0%,100%{opacity:0.8;transform:scale(0.95);}50%{opacity:1;transform:scale(1.05);}`;

export interface TFTBattleResult {
  winner: 'player1' | 'player2';
  player1Remaining: number;
  player2Remaining: number;
}

export interface TFTBattleArenaProps {
  roomId?: string;
  myUserId?: string;
  opponentId?: string;
  myTeam: TowerDetail[];
  opponentTeam: TowerDetail[];
  opponentName: string;
  myPosition: 'L' | 'R';
  phase: 'prep' | 'battle' | 'result';
  battleResult?: PvPBattleResult | null;
  battleSeed?: number | null;
  battleStartTime?: number | null;
  onBattleComplete?: (result: TFTBattleResult) => void;
}

export const TFTBattleArena: React.FC<TFTBattleArenaProps> = ({
  roomId, myUserId, opponentId, myTeam, opponentTeam, opponentName,
  myPosition, phase, battleSeed, battleStartTime, battleResult: battleResultProp, onBattleComplete,
}) => {
  const { t } = useTranslation();
  const localNames = useLocalNames([...myTeam, ...opponentTeam].map(d => d.pokemonId));
  const startTime = battleStartTime;
  /** 「준비 완료」를 누른 시각 — 남은 준비 시간을 건너뛴다(AI 대전만. 사람끼리는 두 화면의 시계가 같아야 한다). */
  const readyAtRef = useRef<number | null>(null);
  
  const [units, setUnits] = useState<Unit[]>([]);
  const [floats, setFloats] = useState<FloatView[]>([]);
  const [battleState, setBattleState] = useState<'idle' | 'reveal' | 'fighting' | 'done'>('idle');
  const [winnerText, setWinnerText] = useState<string | null>(null);
  const [selectedBenchId, setSelectedBenchId] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [countdown, setCountdown] = useState(PREP_TIME);

  const simUnitsRef = useRef<Unit[]>([]);
  const rngRef = useRef<() => number>(() => Math.random());
  const simTickRef = useRef<number>(0);
  const revealStartedRef = useRef(false);
  const battleStartAtRef = useRef<number | null>(null);

  const loopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // ── 전투 연출(순수 시각) — 공격 모션·투사체·피격. 결정론 시뮬과 무관하게 화면에서만 돈다.
  const fxRef = useRef<CombatFx>(null as unknown as CombatFx);
  if (!fxRef.current) fxRef.current = new CombatFx(); // 렌더마다 새로 만들지 않는다
  const fxCanvasRef = useRef<HTMLCanvasElement>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const bodyRefs = useRef(new Map<string, HTMLDivElement>());
  // ref 콜백은 유닛마다 하나를 만들어 계속 쓴다 — 렌더마다 새 함수를 주면 React 가 틱(초당 30번)마다
  // 모든 유닛의 ref 를 뗐다 다시 붙인다.
  const bodyRefCbs = useRef(new Map<string, (el: HTMLDivElement | null) => void>());
  const setBodyRef = useCallback((id: string) => {
    let cb = bodyRefCbs.current.get(id);
    if (!cb) {
      cb = (el: HTMLDivElement | null) => { if (el) bodyRefs.current.set(id, el); else bodyRefs.current.delete(id); };
      bodyRefCbs.current.set(id, cb);
    }
    return cb;
  }, []);
  /** 연출 루프가 읽는 값(루프는 한 번만 걸리므로 ref 로 넘긴다). */
  const fightingRef = useRef(false);
  const fxResetRef = useRef(false);
  /** 지연 플로트 타이머 — 전투가 다시 깔리면 취소한다(앞 전투의 숫자가 새 전투에 뜨지 않게). */
  const floatTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  const later = useCallback((ms: number, fn: () => void) => {
    const id = setTimeout(() => { floatTimersRef.current.delete(id); fn(); }, ms);
    floatTimersRef.current.add(id);
  }, []);
  useEffect(() => () => { floatTimersRef.current.forEach(clearTimeout); floatTimersRef.current.clear(); }, []);
  const floatIdRef = useRef(0);
  const initRef = useRef<{ my: string; op: string }>({ my: '', op: '' });
  const resultReportedRef = useRef(false);
  const hasSubmittedRef = useRef(false);

  // [FIX-SCALE] 보드 스케일 — CenterArea 크기에 맞게 동적으로 계산
  const centerRef = useRef<HTMLDivElement>(null);
  const [boardScale, setBoardScale] = useState(1);
  const boardScaleRef = useRef(boardScale); boardScaleRef.current = boardScale;
  const floorRef = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { if (floorRef.current) paintArenaFloor(floorRef.current, myPosition === 'L'); }, [myPosition]);

  // [FIX-JITTER-1] onBattleComplete을 ref로 관리 — 부모 리렌더마다 새 함수 참조가 들어와도
  // fighting useEffect의 dependency로 쓰이지 않으므로 setInterval이 재시작되지 않음
  const onBattleCompleteRef = useRef(onBattleComplete);
  useEffect(() => { onBattleCompleteRef.current = onBattleComplete; }, [onBattleComplete]);

  // [FIX-SCALE] CenterArea 크기 변화 감지 → boardScale 업데이트
  useLayoutEffect(() => {
    const el = centerRef.current;
    if (!el) return;
    const BOARD_SIZE = COLS * CELL; // 528
    const update = () => {
      const W = el.clientWidth;
      const H = el.clientHeight;
      const scale = Math.min(W / BOARD_SIZE, H / BOARD_SIZE, 1.5); // 큰 화면에서는 1.5배까지 키운다
      setBoardScale(scale > 0 ? scale : 1);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [remotePlacements, setRemotePlacements] = useState<Map<string, { id: string, x: number, y: number }[]>>(new Map());

  useEffect(() => {
    if (!roomId) return;
    const unsub = multiplayerService.onAllTFTPlacementsUpdate(roomId, (pm) => {
      setRemotePlacements(pm);
    });
    return unsub;
  }, [roomId]);

  const myCols = myPosition === 'L' ? [0, 1] : [4, 5];
  const barShift = stackBars(units);

  const benchUnits = units.filter(u => u.team === 'my' && u.x === -1 && !u.fainted);

  // [FIX] 시너지 계산 대상 = 실제로 싸우는 유닛과 정확히 동일해야 한다.
  //   buildUnits는 sortTeamDeterministic(team).slice(0,6)을 isFainted:false로 되살려 풀팀 전투하는데,
  //   여기선 기절 유닛을 빼고 slice도 안 해서 어긋났다 →
  //     · 웨이브에서 2마리 기절 = 6마리로 싸우는데 시너지는 4마리분
  //     · 보드에 7마리 이상 = 6마리만 싸우는데 시너지는 전원분
  const fightingUnits = (team: TowerDetail[]) =>
    sortTeamDeterministic(team).slice(0, 6)
      .map(t => ({ ...t, isFainted: false })) as unknown as GamePokemon[];

  const mySynergies = useMemo(() => calculateActiveSynergies(fightingUnits(myTeam)), [myTeam]);
  const oppSynergies = useMemo(() => calculateActiveSynergies(fightingUnits(opponentTeam)), [opponentTeam]);

  useEffect(() => {
    if (phase !== 'result') {
      const current = useGameStore.getState().activeSynergies;
      const sig = (s: Synergy[]) => s.map(x => `${x.id}:${x.count}`).join('|');
      const currentSig = sig(current);
      const newSig = sig(mySynergies);
      if (currentSig !== newSig) {
        useGameStore.setState({ activeSynergies: mySynergies });
      }
    }
  }, [mySynergies, phase]);

  const myTeamSig = useMemo(
    () => (myTeam || []).map(t => `${t.pokemonId}:${t.level}:${t.currentHp}:${t.isFainted ? 1 : 0}`).join(','),
    [myTeam]
  );
  const oppTeamSig = useMemo(
    () => (opponentTeam || []).map(t => `${t.pokemonId}:${t.level}:${t.currentHp}:${t.isFainted ? 1 : 0}`).join(','),
    [opponentTeam]
  );

  useEffect(() => {
    if (myTeam.length === 0 && opponentTeam.length === 0) return;
    if (initRef.current.my === myTeamSig && initRef.current.op === oppTeamSig && units.length > 0) return;

    initRef.current = { my: myTeamSig, op: oppTeamSig };
    resultReportedRef.current = false;
    hasSubmittedRef.current = false;
    // RNG는 fighting 진입 시점에 초기화 — buildUnits에서 소비하지 않음
    rngRef.current = () => 0.5;
    const initialUnits = buildUnits(myTeam, opponentTeam, mySynergies, oppSynergies);
    revealStartedRef.current = false;
    readyAtRef.current = null;
    simUnitsRef.current = initialUnits;
    setUnits(initialUnits);
    setBattleState('idle');
    setWinnerText(null);
    floatTimersRef.current.forEach(clearTimeout);
    floatTimersRef.current.clear();
    setFloats([]);
    setDragId(null);
    setSelectedBenchId(null);
    fxRef.current.clear();
    fxResetRef.current = true;
  }, [myTeamSig, oppTeamSig, myPosition, battleSeed]);

  useEffect(() => {
    if (phase !== 'prep' || battleState !== 'idle') return;
    const updateTime = () => {
      if (!startTime) {
        setCountdown(PREP_TIME);
        return;
      }
      const now = Date.now() + multiplayerService.getServerTimeOffset();
      const elapsed = Math.floor((now - startTime) / 1000);
      // [T3] clamp: 0 ≤ remaining ≤ PREP_TIME (clock skew 방어)
      const remaining = Math.max(0, Math.min(PREP_TIME, PREP_TIME - elapsed));
      setCountdown(prev => prev !== remaining ? remaining : prev);
      if (remaining <= 0) {
        autoPlaceRemainingUnits();
        setBattleState('reveal');
      }
    };
    updateTime();
    const timer = setInterval(updateTime, 500);
    return () => clearInterval(timer);
  }, [phase, battleState, startTime]);

  const autoPlaceRemainingUnits = useCallback(() => {
    setUnits(prev => {
      const next = [...prev];
      const defaults = myPosition === 'L' ? L_POS : R_POS;
      const unplaced = next.filter(u => u.team === 'my' && u.x === -1 && !u.fainted);
      if (unplaced.length === 0) return prev;
      const usedPositions = new Set(
        next.filter(u => u.team === 'my' && u.x >= 0).map(u => `${Math.round(u.x)},${Math.round(u.y)}`)
      );
      let defaultIdx = 0;
      for (const unit of unplaced) {
        while (defaultIdx < defaults.length) {
          const pos = defaults[defaultIdx];
          if (!usedPositions.has(`${pos.x},${pos.y}`)) {
            unit.x = pos.x; unit.y = pos.y;
            usedPositions.add(`${pos.x},${pos.y}`);
            break;
          }
          defaultIdx++;
        }
        if (unit.x === -1) {
          outer: for (let col of myCols) {
            for (let row = 0; row < ROWS; row++) {
              if (!usedPositions.has(`${col},${row}`)) {
                unit.x = col; unit.y = row;
                usedPositions.add(`${col},${row}`);
                break outer;
              }
            }
          }
        }
      }
      simUnitsRef.current = next;
      return next;
    });
  }, [myPosition, myCols]);

  useEffect(() => {
    if (battleState === 'reveal' && roomId && myUserId && !hasSubmittedRef.current) {
      const myPlacements = units
        .filter(u => u.team === 'my' && u.x >= 0)
        .map(u => ({ id: u.id, x: u.x, y: u.y }));
      if (myPlacements.length > 0) {
        hasSubmittedRef.current = true;
        multiplayerService.submitTFTPlacements(roomId, myUserId, myPlacements).catch(console.error);
      }
    }
  }, [battleState, units, roomId, myUserId]);

  const isOpponentAI = opponentId?.startsWith('ai_');
  const oppPlacements = opponentId ? remotePlacements.get(opponentId) : null;
  const isOpponentReady = isOpponentAI || (oppPlacements && oppPlacements.length > 0);

  // oppPlacements를 ref로 유지 — reveal effect dependency에서 제거해 timer 재시작 방지
  const oppPlacementsRef = useRef(oppPlacements);
  useEffect(() => { oppPlacementsRef.current = oppPlacements; }, [oppPlacements]);

  useEffect(() => {
    if (battleState !== 'reveal') return;

    // AI 상대: 즉시 준비완료. 사람 상대: Firebase 배치 수신 대기
    if (!isOpponentReady) {
      setCountdown(REVEAL_TIME);
      return;
    }

    // 이미 타이머 동작 중이면 중복 실행 방지
    if (revealStartedRef.current) return;
    revealStartedRef.current = true;

    // [DET] reveal 기준시각 = battleStartTime(서버) + PREP_TIME*1000
    const revealBase = readyAtRef.current ?? (battleStartTime
      ? battleStartTime + PREP_TIME * 1000
      : Date.now() + multiplayerService.getServerTimeOffset());

    const startFighting = () => {
      // [DET] RNG: fighting 진입 시점에 단 한 번 초기화
      const seed = battleSeed ?? 42424242;
      rngRef.current = mulberry32(seed);
      simTickRef.current = 0;

      // [DET] fighting 기준시각 고정 (서버 시각 기반 — 양측 tick 일치)
      battleStartAtRef.current = revealBase + REVEAL_TIME * 1000;

      // [DET] 배치 확정: oppPlacementsRef.current로 최신값 참조 (dependency 없음)
      const latestOppPlacements = oppPlacementsRef.current;
      const oppDefaults = myPosition === 'L' ? R_POS : L_POS;
      // [FIX] 수신 배치를 **배열 인덱스가 아니라 id로** 매칭한다. 전송 측은 x>=0인 유닛만
      //   보내므로(submitTFTPlacements), 상대가 한 마리라도 벤치에 남기면 배열이 밀려
      //   엉뚱한 유닛 위치가 적용되고 → 양측 보드가 갈려 desync가 된다.
      //   (지금은 프렙 종료 시 autoPlaceRemainingUnits가 6마리를 다 채워 우연히 맞았을 뿐이다.
      //    시뮬 측정: 상대 배치가 어긋나면 80판 중 77판에서 양측 승자가 불일치.)
      //   전송 측 id는 자기 기준 'my-N' → 수신 측의 'op-N'과 같은 N을 가리킨다.
      const oppByIndex = new Map<number, { x: number; y: number }>();
      for (const p of latestOppPlacements ?? []) {
        const n = parseInt(String(p.id ?? '').split('-')[1]);
        if (Number.isFinite(n)) oppByIndex.set(n, { x: p.x, y: p.y });
      }
      setUnits(currentUnits => {
        const finalized = currentUnits.map(u => {
          if (u.team === 'opp') {
            const idx = parseInt(u.id.split('-')[1]);
            const recv = oppByIndex.get(idx);
            // [AI-V2] AI도 진형을 낸다(AIPlayer.submitFormation) — 받았으면 사람 상대와 똑같이 쓴다.
            if (recv) {
              return { ...u, x: recv.x, y: recv.y };
            }
            // 배치 미수신(구버전 AI·늦은 제출): 기본 위치
            const pos = oppDefaults[idx] ?? { x: myPosition === 'L' ? 4 + (idx % 2) : idx % 2, y: idx };
            return { ...u, x: pos.x, y: pos.y };
          }
          return u;
        });
        simUnitsRef.current = finalized;
        return finalized;
      });

      setBattleState('fighting');
    };

    let timerId: ReturnType<typeof setInterval> | null = null;

    const updateReveal = () => {
      const now = Date.now() + multiplayerService.getServerTimeOffset();
      const elapsed = Math.floor((now - revealBase) / 1000);
      // [T3] clamp: 0 ≤ remaining ≤ REVEAL_TIME (clock skew 방어)
      const remaining = Math.max(0, Math.min(REVEAL_TIME, REVEAL_TIME - elapsed));
      setCountdown(remaining);
      if (remaining <= 0) {
        if (timerId) { clearInterval(timerId); timerId = null; }
        startFighting();
      }
    };

    updateReveal();
    timerId = setInterval(updateReveal, 250);
    return () => { if (timerId) clearInterval(timerId); };
    // oppPlacements를 dependency에서 제거 → ref로 최신값 읽음 (timer 재시작 방지)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleState, isOpponentReady, battleStartTime, battleSeed, isOpponentAI, myPosition]);

  // [T2] phase === 'battle' 분기 삭제 — BattlePhaseUI가 arenaPhase='prep'|'result'만 전달하므로
  //   이 useEffect는 절대 실행되지 않는 dead code였음.

  useEffect(() => {
    if (!battleResultProp) return;
    if (loopRef.current) { clearInterval(loopRef.current); loopRef.current = null; }
    if (battleState !== 'done') {
      // [T7] 서버 결과 기반 winnerText 동기화 — done 오버레이에 정확한 텍스트 표시
      const myUserIdSafe = myUserId ?? '';
      const myWon = battleResultProp.winnerId === myUserIdSafe;
      setWinnerText(myWon ? t('battle.winMsg') : t('battle.loseMsg', { name: opponentName }));
      setBattleState('done');
    }
  }, [battleResultProp, battleState, myUserId, opponentName, t]);

  useEffect(() => {
    if (battleState !== 'fighting') return;
    const tick = () => {
      const now = Date.now() + multiplayerService.getServerTimeOffset();
      const delta = Math.max(0, now - (battleStartAtRef.current ?? now));
      const targetTick = Math.floor(delta / TICK_MS);
      const simTick = simTickRef.current;
      let ticksToRun = Math.min(targetTick - simTick, MAX_CATCHUP_TICKS);
      if (ticksToRun <= 0) return;

      const rng = rngRef.current;
      let current = simUnitsRef.current;
      // 플로트는 '그 공격이 닿는 순간'에 띄운다 — 지연(0 / 물리 120 / 특수 220ms)별로 묶는다.
      const floatGroups = new Map<number, FloatView[]>();
      let floatCount = 0;
      const recentEvents: ArenaAttackEvent[] = [];
      const recentDied: string[] = [];
      let done = false;
      for (let i = 0; i < ticksToRun; i++) {
        // battleSeed는 양쪽 클라이언트가 동일하게 도출 — 행동 순서 tiebreak에 그대로 사용
        const res = simulateTick(current, myPosition, rng, battleSeed ?? 0);
        current = res.units;
        const recent = i >= ticksToRun - FX_RECENT_TICKS;
        if (recent) {
          for (const ev of res.events) recentEvents.push(ev);
          for (const id of res.diedIds) recentDied.push(id);
        }
        if (floatCount < 60) {
          let ei = 0;
          for (let fi = 0; fi < res.floats.length && floatCount < 60; fi++) {
            while (ei < res.events.length && fi >= res.events[ei].floatEnd) ei++;
            const ev = res.events[ei];
            const delay = recent && ev && fi >= ev.floatStart
              ? (ev.damageClass === 'physical' ? HIT_MS_PHYSICAL : HIT_MS_SPECIAL) : 0;
            const f = res.floats[fi];
            if (/^(-|💥)0$/.test(f.text)) continue; // 0으로 반올림된 피해는 숫자를 띄우지 않는다
            const crit = f.text.startsWith('💥');
            const view: FloatView = { ...f, id: ++floatIdRef.current, text: crit ? `-${f.text.slice('💥'.length)}` : f.text, crit };
            const g = floatGroups.get(delay);
            if (g) g.push(view); else floatGroups.set(delay, [view]);
            floatCount++;
          }
        }
        simTickRef.current++;
        if (res.done) { done = true; break; }
      }
      simUnitsRef.current = current;
      setUnits(current);
      if (recentEvents.length > 0 || recentDied.length > 0) playAttackFx(recentEvents, recentDied);
      floatGroups.forEach((group, delay) => {
        const ids = new Set(group.map(g => g.id));
        const show = () => setFloats(f => [...f, ...group]);
        if (delay > 0) later(delay, show); else show();
        later(850 + delay, () => setFloats(f => f.filter(x => !ids.has(x.id))));
      });
      if (done) {
        if (loopRef.current) { clearInterval(loopRef.current); loopRef.current = null; }
        setBattleState('done');
        const alive = (u: Unit) => !u.fainted && u.hp > 0 && u.x >= 0;
        const myAlive = current.filter(u => u.team === 'my' && alive(u)).length;
        const oppAlive = current.filter(u => u.team === 'opp' && alive(u)).length;
        const [p1Alive, p2Alive] = myPosition === 'L' ? [myAlive, oppAlive] : [oppAlive, myAlive];
        const winner = arenaWinner(p1Alive, p2Alive, battleSeed ?? 0);
        const myWon = (winner === 'player1') === (myPosition === 'L');
        setWinnerText(myWon ? t('battle.winMsg') : t('battle.loseMsg', { name: opponentName }));
        if (!resultReportedRef.current) {
          resultReportedRef.current = true;
          // [FIX-JITTER-1] ref를 통해 호출 — dependency에서 제거해 interval 재시작 방지
          onBattleCompleteRef.current?.({ winner, player1Remaining: p1Alive, player2Remaining: p2Alive });
        }
      }
    };
    loopRef.current = setInterval(tick, TICK_MS);
    return () => { if (loopRef.current) clearInterval(loopRef.current); };
  // [FIX-JITTER-1] onBattleComplete 제거 — ref로 최신값 참조, interval 재시작 방지
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [battleState, opponentName, myPosition]);

  /**
   * 공격 기록 → 공격자 모션·투사체(또는 돌진)·피격·기절 연출.
   *  · 물리: 55ms 움츠림 → 65ms 찌르기 → 120ms에 명중(찌르기 정점과 같은 순간)
   *  · 특수: 110ms 기 모으기 → 110ms 비행 → 220ms에 명중
   *  · 빗나감: 대상 옆을 스쳐 지나가고(명중 연출 없음) 대상은 반대쪽으로 비켜선다
   * 위치는 명중 순간의 최신 시뮬 위치에서 다시 읽는다(걸어가던 대상의 옛 자리에 터지지 않게).
   */
  const playAttackFx = (events: ArenaAttackEvent[], died: string[]) => {
    const fx = fxRef.current;
    const pos = (id: string) => {
      const u = simUnitsRef.current.find(x => x.id === id);
      return u && u.x >= 0 ? unitPx(u) : null;
    };
    for (const ev of events) {
      const A = pos(ev.attackerId), B0 = pos(ev.targetId);
      if (!A || !B0) continue;
      const dist = Math.hypot(B0.x - A.x, B0.y - A.y) || 1;
      const ux = (B0.x - A.x) / dist, uy = (B0.y - A.y) / dist;
      const cls = ev.damageClass;
      const hitMs = cls === 'physical' ? HIT_MS_PHYSICAL : HIT_MS_SPECIAL;
      fx.cast(ev.attackerId, A, B0, ev.moveType, cls, { reach: 26, charge: true });
      const land = () => {
        const B = pos(ev.targetId) ?? B0;
        fx.impact(B, ev.moveType, cls, { from: A, crit: ev.isCrit, eff: ev.effectiveness, aoeRadius: ev.isAOE && ev.splashIds.length ? CELL * 1.3 : undefined });
        fx.hit(ev.targetId, B, A, { crit: ev.isCrit, eff: ev.effectiveness });
        for (const sid of ev.splashIds) { const sp = pos(sid); if (sp) fx.hit(sid, sp, B, { light: true }); }
      };
      // 쓰러진 유닛의 연기는 흐려지기 시작하는 순간에 맞춘다.
      for (const fid of ev.faintedIds) fx.later(FAINT_FADE_DELAY_MS, () => { const fp = pos(fid); if (fp) fx.faint(fp, true); });

      if (ev.isMiss) {
        // 비켜서는 쪽(fx.dodge 와 같은 규칙: 진행 방향의 수직, 아래쪽 우선)의 반대편으로 22px 빗겨 지나간다.
        let qx = -uy, qy = ux;
        if (qy < 0) { qx = -qx; qy = -qy; }
        const past = { x: B0.x - qx * 22 + ux * 26, y: B0.y - qy * 22 + uy * 26 };
        if (cls === 'physical') {
          fx.later(LUNGE_WINDUP_MS, () => fx.shot({ x: A.x + ux * 8, y: A.y + uy * 8 }, past, ev.moveType, 'physical', 90));
        } else {
          fx.later(CHARGE_MS, () => fx.shot({ x: A.x + ux * 14, y: A.y + uy * 14 }, past, ev.moveType, 'special', SPECIAL_FLIGHT_MS + 30));
        }
        fx.later(hitMs - 50, () => fx.dodge(ev.targetId, B0, A));
      } else if (cls === 'physical') {
        // 움츠림이 끝나는 순간 몸 앞에서 짧게 뻗는 타격 → 찌르기 정점에 명중
        fx.later(LUNGE_WINDUP_MS, () => fx.shot({ x: A.x + ux * 8, y: A.y + uy * 8 }, B0, ev.moveType, 'physical', LUNGE_HIT_MS - LUNGE_WINDUP_MS, land));
      } else {
        fx.later(CHARGE_MS, () => fx.shot({ x: A.x + ux * 14, y: A.y + uy * 14 }, B0, ev.moveType, 'special', SPECIAL_FLIGHT_MS, land, { big: ev.isAOE }));
      }
    }
    // 화상·독으로 쓰러진 유닛 — 공격 기록이 없으므로 여기서 연기를 낸다.
    for (const id of died) fx.later(FAINT_FADE_DELAY_MS, () => { const dp = pos(id); if (dp) fx.faint(dp, true); });
  };

  fightingRef.current = battleState === 'fighting';

  // 연출 루프 — 캔버스 그리기 + 유닛 몸통 위치/찌그러짐/섬광/방향 + 보드 흔들림(리렌더 없이 직접 스타일).
  // 그릴 게 없으면(준비 단계·전투 종료 뒤) 지우지도 그리지도 스타일을 건드리지도 않는다.
  useEffect(() => {
    let raf = 0, last = performance.now(), dirty = false, styled = false, shaking = false;
    let sf: PixelSurface | null = null;
    const moved = new Map<string, { x: number; y: number; t: number }>();
    const lastTf = new Map<string, string>();
    const lastFilter = new Map<string, string>();
    const frame = (now: number) => {
      const fx = fxRef.current;
      const fighting = fightingRef.current;
      const units = simUnitsRef.current;
      let anyStatus = false, anyMoving = false;
      if (fighting) {
        for (const u of units) {
          if (u.x < 0 || u.fainted) continue;
          if (u.statusEffect) anyStatus = true;
          const pp = moved.get(u.id);
          if (!pp) moved.set(u.id, { x: u.x, y: u.y, t: -1e9 });
          else {
            if (pp.x !== u.x || pp.y !== u.y) { pp.x = u.x; pp.y = u.y; pp.t = now; }
            if (now - pp.t < 120) anyMoving = true;
          }
        }
      }
      if (fxResetRef.current) { fxResetRef.current = false; styled = true; dirty = true; moved.clear(); }
      const live = fx.active(now) || anyStatus || anyMoving;

      const cv = fxCanvasRef.current;
      if (cv && (live || dirty)) {
        if (!sf || sf.canvas !== cv) sf = new PixelSurface(cv, COLS * CELL, ROWS * CELL);
        sf.resize(boardScaleRef.current * (window.devicePixelRatio || 1));
        sf.clear();
        if (live) {
          fx.drawDecals(sf, now);
          fx.draw(sf, now, now - last);
          if (anyStatus) {
            for (const u of units) {
              if (u.x < 0 || u.fainted || !u.statusEffect) continue;
              fx.status(sf, u.id, u.x * CELL + CELL / 2, u.y * CELL + CELL / 2, u.statusEffect.type, now, 60);
            }
          }
          sf.blit();
          fx.takeLights(); // 빛은 싱글 맵에서만 쓴다 — 쌓이지 않게 비운다
        }
        dirty = live;
      }
      last = now;

      if (live || styled) {
        for (const [id, el] of bodyRefs.current) {
          const m = fx.motion(id, now);
          let dx = m.dx, dy = m.dy, sy = m.sy;
          const sx = m.sx;
          if (fighting) {
            const u = units.find(x => x.id === id);
            if (u && !u.fainted) {
              const st = u.statusEffect?.type;
              const pp = moved.get(id);
              // 걷는 출렁임 — 이번에 실제로 자리를 옮긴 유닛만(얼음·잠듦은 제외)
              if (pp && now - pp.t < 120 && st !== 'freeze' && st !== 'sleep') {
                const b = fx.walkBob(id, u.x * CELL, u.y * CELL);
                dy += b.dy; sy *= b.sy;
              }
              dx += fx.statusJitter(id, st, now);
            }
          }
          // 방향: 기본은 상대 진영 쪽(Sprite 의 $flip). 마지막 공격이 반대쪽이었으면 몸통을 한 번 더 뒤집는다.
          const base = el.dataset.face;
          const f = base ? fx.facing(id) : undefined;
          const flip = f !== undefined && f !== Number(base) ? -1 : 1;
          const tf = dx || dy || sx !== 1 || sy !== 1 || flip !== 1
            ? `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(${(sx * flip).toFixed(3)}, ${sy.toFixed(3)})` : '';
          if (lastTf.get(id) !== tf) { el.style.transform = tf; lastTf.set(id, tf); }
          // 섬광: 첫 50ms 는 완전한 흰 실루엣(밝기 필터로는 어두운 스프라이트가 하얘지지 않는다), 이후 90ms 동안 잦아든다.
          const fl = m.white ? 'brightness(0) invert(1)' : m.flash > 0.05 ? `brightness(${(1 + 0.8 * m.flash).toFixed(2)})` : '';
          if (lastFilter.get(id) !== fl) { el.style.filter = fl; lastFilter.set(id, fl); }
        }
        if (lastTf.size > bodyRefs.current.size + 8) {
          for (const k of lastTf.keys()) if (!bodyRefs.current.has(k)) { lastTf.delete(k); lastFilter.delete(k); }
        }
        styled = live;
      }
      const sh = fx.shakeOffset(now);
      if (sh.x || sh.y || shaking) {
        if (boardRef.current) boardRef.current.style.translate = sh.x || sh.y ? `${sh.x}px ${sh.y}px` : '';
        shaking = !!(sh.x || sh.y);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const handleBenchClick = (id: string) => {
    if (battleState !== 'idle' || phase !== 'prep') return;
    setSelectedBenchId(prev => prev === id ? null : id);
    setDragId(null);
  };

  const handleCellClick = (col: number, row: number) => {
    if (phase !== 'prep' || battleState !== 'idle' || !myCols.includes(col)) return;
    const movingId = selectedBenchId ?? dragId;
    if (!movingId) return;

    setUnits(prev => {
      const next = prev.map(u => ({ ...u }));
      const moving = next.find(u => u.id === movingId);
      if (!moving) return prev;

      // [T4] 같은 셀에 내 유닛이 있으면 swap
      const occupant = next.find(u =>
        u.team === 'my' && u.id !== movingId && u.x === col && u.y === row
      );
      if (occupant) {
        occupant.x = moving.x;
        occupant.y = moving.y;
      }
      moving.x = col;
      moving.y = row;
      simUnitsRef.current = next;
      return next;
    });
    setSelectedBenchId(null);
    setDragId(null);
  };

  const handleReturnToBench = (id: string) => {
    if (phase !== 'prep' || battleState !== 'idle') return;
    setUnits(prev => {
      const next = prev.map(u => {
        if (u.id !== id) return u;
        const idx = parseInt(u.id.split('-')[1]);
        // [T14] y도 bench index로 복원 — 재배치 시 이상 위치 방지
        return { ...u, x: -1, y: idx };
      });
      return next;
    });
    // [T12] setter 외부에서 ref 동기화 — React 18 Strict Mode 안전
    queueMicrotask(() => {
      simUnitsRef.current = simUnitsRef.current.map(u => {
        if (u.id !== id) return u;
        const idx = parseInt(u.id.split('-')[1]);
        return { ...u, x: -1, y: idx };
      });
    });
    setDragId(null);
  };

  // 손가락에는 오른쪽 단추가 없다 — 길게 누르면 회수. (안드로이드는 길게 누르면 contextmenu 도 오지만 iOS 는 안 온다)
  const longPressRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelLongPress = () => { if (longPressRef.current) { clearTimeout(longPressRef.current); longPressRef.current = null; } };
  const startLongPress = (id: string) => {
    cancelLongPress();
    longPressRef.current = setTimeout(() => { longPressRef.current = null; handleReturnToBench(id); }, LONG_PRESS_MS);
  };
  useEffect(() => cancelLongPress, []);

  const isPrep = phase === 'prep' && battleState === 'idle';
  const isReveal = battleState === 'reveal';
  // 상대 AI 의 진형이 도착해야 누를 수 있다 — 먼저 시작하면 AI 가 기본 자리로 서서 손해를 본다.
  const canReady = !!oppPlacements?.length || countdown <= PREP_TIME - 10;
  const handleReady = () => {
    if (!isPrep) return;
    readyAtRef.current = Date.now() + multiplayerService.getServerTimeOffset();
    setBattleState('reveal');
  };

  return (
    <Wrap>
      <Header>
        <TitleRow>
          <ArenaIcon><Emoji glyph="⚔️" size={18} /></ArenaIcon>
          <ArenaTitle>{t('battle.arenaTitle')}</ArenaTitle>
          {isPrep && (
            <PhasePill>
              <PhaseDot />
              {t('battle.prepTime')}: {countdown}s
            </PhasePill>
          )}
        </TitleRow>
        <VersusRow>
          {/* 이름 순서를 판의 좌우와 맞춘다 — 내 진영이 오른쪽이면 내 이름도 오른쪽 */}
          <PosLabel $isMe={myPosition === 'L'}>{myPosition === 'L' ? t('battle.you') : opponentName}</PosLabel>
          <PosVS>{t('battle.vs')}</PosVS>
          {/* [FIX-3] 타이머 — 모든 화면에서 항상 표시 */}
          {isPrep && <CountdownBadge>{countdown}s</CountdownBadge>}
          <PosLabel $isMe={myPosition === 'R'}>{myPosition === 'R' ? t('battle.you') : opponentName}</PosLabel>
        </VersusRow>
      </Header>

      <MainGrid>
        {/* myPosition에 따라 벤치와 상대 패널 좌우 스왑 */}
        {(() => {
          const myBenchPanel = (
            <BenchArea>
              <PanelTitle>{t('battle.myBenchCount', { count: benchUnits.length })}</PanelTitle>
              {isPrep && <Hint dangerouslySetInnerHTML={{ __html: t(COARSE ? 'battle.placementHintTouch' : 'battle.placementHint') }} />}
              <BenchGrid>
                {benchUnits.map(u => (
                  <TowerCard key={u.id} $selected={selectedBenchId === u.id} onClick={() => handleBenchClick(u.id)}>
                    {u.detail.sprite ? <CardSprite src={u.detail.sprite} /> : <CardFallback>{(localNames[u.detail.pokemonId] ?? u.detail.name)?.slice(0, 2)}</CardFallback>}
                    <CardInfo>
                      <CardNameRow>
                        <CardName>{localNames[u.detail.pokemonId] ?? u.detail.name}</CardName>
                        <CardLevel>Lv.{u.detail.level}</CardLevel>
                      </CardNameRow>
                      {u.detail.types && (
                        <CardTypes>
                          {u.detail.types.map(type => <TypeBadge key={type} type={type} />)}
                        </CardTypes>
                      )}
                    </CardInfo>
                    <CardNameSmall>
                      {localNames[u.detail.pokemonId] ?? u.detail.name}
                      <CardLevelSmall>Lv.{u.detail.level}</CardLevelSmall>
                    </CardNameSmall>
                  </TowerCard>
                ))}
                {benchUnits.length === 0 && <EmptyMsg>{t('battle.allPlaced')}</EmptyMsg>}
                {isPrep && benchUnits.length === 0 && multiplayerService.isLocalMatch() && (
                  <ReadyBtn type="button" disabled={!canReady} onClick={handleReady}>{t(canReady ? 'battle.ready' : 'arena.readyWait')}</ReadyBtn>
                )}
              </BenchGrid>
            </BenchArea>
          );

          const opponentPanel = (
            <OpponentInfoPanel>
              <PanelTitle>{t('battle.opponentTowersCount', { count: opponentTeam.length })}</PanelTitle>
              <BenchGrid>
                {sortTeamDeterministic(opponentTeam).map((t, i) => (
                  <TowerCard key={i}>
                    {t.sprite ? <CardSprite src={t.sprite} alt={localNames[t.pokemonId] ?? t.name} /> : <CardFallback>{(localNames[t.pokemonId] ?? t.name)?.slice(0, 2)}</CardFallback>}
                    <CardInfo>
                      <CardNameRow>
                        <CardName>{localNames[t.pokemonId] ?? t.name}</CardName>
                        <CardLevel>Lv.{t.level}</CardLevel>
                      </CardNameRow>
                      {t.types && (
                        <CardTypes>
                          {t.types.map(type => <TypeBadge key={type} type={type} />)}
                        </CardTypes>
                      )}
                    </CardInfo>
                  </TowerCard>
                ))}
              </BenchGrid>
            </OpponentInfoPanel>
          );

          return (
            <>
              <LeftSidebar>
                {myPosition === 'L' ? myBenchPanel : opponentPanel}
              </LeftSidebar>

              <CenterArea ref={centerRef}>
                <Board ref={boardRef} $isPrep={isPrep} style={{
                  transform: `scale(${boardScale})`,
                  transformOrigin: 'top center',
                  // 줄이거나 키운 만큼 하단 여백 보정
                  marginBottom: boardScale !== 1 ? `${(ROWS * CELL) * (boardScale - 1)}px` : undefined,
                }}>
                  <Floor ref={floorRef} />
                  {[...Array(ROWS)].map((_, r) => [...Array(COLS)].map((_, c) => (
                    <Cell key={`${r}-${c}`} $col={c} $row={r} $isMy={myCols.includes(c)}
                      $isTarget={!!(selectedBenchId || dragId) && myCols.includes(c)}
                      onClick={() => handleCellClick(c, r)}
                    />
                  )))}
                  <ZoneLbl style={{ left: '34%', top: 4 }}>{myPosition === 'L' ? t('battle.myZone') : t('battle.opponentZone')}</ZoneLbl>
                  <ZoneLbl style={{ right: '34%', top: 4 }}>{myPosition === 'R' ? t('battle.myZone') : t('battle.opponentZone')}</ZoneLbl>
                  {units.filter(u => u.x >= 0).map(u => (
                    <UnitWrap key={u.id} $team={u.team} $fainted={u.fainted} $sel={dragId === u.id}
                      style={{ left: u.x * CELL + CELL / 2, top: u.y * CELL + CELL / 2, transform: 'translate(-50%, -60%)', zIndex: dragId === u.id ? 29 : 10 + Math.round(u.y * 3) }}
                      onMouseDown={() => isPrep && u.team === 'my' && setDragId(u.id)}
                      onContextMenu={(e) => { e.preventDefault(); handleReturnToBench(u.id); }}
                      onPointerDown={(e) => { if (e.pointerType !== 'mouse' && isPrep && u.team === 'my') startLongPress(u.id); }}
                      onPointerUp={cancelLongPress} onPointerLeave={cancelLongPress} onPointerCancel={cancelLongPress}
                    >
                      <BarSlot />
                      {(() => {
                        // 스프라이트 원본은 왼쪽을 본다 → 왼쪽 진영은 뒤집어 상대(오른쪽)를 보게 한다.
                        const onRight = (u.team === 'my') === (myPosition === 'R');
                        return (
                          <><UnitBody ref={setBodyRef(u.id)} data-face={u.detail.sprite ? (onRight ? -1 : 1) : undefined}>
                            {u.detail.sprite ? <Sprite src={u.detail.sprite} still={u.fainted} $fainted={u.fainted} $flip={!onRight} /> : <Fallback $team={u.team}>{(localNames[u.detail.pokemonId] ?? u.detail.name)?.slice(0, 2)}</Fallback>}
                          </UnitBody><Shade $team={u.team} /></>
                        );
                      })()}
                    </UnitWrap>
                  ))}
                  {/* 체력바는 몸과 발판을 다 그린 뒤에 — 한 몸에 묶어 그리면 옆 포켓몬의 발판이 막대를 덮어 체력이 적어 보인다. */}
                  {units.filter(u => u.x >= 0).map(u => (
                    <BarWrap key={u.id} style={{ left: u.x * CELL + CELL / 2, top: u.y * CELL + CELL / 2, transform: 'translate(-50%, -60%)' }}>
                      <HpBg $hidden={u.fainted} style={{ transform: `translateY(${barShift.get(u.id) ?? 0}px)` }}><HpFill style={{ width: `${(u.hp / u.maxHp) * 100}%`, background: u.team === 'my' ? C.green : C.red }} /></HpBg>
                    </BarWrap>
                  ))}
                  <FxCanvas ref={fxCanvasRef} />
                  {/* 같은 대상에 연달아 꽂히는 숫자가 한 점에 겹치지 않게 번호로 좌우를 벌린다(화면에서만). */}
                  {floats.map(f => <FloatEl key={f.id} $crit={f.crit} style={{ left: f.x + ((f.id % 5) - 2) * 9, top: f.y, color: f.color }}>{f.text}</FloatEl>)}
                  {isReveal && <RevealOverlay><RevealText>{!isOpponentReady ? t('battle.waitingOpponent') : t('battle.startIn', { countdown })}</RevealText></RevealOverlay>}
                  {battleState === 'done' && <DoneOverlay><div style={{ textAlign: 'center' }}><RevealText style={{ fontSize: '42px', marginBottom: '10px' }}>{winnerText}</RevealText></div></DoneOverlay>}
                  <AchievementToastDisplay />
                </Board>
              </CenterArea>

              <RightSidebar>
                {myPosition === 'R' ? myBenchPanel : opponentPanel}
              </RightSidebar>
            </>
          );
        })()}
      </MainGrid>
    </Wrap>

  );
};
const AchievementToastDisplay: React.FC = () => {
  const achievementToast = useGameStore(s => s.achievementToast);
  if (!achievementToast) return null;
  const ap = achievementToast.earnedAP ?? 3;
  const tierColor = ap >= 100 ? '#ff80ff' : ap >= 50 ? '#b9f2ff' : ap >= 25 ? '#FFD700' : ap >= 10 ? '#c0c0c0' : '#cd7f32';
  const isFirst = achievementToast.isFirstTime;
  return (
    <AchievementToastPill key={achievementToast.timestamp} $color={tierColor} $first={isFirst}>
      <Emoji glyph={isFirst ? '🏆' : '✅'} size={14} />{' '}
      <AchPillName $first={isFirst}>{achievementToast.name}</AchPillName>
      {isFirst && <AchPillAP $color={tierColor}> +{ap}AP</AchPillAP>}
    </AchievementToastPill>
  );
};

// ─── Styled Components ────────────────────────────────────────────────────────
// docs/DESIGN.md 의 디자인 시스템을 따른다.
//
// 보드 위 유닛 연출(피격 플래시·공격 바운스·데미지 숫자)은 전투의 핵심 표현이라
// 그대로 둔다. 걷어낸 것은 껍데기 쪽이다: 유리 패널, 알약 배지, 원형 점,
// uppercase eyebrow, backdrop-filter, 둥근 모서리, 번지는 그림자, 6~11px 글자.

// ── [FIX] 반응형 헬퍼 → responsive.utils의 lMedia 사용 ──────────
const LPHONE = lMedia.phoneSm;
/** 주된 입력이 손가락인가 — 조작 안내 문구를 고른다. */
const COARSE = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;
const LONG_PRESS_MS = 450;

const Wrap = styled.div`
  width: 100%; height: 100%; display: flex; flex-direction: column;
  background: ${C.bg};
  ${pixelText}
  color: ${C.text}; overflow: hidden; padding: ${SP.lg};
  ${lMedia.tablet}  { padding: ${SP.sm}; }
  ${LPHONE} { padding: ${SP.xs}; }
`;

const Header = styled.div`
  display: flex; flex-direction: column; align-items: center; gap: ${SP.sm}; margin-bottom: ${SP.lg};
  ${lMedia.tablet}  { gap: ${SP.xs}; margin-bottom: ${SP.sm}; }
  ${LPHONE} { gap: ${SP.xs}; margin-bottom: ${SP.xs}; }
`;
const TitleRow = styled.div`display: flex; align-items: center; gap: ${SP.sm};`;
const ArenaIcon = styled.div`font-size: ${ICON.xl}px; line-height: 1; ${LPHONE} { font-size: ${ICON.md}px; }`;
/** uppercase + letter-spacing 을 걷어냈다 — 번역된 이름 그대로. */
const ArenaTitle = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.gold};
`;
const PhasePill = styled.div`
  ${winThin('plain')}
  ${pixelBold}
  display: flex; align-items: center; gap: ${SP.sm};
  font-size: ${FONT.sm}; color: ${C.textSub};
`;
/** 상태 점 — 원이 아니라 네모. 글로우를 걷어냈다. */
const PhaseDot = styled.div`
  width: 8px; height: 8px; background: ${C.gold}; border: 1px solid ${C.ink};
`;

const VersusRow = styled.div`
  display: flex; align-items: center; gap: ${SP.lg}; width: 100%; justify-content: center;
  ${lMedia.tablet}  { gap: ${SP.sm}; }
  ${LPHONE} { gap: ${SP.sm}; }
`;
const PosVS = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.textDim};
`;
const PosLabel = styled.div<{ $isMe: boolean }>`
  ${pixelBold}
  font-size: ${FONT.sm};
  color: ${p => (p.$isMe ? C.green : C.text)};
`;
/* [FIX-3] 타이머 — 모든 화면 크기에서 항상 보임 */
const CountdownBadge = styled.div`
  ${winThin('gold')}
  ${pixelBold}
  display: flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm}; color: ${C.gold};
  &::before { content: '⏱'; }
`;

const MainGrid = styled.div`
  display: flex; flex: 1; gap: ${SP.lg}; justify-content: center; align-items: stretch; min-height: 0;
  ${lMedia.tablet}  { gap: ${SP.xs}; }
  ${LPHONE} { gap: ${SP.xs}; }
`;

/* [FIX] 사이드바: 모든 화면에서 표시. 좁은 화면에서 너비만 축소.
   폭이 곧 글자 크기의 상한이므로 12px이 들어갈 만큼은 남긴다(docs/DESIGN.md). */
const LeftSidebar  = styled.div`
  width: 260px; display: flex; flex-direction: column; gap: ${SP.lg}; min-height: 0;
  ${lMedia.tablet}  { width: 168px; gap: ${SP.sm}; }
  ${LPHONE} { width: clamp(148px, 24vw, 200px); gap: ${SP.xs}; }
`;
/** 오른쪽 아래 구석에는 메뉴·설정 단추가 떠 있다(GameLayout UtilRow). 그 높이만큼 비운다. */
const RightSidebar = styled.div`
  width: 260px; display: flex; flex-direction: column; gap: ${SP.lg}; min-height: 0;
  padding-bottom: 40px;
  ${lMedia.tablet}  { width: 168px; gap: ${SP.sm}; }
  ${LPHONE} { width: clamp(148px, 24vw, 200px); gap: ${SP.xs}; }
`;

/* [FIX-2] CenterArea: 보드가 항상 정사각형으로 보이도록 overflow:visible (scale은 JS로 처리) */
const CenterArea = styled.div`
  display: flex; flex-direction: column; align-items: center;
  flex: 1; min-width: 0; min-height: 0; overflow: visible;
`;

/** uppercase eyebrow를 걷어낸 자리 — 골드 라벨. */
const PanelTitle = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.gold}; margin-bottom: ${SP.sm};
  ${LPHONE} { margin-bottom: ${SP.xs}; }
`;

const BenchArea = styled.div`
  ${win('plain')}
  flex: 1; display: flex; flex-direction: column; min-height: 0;
  ${lMedia.tablet} { padding: ${SP.sm}; }
  ${LPHONE} { padding: ${SP.sm}; }
`;
const BenchGrid = styled.div`
  flex: 1; display: flex; flex-direction: column; gap: ${SP.xs}; overflow-y: auto;

  &::-webkit-scrollbar { width: 8px; }
  &::-webkit-scrollbar-track { background: ${C.panelSunk}; border: 2px solid ${C.ink}; }
  &::-webkit-scrollbar-thumb { background: ${C.divider}; border: 2px solid ${C.ink}; }
`;

/** 벤치 카드 — 고른 것만 초록 창틀. 글로우 펄스 대신 창틀 색이 진다. */
const TowerCard = styled.div<{ $selected?: boolean }>`
  ${p => winThin(p.$selected ? 'green' : 'plain')}
  display: flex;
  align-items: center;
  gap: ${SP.sm};
  cursor: pointer;
  ${lMedia.tablet} { gap: ${SP.xs}; }
  ${LPHONE} { gap: ${SP.xs}; }
`;
/** 도감 그림은 몸 둘레에 빈 자리가 넓다 — 칸은 작게 두고 그림을 키워 음수 여백으로 빈 자리만 밖으로 뺀다. */
const CardSprite = styled.img`
  width: 72px; height: 72px; margin: -12px -6px; image-rendering: pixelated; object-fit: contain; flex-shrink: 0;
  ${lMedia.tablet}  { width: 56px; height: 56px; margin: -8px -6px; }
  ${LPHONE} { width: 48px; height: 48px; margin: -8px -6px; }
`;
const ReadyBtn = styled.button`
  ${btn('gold')}
  ${pixelBold}
  width: 100%; min-height: 44px; margin-top: ${SP.xs};
  padding: ${SP.sm}; font-size: ${FONT.sm}; color: ${C.text};
  ${focusRing}
`;
const CardFallback = styled.div`
  ${pixelBold}
  width: 36px; height: 36px; display: flex; align-items: center; justify-content: center;
  background: ${C.panelSunk}; border: 2px solid ${C.ink};
  font-size: ${FONT.sm}; color: ${C.textDim};
  text-shadow: none;
  ${lMedia.tablet}  { width: 28px; height: 28px; }
  ${LPHONE} { width: 24px; height: 24px; }
`;
/* 이름/레벨: 모든 화면에서 표시 */
const CardInfo = styled.div`flex: 1; min-width: 0;`;
/* 옆줄이 좁으면 이름을 자르지 않고 레벨을 다음 줄로 내린다. */
const CardNameRow = styled.div`display: flex; flex-wrap: wrap; justify-content: space-between; align-items: baseline; column-gap: ${SP.xs};`;
const CardName = styled.div`
  ${pixelBold}
  font-size: ${FONT.sm}; color: ${C.text};
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
`;
const CardLevel = styled.div`
  font-size: ${FONT.sm}; color: ${C.textDim}; flex-shrink: 0;
`;
const CardTypes = styled.div`display: flex; flex-wrap: wrap; gap: ${SP.xs}; ${LPHONE} { display: none; }`;
/* CardNameSmall: 더 이상 폰에서 사용하지 않음 (CardInfo 표시로 대체) */
const CardNameSmall = styled.div`display: none;`;
const CardLevelSmall = styled.span`font-size: ${FONT.sm}; color: ${C.textDim};`;

const OpponentInfoPanel = styled.div`
  ${win('plain')}
  flex: 1; display: flex; flex-direction: column; min-height: 0;
  ${lMedia.tablet} { padding: ${SP.sm}; }
  ${LPHONE} { padding: ${SP.sm}; }
`;

/** 전투 보드 — 코드로 그린 경기장 바닥(render/arenaFloor) 위에 움직이는 도트가 선다. */
const Board = styled.div<{ $isPrep: boolean }>`
  position: relative;
  width: ${COLS * CELL}px; height: ${ROWS * CELL}px;
  background: ${C.ink};
  border: ${SCALE}px solid ${C.ink};
  box-shadow: inset 0 0 0 ${SCALE}px ${C.divider};
  overflow: hidden; flex-shrink: 0;
`;
const Floor = styled.canvas`
  position: absolute; left: 0; top: 0; width: ${COLS * CELL}px; height: ${ROWS * CELL}px;
  pointer-events: none; image-rendering: pixelated;
`;
const Cell = styled.div<{ $col: number; $row: number; $isMy: boolean; $isTarget: boolean }>`
  position: absolute;
  left: ${p => p.$col * CELL}px; top: ${p => p.$row * CELL}px;
  width: ${CELL}px; height: ${CELL}px;
  border: 1px solid rgba(22, 27, 40, 0.16);
  background: ${p => (p.$isTarget ? 'rgba(127, 208, 112, 0.14)' : 'transparent')};
  @media (hover: hover) {
    &:hover { background: ${p => (p.$isTarget ? 'rgba(127, 208, 112, 0.26)' : 'rgba(255,255,255,0.04)')}; }
  }
`;
const ZoneLbl = styled.div`
  ${pixelBold}
  position: absolute; font-size: ${FONT.sm}; color: ${C.text};
  text-shadow: 1px 0 0 ${C.ink}, -1px 0 0 ${C.ink}, 0 1px 0 ${C.ink}, 0 -1px 0 ${C.ink};
  pointer-events: none; z-index: 3;
`;
const UnitWrap = styled.div<{ $team: 'my' | 'opp'; $fainted: boolean; $sel: boolean }>`
  -webkit-touch-callout: none; user-select: none; -webkit-user-select: none; touch-action: manipulation;
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: center;
  z-index: ${p => (p.$sel ? 20 : 10)};
  opacity: ${p => (p.$fainted ? 0.25 : 1)};
  /* 쓰러질 때만 지연 페이드 — 쓰러뜨린 공격이 닿고 난 뒤에 흐려진다(되살아날 때는 즉시). */
  transition: left ${TICK_MS}ms linear, top ${TICK_MS}ms linear${p => (p.$fainted ? `, opacity 180ms ease-in ${FAINT_FADE_DELAY_MS}ms` : '')};
  ${p => p.$sel ? `filter: drop-shadow(0 0 0 ${C.green});` : ''}
`;

/**
 * 몸통 — 공격 돌진·피격 넉백·섬광은 연출 루프가 이 요소의 transform/filter를 직접 바꾼다
 * (HP 바·이름은 제자리). 예전엔 isAtk/isHit가 한 틱(33ms)만 켜져 CSS 애니메이션이 거의 안 보였다.
 */
const UnitBody = styled.div`
  transform-origin: 50% 85%;
  will-change: transform;
  position: relative; z-index: 1;
`;
/** 도트 타원(clip-path) — 가로 w·세로 h, 한 칸 2px 계단. 전투판 발판과 같은 모양이다. */
const pixelOval = (w: number, h: number) => {
  const right: string[] = [], left: string[] = [];
  for (let y = 0; y < h; y += 2) {
    const d = (y + 1 - h / 2) / (h / 2), half = Math.round((w / 2) * Math.sqrt(1 - d * d) / 2) * 2;
    right.push(`${w / 2 + half}px ${y}px`, `${w / 2 + half}px ${y + 2}px`);
    left.unshift(`${w / 2 - half}px ${y + 2}px`, `${w / 2 - half}px ${y}px`);
  }
  return `polygon(${[...right, ...left].join(', ')})`;
};
/** 발밑 발판 — 어두운 외곽선, 진영 색 테두리, 안쪽 바닥. 몸통이 돌진해도 제자리에 남는다. */
const Shade = styled.span<{ $team: 'my' | 'opp' }>`
  position: absolute; bottom: -6px; left: 50%; margin-left: -28px;
  width: 56px; height: 20px; clip-path: ${pixelOval(56, 20)};
  background: ${C.ink};
  &::before { content: ''; position: absolute; left: 2px; top: 2px; width: 52px; height: 16px; clip-path: ${pixelOval(52, 16)}; background: ${p => (p.$team === 'my' ? C.blue : C.red)}; }
  &::after { content: ''; position: absolute; left: 6px; top: 4px; width: 44px; height: 12px; clip-path: ${pixelOval(44, 12)}; background: #4f8a68; }
`;
/** 연출 캔버스 — 유닛(10) 위, 데미지 숫자(50) 아래. */
const FxCanvas = styled.canvas`
  /* 크기를 못박는다 — inset:0/100% 는 보드 테두리(3px×2)를 뺀 522px 에 528px 비트맵을 욱여넣어 먼 칸에서 5px 넘게 어긋났다. */
  position: absolute; left: 0; top: 0; width: ${COLS * CELL}px; height: ${ROWS * CELL}px;
  pointer-events: none; z-index: 40; image-rendering: auto;
`;

/** 유닛 상자 위쪽 8px — 체력바(6px)와 틈(2px)의 자리. 막대는 BarWrap 이 같은 자리에 따로 그린다. */
const BarSlot = styled.div`height: 8px;`;
/** UnitWrap 과 같은 크기(68×76)·같은 이동. 유닛(10) 위, 연출(40) 아래. */
const BarWrap = styled.div`
  position: absolute; width: 68px; height: 76px; z-index: 30; pointer-events: none;
  display: flex; flex-direction: column; align-items: center;
  transition: left ${TICK_MS}ms linear, top ${TICK_MS}ms linear;
`;

const BAR_W = 48, BAR_H = 6;
/**
 * 체력바를 상자 꼭대기에서 얼마나 내릴지 — 기본은 머리 바로 위(꼭대기에 두면 작은 포켓몬의 막대가 윗칸 것처럼 보인다).
 * 유닛은 칸에 묶이지 않고 붙어 싸우므로 막대끼리 겹칠 수 있다. 앞(아래)에 선 유닛부터 자리를 잡고,
 * 겹치면 뒤 유닛의 막대를 위로 쌓는다 — 뒤에 선 몸일수록 막대가 위라 주인을 읽을 수 있다. 화면에서만 옮긴다.
 */
const stackBars = (units: Unit[]): Map<string, number> => {
  const out = new Map<string, number>(), put: { x: number; y: number }[] = [];
  for (const u of units.filter(v => v.x >= 0 && !v.fainted).sort((a, b) => b.y - a.y || (a.id < b.id ? -1 : 1))) {
    const x = u.x * CELL, base = u.y * CELL, gap = Math.round(headGap(u.detail.sprite) * 68);
    let y = base + gap;
    for (let hit = true, n = 0; hit && n < put.length; n++) {
      hit = false;
      for (const q of put) if (Math.abs(q.x - x) < BAR_W + 1 && Math.abs(q.y - y) < BAR_H + 1) { y = q.y - BAR_H - 1; hit = true; }
    }
    put.push({ x, y }); out.set(u.id, y - base);
  }
  return out;
};
/** HP 게이지 — 각진 트랙 + 각진 막대. */
const HpBg = styled.div<{ $hidden: boolean }>`
  width: ${BAR_W}px; height: ${BAR_H}px; position: relative; z-index: 2;
  background: ${C.panelSunk};
  border: 1px solid ${C.ink};
  overflow: hidden; margin-bottom: 2px;
  /* 쓰러지면 숨기되(자리는 유지 — 몸통이 위로 튀지 않게), 쓰러뜨린 공격이 닿은 뒤에. */
  ${p => (p.$hidden ? `opacity: 0; transition: opacity 120ms linear ${FAINT_FADE_DELAY_MS}ms;` : '')}
`;
/* HP 는 틱에서 이미 깎였지만 막대는 공격이 닿을 즈음(물리 120ms)부터 줄어든다. */
const HpFill = styled.div`height: 100%; transition: width 0.2s linear ${HIT_MS_PHYSICAL}ms;`;
const Sprite = styled(LiveSprite)<{ $fainted: boolean; $flip: boolean }>`
  width: 68px; height: 68px;
  ${p => p.$fainted && `filter:grayscale(1) brightness(0.5); transition: filter 120ms linear ${FAINT_FADE_DELAY_MS}ms;`}
  ${p => p.$flip && 'transform:scaleX(-1);'}
`;
const Fallback = styled.div<{ $team: 'my' | 'opp' }>`
  ${pixelBold}
  width: 60px; height: 60px;
  display: flex; align-items: center; justify-content: center;
  font-size: ${FONT.sm};
  background: ${C.panelSunk};
  border: 2px solid ${C.ink};
  color: ${p => (p.$team === 'my' ? C.green : C.text)};
  text-shadow: none;
`;
const FloatEl = styled.div<{ $crit: boolean }>`
  ${pixelBold}
  position: absolute; z-index: ${p => (p.$crit ? 51 : 50)}; font-size: ${p => (p.$crit ? FONT.md : FONT.sm)};
  pointer-events: none;
  animation: ${floatUp} 1s cubic-bezier(0.18, 0.89, 0.32, 1.28) forwards;
  transform: translateX(-50%);
  text-shadow: ${SCALE}px ${SCALE}px 0 ${C.ink};
`;

const EmptyMsg = styled.div`
  padding: ${SP.xl} ${SP.sm}; text-align: center;
  color: ${C.textDim}; font-size: ${FONT.sm};
  ${LPHONE} { padding: ${SP.sm} ${SP.xs}; }
`;
const Hint = styled.div`
  margin-bottom: ${SP.sm}; font-size: ${FONT.sm}; color: ${C.textSub};
  word-break: var(--word-break);
  ${LPHONE} { margin-bottom: ${SP.xs}; }
`;

const RevealOverlay = styled.div`
  position: absolute; inset: 0; z-index: 100;
  display: flex; align-items: center; justify-content: center;
  background: rgba(20, 16, 26, 0.7);
`;
/** 승패 덮개 — 판정은 마지막 틱에서 나지만, 그 일격이 닿고(≤220ms) 쓰러지는 연출이 끝난 뒤에 덮는다. */
const DoneOverlay = styled(RevealOverlay)`
  background: rgba(0, 0, 0, 0.6); pointer-events: auto;
  animation: ${doneIn} 200ms ease-out ${DONE_OVERLAY_DELAY_MS}ms both;
`;
const RevealText = styled.div`
  ${pixelBold}
  color: ${C.gold}; font-size: ${FONT.display};
  text-shadow: ${SCALE}px ${SCALE}px 0 ${C.ink};
  animation: ${revealPulse} 1s steps(2, end) infinite;
  ${LPHONE} { font-size: ${FONT.xl}; }
`;


/* 최초 달성: 2.5s 슬라이드인→유지→페이드아웃 (작고 빠름) */
const achSlideIn = keyframes`0%{opacity:0;transform:translateX(40px);}12%{opacity:1;transform:translateX(0);}72%{opacity:1;transform:translateX(0);}100%{opacity:0;transform:translateX(20px);}`;
/* 반복 달성: 1.5s 빠른 페이드 */
const achSlideInRepeat = keyframes`0%{opacity:0;transform:translateX(16px);}12%{opacity:0.6;transform:translateX(0);}72%{opacity:0.6;}100%{opacity:0;}`;

const AchievementToastPill = styled.div<{ $color: string; $first: boolean }>`
  ${winThin('gold')}
  ${pixelBold}
  position: absolute; top: ${SP.sm}; right: ${SP.sm}; z-index: 1002;
  display: flex; align-items: center; gap: ${SP.xs};
  font-size: ${FONT.sm};
  color: ${C.text};
  animation: ${p => (p.$first ? achSlideIn : achSlideInRepeat)} ${p => (p.$first ? '2.5s' : '1.5s')} ease forwards;
  pointer-events: none;
  white-space: nowrap;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
`;

const AchPillName = styled.span<{ $first: boolean }>`
  color: ${p => (p.$first ? C.text : C.textSub)};
  overflow: hidden; text-overflow: ellipsis;
`;
const AchPillAP = styled.span<{ $color: string }>`
  color: ${p => p.$color}; font-size: ${FONT.sm}; flex-shrink: 0;
`;
