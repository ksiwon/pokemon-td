// src/components/game/BoardView.tsx
// 전투판의 그림 겹 셋 — ① 살아 있는 맵(WebGL) ② 바닥 장식·유닛 ③ 이펙트·숫자.
// 셋 다 pointer-events 가 없다. 클릭·호버·터치는 아래에 깔린 Konva 무대(GameCanvas)가 그대로 받는다.
//
// 유닛은 React 를 거치지 않고 매 프레임 스토어에서 바로 읽어 그린다 — 예전엔 적이 한 걸음 옮길 때마다
// Konva 노드 수십~백여 개를 React 가 다시 맞췄다.
import React, { useEffect, useRef } from 'react';
import styled from 'styled-components';
import { useGameStore } from '../../store/gameStore';
import { combatFx } from '../../game/combatFx';
import { captureError } from '../../utils/sentry';
import { obstacleTileSet } from '../../data/mapObstacles';
import { PixelSurface } from '../../game/render/pixel';
import { MapScene, SceneLight } from '../../game/render/mapScene';
import { themeOf } from '../../game/render/mapThemes';
import { BoardPainter, BoardInput, endSpots } from '../../game/render/boardPaint';
import { paintAmbience } from '../../game/render/ambience';
import { FOOT, BOSS_FOOT } from '../../game/render/spriteArt';
import { C } from '../../styles/tokens';

const W = 960, H = 640;
/** 화면(React)이 정하는 것들 — 배치 상태·호버·특수 칸. 나머지는 스토어에서 매 프레임 읽는다. */
export type BoardOverlay = Pick<BoardInput, 'map' | 'tera' | 'shops' | 'contests' | 'placing' | 'selectedId' | 'hovered' | 'hoverTile' | 'grid' | 'typeColor'>;

/** 낮밤이 바뀌는 데 걸리는 시간(ms). */
const DUSK_MS = 2600;
/** 맵 겹은 초당 30번이면 충분하다(바람·물은 칸 단위로 움직인다). */
const SCENE_MS = 32;

export const BoardView: React.FC<{ overlay: React.MutableRefObject<BoardOverlay>; bg: HTMLImageElement | null; scale: number; stageWrapRef: React.RefObject<HTMLDivElement> }> = ({ overlay, bg, scale, stageWrapRef }) => {
  const sceneCv = useRef<HTMLCanvasElement>(null), boardCv = useRef<HTMLCanvasElement>(null), fxCv = useRef<HTMLCanvasElement>(null);
  const stillRef = useRef<HTMLDivElement>(null);
  const bgRef = useRef(bg); bgRef.current = bg;
  const scaleRef = useRef(scale); scaleRef.current = scale;

  useEffect(() => {
    if (!sceneCv.current || !boardCv.current || !fxCv.current) return;
    const sceneEl = sceneCv.current;
    let scene = new MapScene(sceneEl);
    const board = new PixelSurface(boardCv.current, W, H), fxs = new PixelSurface(fxCv.current, W, H);
    const painter = new BoardPainter(combatFx);
    let raf = 0, last = performance.now(), sceneAt = 0, shown: HTMLImageElement | null = null, shaking = false, fails = 0;
    let night = useGameStore.getState().timeOfDay === 'night' ? 1 : 0;
    let cost = 4, level = 0, odd = false, stillCss = '';
    // 탭을 오래 가려 두면 GPU 가 맵을 걷어 가기도 한다 — 돌려받으면 새로 세운다
    const onRestored = () => { scene.dispose(); scene = new MapScene(sceneEl); shown = null; };
    sceneEl.addEventListener('webglcontextrestored', onRestored);

    /** 그렸으면 true, 건너뛴 프레임이면 false. */
    const paint = (now: number): boolean => {
      odd = !odd;
      if (level === 2 && odd) return false;
      const dt = now - last; last = now;
      const st = useGameStore.getState(), ov = overlay.current, theme = themeOf(ov.map?.id), calm = combatFx.reduced;
      const dpr = window.devicePixelRatio || 1, dpu = Math.min(scaleRef.current * dpr, level ? 1.6 : 2.5);
      board.resize(dpu); fxs.resize(dpu);

      // 낮밤
      const goal = st.timeOfDay === 'night' ? 1 : 0;
      night = calm ? goal : night + Math.sign(goal - night) * Math.min(Math.abs(goal - night), dt / DUSK_MS);
      const nv = night * night * (3 - 2 * night), dusk = Math.sin(night * Math.PI);
      const t = calm ? 0 : now / 1000;

      // ③ 이펙트 — 먼저 그려야 이번 프레임의 빛을 맵·유닛이 받는다
      fxs.clear();
      for (const p of st.projectiles) combatFx.drawProjectile(fxs, p.id, p.current.x, p.current.y, p.type, p.damageClass === 'physical' ? 'physical' : 'special', !!p.isAOE, now);
      combatFx.draw(fxs, now, dt);
      for (const e of st.enemies) if (e.statusEffect) combatFx.status(fxs, e.id, e.position.x, e.position.y + (e.isBoss ? BOSS_FOOT - 34 : FOOT - 24) - combatFx.lift(e.id), e.statusEffect.type, now, e.isBoss ? 96 : 64);
      if (!calm) paintAmbience(fxs.buf, fxs.k, theme, t, nv);
      fxs.blit();
      combatFx.overlay(fxs, now);

      // ② 바닥·유닛
      const fxLights = combatFx.takeLights();
      board.clear();
      painter.draw(board, now, { ...ov, theme, towers: st.towers, enemies: st.enemies, lives: st.lives, wave: st.wave, waveActive: st.isWaveActive, night: nv }, fxLights);

      // ① 맵
      const img = bgRef.current;
      if (img && img !== shown && scene.ok) {
        shown = img;
        const obs = obstacleTileSet(ov.map?.id);
        scene.setMap(img, theme, (x, y) => obs.has(`${x}-${y}`));
        sceneAt = 0;
      }
      if (scene.ready && now - sceneAt >= SCENE_MS) {
        sceneAt = now;
        scene.setDisplayWidth(level ? 0 : W * scaleRef.current * dpr);
        const lights: SceneLight[] = theme.lights.map((l, i) => ({ x: l.x, y: l.y, color: l.color, r: l.r * (l.flame ? 0.92 + 0.1 * Math.sin(t * 9 + i * 2) + 0.06 * Math.sin(t * 23 + i) : 0.94 + 0.06 * Math.sin(t * 1.6 + i)), a: l.flame ? 0.8 : 0.45 }));
        if (ov.map) {
          const c = st.lives > 25 ? '#4aa8ff' : st.lives > 10 ? '#f0b03a' : '#ff4a4a';
          const ends = endSpots(ov.map.objectives);
          for (const p of ends) lights.push({ ...p, r: 120, a: 0.6 / Math.sqrt(ends.length), color: c }); // 거점이 붙어 있으면 빛이 겹쳐 하얘진다
          for (const p of endSpots(ov.map.spawns)) lights.push({ ...p, r: 95, a: 0.45, color: '#c24ad0' });
        }
        // 투사체·폭발이 밤하늘 아래서 길을 비춘다. 남는 자리는 타워 둘레의 은은한 빛.
        for (const l of fxLights.slice(0, 10)) lights.push(l);
        for (const u of st.towers) if (!u.isFainted) lights.push({ x: u.position.x, y: u.position.y + 8, r: 92, a: 0.24, color: u.types.includes('fire') ? '#ffae5a' : u.types.includes('electric') ? '#ffe46a' : '#ffe8c8' });
        const low = st.lives > 0 && st.lives <= 10 ? 0.4 + 0.25 * Math.sin(t * 4) : 0;
        scene.render({ night: nv, dusk, danger: Math.max(low, painter.hurt(now)), lights, t });
      }
      if (sceneCv.current) { const v = scene.ready ? 'visible' : 'hidden'; if (sceneCv.current.style.visibility !== v) sceneCv.current.style.visibility = v; }
      // WebGL 이 없을 때 — 정지 그림을 낮밤에 맞춰 어둡게만
      const css = scene.ready ? '' : `brightness(${(1 - 0.26 * Math.max(nv, theme.gloom * 0.6)).toFixed(2)}) saturate(${(1 - 0.15 * nv).toFixed(2)})`;
      if (stillRef.current && css !== stillCss) { stillCss = css; stillRef.current.style.filter = css; }

      const sh = combatFx.shakeOffset(now);
      if (sh.x || sh.y || shaking) {
        if (stageWrapRef.current) stageWrapRef.current.style.translate = sh.x || sh.y ? `${sh.x}px ${sh.y}px` : '';
        shaking = !!(sh.x || sh.y);
      }
      return true;
    };
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      try {
        const t0 = performance.now();
        if (paint(now)) {
          fails = 0;
          // 느린 기기: 그리는 데 드는 시간으로 단계를 정한다(1 = 해상도 낮춤, 2 = 격프레임).
          // 프레임 간격으로 재면 저전력 모드(30fps 상한)를 느린 기기로 잘못 알고 15fps 로 떨어뜨린다.
          cost += (Math.min(60, performance.now() - t0) - cost) * 0.03;
          if (cost > (level ? 15 : 9) && level < 2) { level++; cost = 6; }
          else if (level && cost < 2.5) level--;
        }
      } catch (err) {
        // 그림 오류로 게임이 멈추면 안 된다 — 첫 건만 알리고, 계속 나면 그리기를 멈춘다.
        if (fails++ === 0) { console.error('[BoardView] 그리기 오류:', err); captureError(err, { where: 'BoardView.paint' }); }
        if (fails > 60) cancelAnimationFrame(raf);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); sceneEl.removeEventListener('webglcontextrestored', onRestored); scene.dispose(); };
  }, [overlay, stageWrapRef]);

  return (
    <>
      {bg && <Still ref={stillRef} style={{ backgroundImage: `url(${bg.src})` }} />}
      <Sheet ref={sceneCv} style={{ visibility: 'hidden' }} />
      <Sheet ref={boardCv} />
      <Sheet ref={fxCv} />
    </>
  );
};

const Still = styled.div`
  position: absolute; inset: 0; pointer-events: none;
  background-size: 100% 100%; background-color: ${C.ink}; image-rendering: auto;
`;
/** 캔버스 해상도는 화면 px 에 맞춰 따로 정하고(PixelSurface.resize), 놓이는 크기만 판에 맞춘다. */
const Sheet = styled.canvas`
  position: absolute; left: 0; top: 0; width: ${W}px; height: ${H}px;
  pointer-events: none;
  /* 전역 규칙(canvas = pixelated)을 푼다 — 이미 기기 px 로 그렸고, 맵은 줄여 놓이므로 부드럽게 줄여야 고르다 */
  image-rendering: auto;
`;
