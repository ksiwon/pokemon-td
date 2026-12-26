// src/game/render/boardPaint.ts
// ─────────────────────────────────────────────────────────────────────────────
// 전투판 그리기 — 바닥 장식(발판·그림자·표식·시설)과 유닛(스프라이트·체력바)을 한 캔버스에 그린다.
//
// 예전엔 타워·적마다 Konva 노드 4~6개를 React 가 매 프레임 다시 맞췄다(적 30마리면 노드 150개).
// 여기서는 스토어를 바로 읽어 한 번에 그린다. 클릭·호버는 그대로 Konva 무대가 받는다(투명한 채로).
//
// 순서: 바닥(발판·그림자·표식) → 밤빛 물들이기 → 아래쪽일수록 앞에 오게 y 순서로 스프라이트 → 체력바·표식.
// 스토어의 변화(새 타워·레벨·진화·회복·목숨)를 보고 연출을 띄우지만, 스토어를 바꾸지는 않는다.
// ─────────────────────────────────────────────────────────────────────────────
import { sfx } from '../../services/sfx';
import type { Enemy, GamePokemon, MapData, Position } from '../../types/game';
import type { CombatFx, FxLight } from '../combatFx';
import { fxPalette } from '../combatFx';
import { getHeldItem } from '../../data/heldItems';
import { PixelSurface, G, R, disc, ellipse, ring, dashRing, line, poly, hash, glow, mix, rgb, smallNum, smallNumWidth } from './pixel';
import { SpriteEntry, loadSprite, drawSprite, bodySize, UNIT_SIZE, BOSS_SIZE, FOOT, BOSS_FOOT } from './spriteArt';
import type { MapTheme } from './mapThemes';
import { paintGroundAmbience } from './ambience';

const T = 64, W = 960, H = 640, INK = '#14101a';
export interface FacilitySpot { x: number; y: number; /** 0 = 비었거나 준비 중 */ tier: number; occupied: boolean; label: string }
export interface BoardInput {
  map: MapData | undefined; theme: MapTheme;
  towers: GamePokemon[]; enemies: Enemy[]; lives: number; wave: number; waveActive: boolean;
  tera: { x: number; y: number; type: string }[];
  shops: FacilitySpot[]; contests: FacilitySpot[];
  /** 배치 중 — 놓을 수 있는 칸 / 조건 때문에 막힌 칸 */
  placing: { valid: Set<string>; all: Set<string>; sprite: string; tile: Position; raw: Position; ok: boolean; range: number; price: string } | null;
  selectedId: string | null; hovered: GamePokemon | null; hoverTile: Position | null;
  grid: boolean;
  night: number;
  typeColor: (t?: string) => string;
}
/** 다친 적이 이보다 많으면 체력 막대를 거점에 가까운 셋(과 보스)만 띄운다 — 전부 띄우면 서로 덮어 아무것도 읽을 수 없었다. */
const BAR_CROWD = 8, BAR_NEAREST = 3;
const pathLeft = (e: Enemy): number => {
  let x = e.position.x, y = e.position.y, d = 0;
  for (let i = e.pathIndex + 1; i < e.path.length; i++) { d += Math.hypot(e.path[i].x - x, e.path[i].y - y); x = e.path[i].x; y = e.path[i].y; }
  return d;
};
/** 붐비면 막대를 띄울 적의 id, 붐비지 않으면 null. */
export function crowdedBars(enemies: Enemy[]): Set<string> | null {
  const hurt = enemies.filter(e => !e.isBoss && e.hp < e.maxHp);
  if (hurt.length <= BAR_CROWD) return null;
  return new Set(hurt.map(e => ({ id: e.id, d: pathLeft(e) })).sort((a, b) => a.d - b.d).slice(0, BAR_NEAREST).map(e => e.id));
}
interface Mem { hp: number; lag: number; lagAt: number; level: number; mon: number; fainted: boolean; born: number; x: number; y: number }

export class BoardPainter {
  private mem = new Map<string, Mem>();
  private seen = new Set<string>();
  private lives = -1;
  private baseHitAt = -1e9;
  /** 출구마다 마지막으로 뚫린 시각. */
  private exitHitAt: number[] = [];
  private first = true;
  private wasActive = false;
  private mapId = '';
  constructor(private fx: CombatFx) {}

  /** 거점이 방금 맞았는가(0~1) — 맵 가장자리를 붉게 물들이는 데 쓴다. */
  hurt(now: number) { const p = (now - this.baseHitAt) / 900; return p >= 0 && p < 1 ? 1 - p : 0; }

  /** 스토어의 변화 → 연출. */
  private watch(o: BoardInput, now: number) {
    if (o.map?.id !== this.mapId) { this.mapId = o.map?.id ?? ''; this.mem.clear(); this.first = true; this.lives = o.lives; this.exitHitAt = []; }
    this.seen.clear();
    // 배속이면 여러 마리가 같은 프레임에 오른다 — 레벨업 빛기둥은 한 번에 셋까지만
    let lv = 0;
    // 한꺼번에 여럿이 생기면 배치가 아니라 복원(재접속·이어하기)이다 — 연출 없이 세운다
    const restored = this.first || o.towers.reduce((n, t) => n + (this.mem.has(t.id) ? 0 : 1), 0) > 1;
    for (const t of o.towers) {
      this.seen.add(t.id);
      const m = this.mem.get(t.id);
      if (!m) {
        this.mem.set(t.id, { hp: t.currentHp, lag: t.currentHp, lagAt: 0, level: t.level, mon: t.pokemonId, fainted: t.isFainted, born: restored ? -1e9 : now, x: t.position.x, y: t.position.y });
        if (!restored) this.fx.later(150, () => this.fx.placed(t.position, fxPalette(t.types[0])[0]));
        continue;
      }
      if (t.pokemonId !== m.mon) { m.mon = t.pokemonId; m.level = t.level; this.fx.evolved(t.id, t.position); }
      else if (t.level > m.level && lv < 3) { lv++; this.fx.levelUp(t.position); }
      if (!t.isFainted && (m.fainted || t.currentHp - m.hp > t.maxHp * 0.12)) this.fx.healed(t.position);
      m.level = t.level; m.fainted = t.isFainted;
      this.lag(m, t.currentHp, now);
    }
    for (const e of o.enemies) {
      this.seen.add(e.id);
      const m = this.mem.get(e.id);
      if (!m && e.isBoss) sfx.play('boss');
      if (!m) this.mem.set(e.id, { hp: e.hp, lag: e.hp, lagAt: 0, level: 0, mon: e.pokemonId, fainted: false, born: now, x: e.position.x, y: e.position.y });
      else { this.lag(m, e.hp, now); m.x = e.position.x; m.y = e.position.y; }
    }
    const gone: Mem[] = [];
    if (this.mem.size > this.seen.size) for (const [id, m] of this.mem) if (!this.seen.has(id)) gone.push(m);
    if (gone.length) for (const id of this.mem.keys()) if (!this.seen.has(id)) this.mem.delete(id);
    // 웨이브 중에 줄었을 때만 — 재접속이 저장된 목숨을 되돌려 놓는 것은 피격이 아니다
    if (this.lives >= 0 && o.lives < this.lives && o.map && (o.waveActive || this.wasActive)) {
      this.baseHitAt = now;
      // 방금 사라진 적이 서 있던 출구만 번쩍인다 — 예전엔 출구가 셋이면 셋이 함께 울려 어디가 뚫렸는지 알 수 없었다
      const ends = endSpots(o.map.objectives), near = (p: Position) => gone.some(m => Math.hypot(m.x - p.x, m.y - p.y) < T * 1.5);
      const hit = ends.map(near), any = hit.includes(true);
      ends.forEach((p, i) => { if (hit[i] || !any) { this.exitHitAt[i] = now; this.fx.baseHit(p); } });
    }
    this.lives = o.lives; this.wasActive = o.waveActive; this.first = false;
  }
  /** 깎인 체력이 흰 막대로 잠깐 남았다가 따라 줄어든다. */
  private lag(m: Mem, hp: number, now: number) {
    if (hp < m.hp) m.lagAt = now + 160;
    if (hp > m.lag) m.lag = hp;
    else if (now > m.lagAt && m.lag > hp) m.lag = Math.max(hp, m.lag - Math.max((m.lag - hp) * 0.16, 0.01));
    m.hp = hp;
  }

  draw(sf: PixelSurface, now: number, o: BoardInput, lights: FxLight[]) {
    this.watch(o, now);
    const g = sf.buf, k = sf.k, still = this.fx.reduced, t = still ? 0 : now / 1000;

    // ── 바닥 ──────────────────────────────────────────────────────────────
    if (!still) paintGroundAmbience(g, k, o.theme, t, o.night);
    this.fx.drawDecals(sf, now);
    if (o.grid) this.grid(g, k);
    if (o.map) {
      for (const [i, s] of o.map.spawns.entries()) this.portal(g, k, clampSpot(s), t, i);
      // 방패도 바닥에서 그린다 — 나중에 그리면 출구에 닿은 적을 덮는다
      for (const [i, s] of endSpots(o.map.objectives).entries()) for (const top of [false, true]) this.base(g, k, s, t, o.lives, Math.max(0, 1 - (now - (this.exitHitAt[i] ?? -1e9)) / 900), top);
      if (!o.waveActive) this.route(g, k, o.map, t);
    }
    for (const s of o.shops) this.shop(g, k, s, t);
    for (const s of o.contests) this.contest(g, k, s, t);
    const cell = (p: Position) => `${Math.floor(p.x / T)}-${Math.floor(p.y / T)}`, stood = new Set(o.towers.map(u => cell(u.position))), tera = new Set(o.tera.map(s => `${s.x}-${s.y}`));
    for (const s of o.tera) this.tera(g, k, s, o.typeColor(s.type), t, stood.has(`${s.x}-${s.y}`));
    if (o.placing) this.placeTiles(g, k, o.placing, t);

    const spr = new Map<string, SpriteEntry | null>();
    const art = (src: string) => { let e = spr.get(src); if (e === undefined) { e = loadSprite(src); spr.set(src, e); } return e; };
    for (const u of o.towers) {
      const x = u.position.x, y = u.position.y + FOOT;
      this.plate(g, k, x, y, o.theme, o.typeColor(u.teraType ?? u.types[0]), u.id === o.selectedId, t, tera.has(cell(u.position)));
      const b = bodySize(art(u.sprite));
      this.shadow(g, k, x, y, Math.min(26, b.w * 0.42), this.liftOf(u.id, u.types, t, u.isFainted));
    }
    for (const e of o.enemies) {
      const f = e.isBoss ? BOSS_FOOT : FOOT, b = bodySize(art(e.sprite), e.isBoss ? BOSS_SIZE : UNIT_SIZE);
      if (e.isBoss) this.bossRing(g, k, e.position.x, e.position.y + f, t);
      this.shadow(g, k, e.position.x, e.position.y + f, b.w * 0.42, this.liftOf(e.id, e.types, t, false));
    }
    if (o.hovered && !o.placing) this.range(g, k, o.hovered.position, o.hovered.range * T, t, '#ffffff');
    if (o.placing) {
      const p = o.placing;
      this.range(g, k, p.tile, p.range * T, t, p.ok ? '#b6f08a' : '#ff8a7a');
      this.shadow(g, k, p.tile.x, p.tile.y + FOOT, 20, 0);
    }
    sf.blit();

    // ── 유닛 ──────────────────────────────────────────────────────────────
    const m = sf.main, dpu = sf.dpu;
    type Q = { y: number; go: () => void };
    const list: Q[] = [];
    for (const u of o.towers) list.push({ y: u.position.y, go: () => {
      const mo = this.fx.motion(u.id, now), mem = this.mem.get(u.id);
      const fainted = u.isFainted && !this.fx.faintHeld(u.id, now);
      // 내려놓는 순간: 위에서 떨어져 눌렸다 펴진다
      // 놓자마자 쏘기 시작하면 바로 착지시킨다 — 공중에 뜬 채 발판에서 공격이 나가 보였다
      if (mem && now - mem.born < 150 && this.fx.acting(u.id)) mem.born = now - 150;
      const age = mem ? now - mem.born : 1e9;
      let drop = 0, sq = 1;
      if (age < 150 && !still) { const q = age / 150; drop = 46 * (1 - q * q); } else if (age < 360 && !still) sq = 1 - 0.22 * Math.sin(((age - 150) / 210) * Math.PI);
      const ph = hash(u.position.x + u.position.y);
      drawSprite(m, art(u.sprite), u.position.x + mo.dx, u.position.y + FOOT + mo.dy - drop - this.fx.lift(u.id), dpu, {
        flip: this.fx.facing(u.id) === 1, sx: mo.sx / Math.sqrt(sq), sy: mo.sy * sq, gray: fainted, alpha: fainted ? 0.62 : 1,
        white: Math.max(mo.white ? 1 : mo.flash * 0.7, this.fx.evolveGlow(u.id, now)),
        ms: still || fainted ? undefined : now + ph * 4000, breath: still ? undefined : t * 3.1 + ph * 6,
      });
    } });
    for (const e of o.enemies) list.push({ y: e.position.y + (e.isBoss ? 6 : 0), go: () => {
      const nxt = e.path?.[e.pathIndex + 1], ddx = nxt ? nxt.x - e.position.x : 0;
      // 세로로 걷는 구간에서는 마지막 좌우 방향을 유지한다(예전: 세로 구간마다 왼쪽으로 홱 돌아봤다).
      if (Math.abs(ddx) > 1) this.fx.setFacing(e.id, ddx > 0 ? 1 : -1);
      const mem = this.mem.get(e.id), mo = this.fx.motion(e.id, now), st = e.statusEffect?.type, frozen = st === 'freeze' || st === 'sleep';
      const bob = frozen ? null : this.fx.walkBob(e.id, e.position.x, e.position.y);
      drawSprite(m, art(e.sprite), e.position.x + mo.dx + this.fx.statusJitter(e.id, st, now), e.position.y + (e.isBoss ? BOSS_FOOT : FOOT) + mo.dy + (bob ? bob.dy : 0) - this.fx.lift(e.id), dpu, {
        flip: this.fx.facing(e.id) === 1, sx: mo.sx, sy: mo.sy * (bob ? bob.sy : 1), size: e.isBoss ? BOSS_SIZE : UNIT_SIZE,
        white: mo.white ? 1 : mo.flash * 0.7,
        // 걷는 적은 동작을 조금 빠르게, 얼거나 잠들면 그 자리에서 멈춘다
        ms: still ? undefined : frozen ? 0 : now * 1.35 + hash(e.id.length + e.pokemonId + (mem ? mem.born % 97 : 0)) * 3000, breath: still || frozen ? undefined : t * 5 + e.pokemonId,
      });
    } });
    list.sort((a, b) => a.y - b.y);
    for (const q of list) q.go();
    sf.touch();
    this.relight(sf, o, lights);

    // 그림 주소가 없는 적(비상용 기본값) — 몸 대신 단색 공이라도 보이게
    for (const e of o.enemies) if (!e.sprite) { g.fillStyle = INK; disc(g, e.position.x * k, e.position.y * k, 17 * k); g.fillStyle = o.typeColor(e.types[0]); disc(g, e.position.x * k, e.position.y * k, 15 * k); }

    // ── 표식 ──────────────────────────────────────────────────────────────
    if (o.placing) this.ghost(sf, o.placing, art(o.placing.sprite), t);
    for (const s of [...o.shops, ...o.contests]) if (s.occupied) this.stars(g, k, s, t);
    sf.blit();
    const barred = crowdedBars(o.enemies);
    for (const e of o.enemies) if (e.isBoss || (barred ? barred.has(e.id) : e.hp < e.maxHp)) this.bar(sf, e.position.x, e.position.y + (e.isBoss ? BOSS_FOOT : FOOT), e.id, e.hp, e.maxHp, bodySize(art(e.sprite), e.isBoss ? BOSS_SIZE : UNIT_SIZE).h, { boss: e.isBoss, enemy: true });
    for (const u of o.towers) if (still || now - (this.mem.get(u.id)?.born ?? -1e9) > 300) this.bar(sf, u.position.x, u.position.y + FOOT, u.id, u.currentHp, u.maxHp, bodySize(art(u.sprite)).h, { level: u.level });
    for (const u of o.towers) this.badges(sf, u, o);
    for (const s of [...o.shops, ...o.contests]) if (s.label) this.label(sf, s.x * T + T / 2, s.y * T + T - 3, s.label, s.tier ? '#ffe9b0' : '#ffc4c4');
  }

  /** 비행·고스트는 떠 있다 — 그림자와 몸 사이가 벌어지고 천천히 오르내린다. */
  private liftOf(id: string, types: string[], t: number, down: boolean): number {
    const fly = !down && (types.includes('flying') || types.includes('ghost'));
    // 도트 자체도 떠오르는 동작을 해서 조금만 띄운다 — 크게 띄우면 모크나이퍼처럼 선 자세의 종이 발판에서 떨어져 보인다
    const v = fly ? 5 + Math.round(Math.sin(t * 2.4 + hash(id.length + id.charCodeAt(id.length - 1)) * 6) * 1.6) : 0;
    this.fx.setLift(id, v);
    return v;
  }

  // ── 바닥 조각들 ──────────────────────────────────────────────────────────
  private shadow(g: G, k: number, x: number, y: number, rx: number, lift: number) {
    const s = 1 - lift * 0.02, r = Math.max(9, Math.min(44, rx)) * s * k;
    g.globalAlpha = lift ? 0.3 : 0.42; g.fillStyle = '#0c0a18'; ellipse(g, x * k, y * k, r, r * 0.34);
    if (!lift) { g.globalAlpha = 0.3; ellipse(g, x * k, y * k, r * 0.66, r * 0.2); }
    g.globalAlpha = 1;
  }
  /** 타워 발판 — 배틀 화면의 타원 받침. 테두리가 타입 색이다. */
  private plate(g: G, k: number, x: number, y: number, th: MapTheme, col: string, sel: boolean, t: number, onTera: boolean) {
    const [hi, c, lo] = th.plate, X = x * k, Y = y * k, rx = 28 * k, ry = 9.5 * k; // 자기 칸(64px) 밖으로 나가지 않는 크기
    // 테라 칸에서는 마름모가 발판을 대신한다(tera 가 발밑에 눕혀 그렸다) — 둘을 겹치면 어긋나 보인다
    if (!onTera) {
    g.fillStyle = 'rgba(12,10,24,0.45)'; ellipse(g, X, Y + 4 * k + 1, rx + 1, ry);
    g.fillStyle = mix(lo, INK, 0.35); ellipse(g, X, Y + 3 * k, rx, ry);
    g.fillStyle = mix(col, INK, 0.25); ellipse(g, X, Y, rx, ry);
    g.fillStyle = col; ellipse(g, X, Y, rx - 1, ry - 1);
    g.fillStyle = lo; ellipse(g, X, Y, rx - 2.5, ry - 1.8);
    g.fillStyle = c; ellipse(g, X, Y, rx - 3.5, ry - 2.6);
    g.fillStyle = hi; g.globalAlpha = 0.55; ellipse(g, X - 3 * k, Y - 2 * k, rx * 0.5, ry * 0.36); g.globalAlpha = 1;
    }
    if (sel) {
      const a = Math.floor(t * 8);
      g.fillStyle = INK; ring(g, X, Y, rx + 4, 3, 0, ry + 3); g.fillStyle = '#ffd45a';
      for (let i = 0; i < 40; i++) if ((i + a) % 5 < 3) { const q = (i / 40) * Math.PI * 2; g.fillRect(R(X + Math.cos(q) * (rx + 4)), R(Y + Math.sin(q) * (ry + 3)), 2, 1); }
    }
  }
  /** 적이 나오는 소용돌이 — 길바닥에 누운 보랏빛 문. */
  private portal(g: G, k: number, p: Position, t: number, seed: number) {
    const x = p.x * k, y = (p.y + 8) * k, rx = 27 * k, ry = 14 * k;
    g.fillStyle = 'rgba(12,8,24,0.55)'; ellipse(g, x, y + 2, rx + 2, ry + 2);
    g.fillStyle = '#5a1a6e'; ellipse(g, x, y, rx + 1, ry + 1);
    g.fillStyle = '#c24ad0'; ellipse(g, x, y, rx, ry);
    g.fillStyle = '#2a0f40'; ellipse(g, x, y, rx - 2, ry - 1.6);
    for (let arm = 0; arm < 3; arm++) for (let i = 0; i < 20; i++) {
      const q = i / 20, a = (arm * Math.PI * 2) / 3 + q * 3.6 - t * 2.6 + seed;
      g.fillStyle = q < 0.35 ? '#ffb8f0' : q < 0.7 ? '#d050c8' : '#7a2a9a';
      const s = q > 0.45 ? 2 : 1; g.fillRect(R(x + Math.cos(a) * rx * 0.88 * q), R(y + Math.sin(a) * ry * 0.86 * q), s, 1);
    }
    g.fillStyle = '#fff0ff'; disc(g, x, y, 1.4);
    for (let i = 0; i < 6; i++) {
      const ph = (t * 0.5 + hash(i + seed * 7)) % 1;
      g.globalAlpha = 1 - ph; g.fillStyle = i % 2 ? '#ff9ae8' : '#c24ad0';
      g.fillRect(R(x + (hash(i * 3 + seed) - 0.5) * rx * 1.5), R(y - ph * 30 * k), 1, ph < 0.5 ? 2 : 1);
    }
    g.globalAlpha = 1;
  }
  /** 거점 — 바닥 문양 위에 떠 있는 방패 수정. 목숨이 줄수록 푸른빛 → 금빛 → 붉은빛. */
  private base(g: G, k: number, p: Position, t: number, lives: number, hurt: number, top: boolean) {
    const pal = lives > 25 ? ['#4aa8ff', '#c8ecff', '#1a4a9a'] : lives > 10 ? ['#f0b03a', '#fff0b0', '#8a5010'] : ['#ff4a4a', '#ffd0c8', '#7a1020'];
    const x = p.x * k, y = (p.y + 14) * k, rx = 25 * k, ry = 12 * k;
    if (!top) {
      g.fillStyle = 'rgba(12,10,24,0.4)'; ellipse(g, x, y, rx + 2, ry + 1);
      g.fillStyle = pal[2]; ellipse(g, x, y, rx, ry); g.fillStyle = mix(pal[2], INK, 0.45); ellipse(g, x, y, rx - 2, ry - 1.5);
      g.fillStyle = pal[0]; ring(g, x, y, rx * 0.7, 1, 0, ry * 0.66);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + t * 0.5; g.fillStyle = i % 2 ? pal[1] : pal[0]; g.fillRect(R(x + Math.cos(a) * rx * 0.86), R(y + Math.sin(a) * ry * 0.84), 2, 1); }
      return;
    }
    const bob = Math.sin(t * 2) * 2.5, jx = hurt > 0.4 ? (Math.floor(t * 40) % 2 ? 1 : -1) : 0;
    const cx = x + jx, cy = y - (25 + bob) * k, s = 13 * k;
    glow(g, pal[0], cx, cy, 24 * k, 0.55 + 0.15 * Math.sin(t * 3));
    const sh = (z: number) => [cx - s * z, cy - s * 0.95 * z, cx, cy - s * 1.25 * z, cx + s * z, cy - s * 0.95 * z, cx + s * 0.86 * z, cy + s * 0.35 * z, cx, cy + s * 1.35 * z, cx - s * 0.86 * z, cy + s * 0.35 * z];
    g.fillStyle = INK; poly(g, sh(1.2)); g.fillStyle = hurt > 0.6 ? '#ffffff' : pal[1]; poly(g, sh(1)); g.fillStyle = pal[2]; poly(g, sh(0.8));
    // 왼쪽 면은 밝게 — 결정의 두 면
    g.fillStyle = pal[0]; poly(g, [cx - s * 0.8, cy - s * 0.76, cx, cy - s, cx, cy + s * 1.08, cx - s * 0.69, cy + s * 0.28]);
    g.fillStyle = pal[1]; line(g, cx, cy - s * 0.9, cx, cy + s * 0.9, 1); line(g, cx - s * 0.5, cy - s * 0.1, cx + s * 0.5, cy - s * 0.1, 1);
    g.fillStyle = '#ffffff'; g.fillRect(R(cx - s * 0.5), R(cy - s * 0.55), 2, 2);
    const ph = (t * 0.4) % 1; if (ph < 0.25) { const q = ph / 0.25; line(g, cx - s * 0.7 + q * s * 1.2, cy - s * 0.7, cx - s * 0.9 + q * s * 1.2, cy + s * 0.3, 1); }
  }
  /** 웨이브 사이 — 적이 올 길을 흐르는 꺾쇠로 알려 준다. */
  private route(g: G, k: number, map: MapData, t: number) {
    for (const path of map.paths) {
      let len = 0; const seg: [Position, Position, number, number][] = [];
      for (let i = 1; i < path.length; i++) { const a = path[i - 1], b = path[i], d = Math.hypot(b.x - a.x, b.y - a.y); seg.push([a, b, d, len]); len += d; }
      const gap = 128, off = (t * 46) % gap;
      for (let q = off; q < len; q += gap) {
        const s = seg.find(v => q >= v[3] && q < v[3] + v[2]); if (!s) continue;
        const u = (q - s[3]) / s[2], x = s[0].x + (s[1].x - s[0].x) * u, y = s[0].y + (s[1].y - s[0].y) * u + 8;
        if (x < 40 || x > W - 40 || y < 10 || y > H - 10) continue;
        const dx = (s[1].x - s[0].x) / s[2], dy = (s[1].y - s[0].y) / s[2];
        g.globalAlpha = 0.6; 
        for (const [c, o] of [['#14101a', 1], ['#ffd0b0', 0]] as const) {
          g.fillStyle = c;
          for (const side of [-1, 1]) for (let i = 0; i < 6; i++) g.fillRect(R(x * k + dx * (4 - i) - dy * i * side), R(y * k + dy * (4 - i) + dx * i * side) + o, 2, 2);
        }
      }
    }
    g.globalAlpha = 1;
  }
  private grid(g: G, k: number) {
    g.globalAlpha = 0.28; g.fillStyle = '#161b28';
    for (let x = 1; x < 15; x++) g.fillRect(R(x * T * k), 0, 1, R(H * k));
    for (let y = 1; y < 10; y++) g.fillRect(0, R(y * T * k), R(W * k), 1);
    g.globalAlpha = 1;
  }
  /** 테라 칸 — 타입 색 마름모와 네 귀퉁이의 결정. (모양 규칙: 타원 = 포켓몬 발판, 마름모 = 테라, 네모 부스 = 시설) */
  private tera(g: G, k: number, s: { x: number; y: number }, c: string, t: number, stood: boolean) {
    const x0 = s.x * T * k, y0 = s.y * T * k, n = T * k, hi = mix(c, '#ffffff', 0.6), lo = mix(c, INK, 0.5), pu = 0.5 + 0.5 * Math.sin(t * 2 + s.x);
    const mx = x0 + n / 2, my = y0 + (stood ? n / 2 + FOOT * k : n * 0.54), rx = n * (stood ? 0.49 : 0.46), ry = n * (stood ? 0.17 : 0.4); // 누가 서 있으면 발밑에 눕는다
    // 바닥색이 비치면 풀밭 위의 불꽃 칸이 올리브색이 된다 — 타입 색을 불투명하게 깐다
    const dia = (col: string, z: number, dy = 0) => { g.fillStyle = col; poly(g, [mx, my - ry * z + dy, mx + rx * z, my + dy, mx, my + ry * z + dy, mx - rx * z, my + dy]); };
    g.globalAlpha = 0.4; dia(INK, 1.06, 3 * k); g.globalAlpha = 1;
    dia(INK, 1.04); dia(hi, 0.98); dia(lo, 0.88); dia(mix(c, lo, 0.25), 0.8); dia(mix(c, '#ffffff', 0.12 + 0.16 * pu), 0.5);
    g.fillStyle = hi; line(g, mx - rx * 0.4, my - ry * 0.12, mx - rx * 0.08, my - ry * 0.4, 1);
    const shard = (x: number, y: number, h: number, w: number, lean: number) => {
      g.fillStyle = INK; poly(g, [x - w - 1, y + 1, x + lean, y - h - 2, x + w + 1, y + 1, x, y + 3]);
      g.fillStyle = lo; poly(g, [x - w, y, x + lean, y - h, x + w, y, x, y + 2]);
      g.fillStyle = c; poly(g, [x - w, y, x + lean, y - h, x + w * 0.25, y, x, y + 2]);
      g.fillStyle = hi; line(g, x - w * 0.5, y - h * 0.2, x + lean, y - h + 1, 1);
    };
    for (const [cx, cy, l] of [[0.13, 0.24, -1], [0.87, 0.24, 1], [0.13, 0.94, -1], [0.87, 0.94, 1]]) {
      const x = x0 + n * cx, y = y0 + n * cy;
      shard(x + l * 2.5, y - 1, 7 * k, 2.4 * k, l * 2); shard(x, y, 13 * k, 3.4 * k, l);
    }
    for (let i = 0; i < 4; i++) { const ph = (t * 0.45 + hash(i + s.x * 3)) % 1; g.globalAlpha = Math.sin(ph * Math.PI); g.fillStyle = i % 2 ? '#ffffff' : hi; g.fillRect(R(x0 + n * (0.18 + 0.64 * hash(i * 5 + s.y))), R(y0 + n * (0.85 - ph * 0.7)), 1, 2); }
    g.globalAlpha = 1;
  }
  /** 프렌들리숍 — 나무 바닥과 파란 줄무늬 차양을 단 진열대. 포켓몬은 그 앞에 선다. */
  private shop(g: G, k: number, s: FacilitySpot, t: number) {
    const x = R(s.x * T * k), y = R(s.y * T * k), n = R(T * k), q = (v: number) => R(v * n);
    const box = (c: string, a: number, b: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x + q(a), y + q(b), Math.max(1, q(w)), Math.max(1, q(h))); };
    g.fillStyle = 'rgba(12,10,24,0.4)'; ellipse(g, x + n / 2, y + q(0.93), n * 0.5, n * 0.12);
    box('#6a4424', 0.05, 0.46, 0.9, 0.5); box('#a8743c', 0.07, 0.48, 0.86, 0.45);
    for (let i = 0; i < 4; i++) box('#8a5c2c', 0.07, 0.55 + i * 0.1, 0.86, 0.02);
    // 진열대
    box(INK, 0.06, 0.2, 0.88, 0.3); box('#d8b070', 0.08, 0.22, 0.84, 0.26); box('#f0d8a0', 0.08, 0.22, 0.84, 0.05); box('#8a5c2c', 0.08, 0.42, 0.84, 0.06);
    for (const [i, c] of ['#e8483c', '#4a90e8', '#a860d8', '#f0b03a'].entries()) { const cx = x + q(0.18 + i * 0.21), cy = y + q(0.3); g.fillStyle = INK; disc(g, cx, cy, 2.6); g.fillStyle = '#ffffff'; disc(g, cx, cy, 1.7); g.fillStyle = c; g.fillRect(cx - 1, cy - 2, 3, 2); }
    // 차양
    box(INK, 0.02, 0, 0.96, 0.2);
    for (let i = 0; i < 8; i++) { const c = i % 2 ? '#f4f8ff' : '#3f7ae0'; box(c, 0.04 + i * 0.115, 0.02, 0.115, 0.13); const lo = i % 2 ? '#c4d0e8' : '#2a56b0'; box(lo, 0.04 + i * 0.115, 0.13, 0.115, 0.05); }
    if (!s.occupied) { const a = Math.floor(t * 2) % 2; g.fillStyle = '#ffd45a'; const cx = x + q(0.5), cy = y + q(0.7) + a; g.fillRect(cx - 1, cy - 4, 3, 5); g.fillRect(cx - 1, cy + 3, 3, 2); }
  }
  /** 콘테스트 홀 — 분홍 막을 단 네모 무대, 바닥에 금색 별. */
  private contest(g: G, k: number, s: FacilitySpot, t: number) {
    const x = R(s.x * T * k), y = R(s.y * T * k), n = R(T * k), q = (v: number) => R(v * n);
    const box = (c: string, a: number, b: number, w: number, h: number) => { g.fillStyle = c; g.fillRect(x + q(a), y + q(b), Math.max(1, q(w)), Math.max(1, q(h))); };
    g.fillStyle = 'rgba(12,10,24,0.4)'; ellipse(g, x + n / 2, y + q(0.93), n * 0.5, n * 0.12);
    // 무대 바닥은 네모 — 타원으로 두면 포켓몬 발판과 헷갈린다
    box(INK, 0.03, 0.44, 0.94, 0.52); box('#f0a0cc', 0.05, 0.46, 0.9, 0.4); box('#f8c4e0', 0.05, 0.46, 0.9, 0.05); box('#a03a78', 0.05, 0.86, 0.9, 0.08);
    for (let i = 0; i < 6; i++) box('#ffd45a', 0.1 + i * 0.15, 0.885, 0.04, 0.03);
    box(INK, 0.05, 0.02, 0.9, 0.46); box('#5a1a48', 0.07, 0.04, 0.86, 0.42);
    for (let i = 0; i < 9; i++) { const o = Math.abs(i - 4); box(i % 2 ? '#d84a98' : '#a82c74', 0.07 + i * 0.096, 0.04, 0.096, 0.2 + o * 0.052); }
    box('#ffd45a', 0.05, 0.02, 0.9, 0.05); box('#b07818', 0.05, 0.07, 0.9, 0.025);
    for (let i = 0; i < 6; i++) { g.fillStyle = (i + Math.floor(t * 4)) % 3 ? '#fff0b0' : '#ffffff'; g.fillRect(x + q(0.12 + i * 0.15), y + q(0.045), 1, 1); }
    {
      const cx = x + n / 2, cy = y + q(0.67) + (s.occupied ? 0 : Math.floor(t * 2) % 2), star = (r: number) => poly(g, Array.from({ length: 10 }, (_, i) => { const a = -Math.PI / 2 + (i * Math.PI) / 5, z = i % 2 ? r * 0.45 : r; return [cx + Math.cos(a) * z, cy + Math.sin(a) * z * 0.85]; }).flat());
      g.fillStyle = '#a03a78'; star(q(0.19)); g.fillStyle = '#ffd45a'; star(q(0.155));
    }
  }
  private stars(g: G, k: number, s: FacilitySpot, t: number) {
    for (let i = 0; i < 3; i++) {
      const ph = (t * 0.6 + i * 0.33) % 1; if (ph > 0.8) continue;
      g.fillStyle = i % 2 ? '#ffffff' : '#ffd45a'; const x = R((s.x * T + 10 + hash(i + Math.floor(t * 0.6 + i * 0.33)) * 44) * k), y = R((s.y * T + 40 - ph * 34) * k);
      g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3);
    }
  }
  /** 배치 칸 — 놓을 수 있는 칸은 초록 모서리, 막힌 칸은 옅은 붉은 빗금. 가리키는 칸은 또렷하게. */
  private placeTiles(g: G, k: number, p: NonNullable<BoardInput['placing']>, t: number) {
    const n = R(T * k), pulse = 0.26 + 0.08 * Math.sin(t * 4);
    for (const key of p.all) {
      const [tx, ty] = key.split('-').map(Number), x = R(tx * T * k), y = R(ty * T * k), ok = p.valid.has(key);
      g.globalAlpha = ok ? pulse : 0.2; g.fillStyle = ok ? '#7fe060' : '#e05040';
      if (ok) g.fillRect(x + 2, y + 2, n - 4, n - 4);
      else for (let i = 0; i < n * 2; i += 6) line(g, x + Math.max(0, i - n), y + Math.min(n, i), x + Math.min(n, i), y + Math.max(0, i - n), 1);
      if (ok) {
        const c = 6;
        for (const [col, d] of [['#1c4a1c', 1], ['#e4ffc8', 0]] as const) {
          g.globalAlpha = d ? 0.6 : 0.95; g.fillStyle = col;
          for (const [ax, ay, sx, sy] of [[x + 2, y + 2, 1, 1], [x + n - 3, y + 2, -1, 1], [x + 2, y + n - 3, 1, -1], [x + n - 3, y + n - 3, -1, -1]]) { g.fillRect(sx > 0 ? ax : ax - c + 1, ay + d, c, 1); g.fillRect(ax + d, sy > 0 ? ay : ay - c + 1, 1, c); }
        }
      }
    }
    const x = R((p.tile.x - T / 2) * k), y = R((p.tile.y - T / 2) * k), c = p.ok ? '#d8ffb8' : '#ff8a7a';
    g.globalAlpha = 0.35; g.fillStyle = c; g.fillRect(x, y, n, n); g.globalAlpha = 1;
    g.fillStyle = INK; g.fillRect(x - 1, y - 1, n + 2, 1); g.fillRect(x - 1, y + n, n + 2, 1); g.fillRect(x - 1, y, 1, n); g.fillRect(x + n, y, 1, n);
    g.fillStyle = c; g.fillRect(x, y, n, 2); g.fillRect(x, y + n - 2, n, 2); g.fillRect(x, y, 2, n); g.fillRect(x + n - 2, y, 2, n);
  }
  private range(g: G, k: number, p: Position, r: number, t: number, col: string) {
    const x = p.x * k, y = p.y * k, rr = r * k;
    g.globalAlpha = 0.1; g.fillStyle = col; disc(g, x, y, rr);
    g.globalAlpha = 0.55; g.fillStyle = INK; dashRing(g, x, y + 1, rr, 7, 5, t * 10, 2);
    g.globalAlpha = 0.95; g.fillStyle = col; dashRing(g, x, y, rr, 7, 5, t * 10, 2); g.globalAlpha = 1;
  }
  /** 보스 발밑 — 타오르는 붉은 고리. */
  private bossRing(g: G, k: number, x: number, y: number, t: number) {
    const rx = (42 + Math.sin(t * 4) * 2) * k, ry = rx * 0.4, X = x * k, Y = y * k, f = Math.floor(t * 12);
    g.globalAlpha = 0.4; g.fillStyle = '#c01818'; ellipse(g, X, Y, rx, ry); g.globalAlpha = 1;
    g.fillStyle = '#7a0c18'; ring(g, X, Y + 1, rx, 2, 0, ry); g.fillStyle = '#ff4a2a'; ring(g, X, Y, rx, 2, 0, ry);
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + t * 0.4, h = 2 + hash(i + f) * 8 * k * (Math.sin(a) > 0 ? 1.2 : 0.8);
      g.fillStyle = hash(i * 3 + f) < 0.4 ? '#ffd040' : '#ff6a2a';
      g.fillRect(R(X + Math.cos(a) * rx), R(Y + Math.sin(a) * ry - h), 1, R(h)); 
    }
  }

  // ── 유닛 위에 얹는 것 ────────────────────────────────────────────────────
  /** 밤빛과 불빛을 유닛에도 — 이미 칠한 칸에만(source-atop) 색을 섞는다. 맵만 어둡고 유닛은 낮인 어긋남을 없앤다. */
  private relight(sf: PixelSurface, o: BoardInput, lights: FxLight[]) {
    const m = sf.main, d = sf.dpu, dim = Math.max(o.night * 0.2, o.theme.gloom * 0.26);
    m.save(); m.globalCompositeOperation = 'source-atop';
    if (dim > 0.02) { m.globalAlpha = dim; m.fillStyle = o.night > 0.1 ? '#1a2566' : '#2a1c3a'; m.fillRect(0, 0, sf.canvas.width, sf.canvas.height); }
    const a = 0.1 + dim * 0.6;
    for (const l of lights) {
      const r = l.r * 0.75 * d, x = l.x * d, y = l.y * d;
      if (r < 4 || l.a < 0.1) continue;
      const [cr, cg, cb] = rgb(l.color), gr = m.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, `rgba(${cr},${cg},${cb},1)`); gr.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
      m.globalAlpha = Math.min(0.6, a * l.a); m.fillStyle = gr; m.fillRect(x - r, y - r, r * 2, r * 2);
    }
    m.restore();
  }
  /** 체력바 — 머리 위 도트 창. 적은 다치기 전에는 숨긴다(줄지어 오는 적의 막대가 한 줄로 이어 붙던 문제). */
  private bar(sf: PixelSurface, x: number, foot: number, id: string, hp: number, max: number, bodyH: number, o: { level?: number; boss?: boolean; enemy?: boolean }) {
    const g = sf.main, p = sf.dot, mem = this.mem.get(id);
    const w = Math.max(12, R(((o.boss ? 84 : o.enemy ? 38 : 40) * sf.k))), h = o.boss ? 4 : 3;
    const lvw = o.level !== undefined ? smallNumWidth(o.level) + 3 : 0;
    const tot = w + lvw, up = Math.max(o.boss ? 60 : 38, Math.min(o.boss ? 104 : 62, bodyH)) + this.fx.lift(id);
    const X = R((x * sf.dpu) / p - tot / 2) * p, Y = Math.max(p, R(((foot - up - 7) * sf.dpu) / p) * p);
    const box = (c: string, a: number, b: number, ww: number, hh: number) => { g.fillStyle = c; g.fillRect(X + a * p, Y + b * p, ww * p, hh * p); };
    box(INK, -1, -1, tot + 2, h + 2);
    if (o.level !== undefined) { box(INK, -1, -2, lvw + 1, 9); box('#3a4468', 0, -1, lvw - 1, 7); g.fillStyle = '#ffffff'; smallNum(g, o.level, X + p, Y, p); }
    const ratio = Math.max(0, Math.min(1, hp / max)), lag = mem ? Math.max(ratio, Math.min(1, mem.lag / max)) : ratio;
    const [c, hi, lo] = ratio > 0.5 ? ['#58d058', '#b8f8a0', '#2a8a38'] : ratio > 0.25 ? ['#f0b030', '#ffe890', '#a86810'] : ['#e84838', '#ffa890', '#98201c'];
    box('#3a3040', lvw, 0, w, h);
    const lw = R(w * lag), fw = hp > 0 ? Math.max(1, R(w * ratio)) : 0;
    if (lw > fw) box('#ffffff', lvw, 0, lw, h);
    if (fw) { box(c, lvw, 0, fw, h); box(hi, lvw, 0, fw, 1); box(lo, lvw, h - 1, fw, 1); }
    if (o.boss) for (let i = 1; i < 4; i++) box(INK, lvw + R((w * i) / 4), 0, 1, h);
  }
  private badges(sf: PixelSurface, u: GamePokemon, o: BoardInput) {
    const g = sf.main, p = sf.dot, d = sf.dpu;
    if (u.heldItem) {
      const s = 13 * p, x = R((u.position.x - 31) * d), y = R((u.position.y + 31) * d) - s;
      g.fillStyle = INK; g.fillRect(x, y, s, s); g.fillStyle = '#c89838'; g.fillRect(x + p, y + p, s - 2 * p, s - 2 * p); g.fillStyle = '#39415c'; g.fillRect(x + 2 * p, y + 2 * p, s - 4 * p, s - 4 * p);
      g.font = `${R(s * 0.56)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
      g.fillText(getHeldItem(u.heldItem)?.icon ?? '🎒', x + s / 2, y + s / 2 + p * 0.5);
    }
    if (u.teraType) {
      const c = o.typeColor(u.teraType), x = R((u.position.x + 24) * d), y = R((u.position.y + 22) * d), hi = mix(c, '#ffffff', 0.55);
      const dia = (r: number, col: string) => { g.fillStyle = col; for (let i = -r; i <= r; i++) { const w = r - Math.abs(i); g.fillRect(x - w * p, y + i * p, (w * 2 + 1) * p, p); } };
      dia(6, INK); dia(5, hi); dia(4, c); g.fillStyle = '#ffffff'; g.fillRect(x - 2 * p, y - p, p, 2 * p); g.fillRect(x - p, y - 2 * p, p, p);
    }
  }
  private label(sf: PixelSurface, x: number, y: number, text: string, color: string) {
    const g = sf.main, d = sf.dpu, px = Math.max(12, R(11 * d));
    g.font = `${px}px 'Galmuri11', sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    const w = R(g.measureText(text).width / 2) + 4 * sf.dot, h = R(px / 2) + sf.dot, X = R(x * d), Y = R(y * d);
    g.fillStyle = INK; g.fillRect(X - w, Y - h, w * 2, h * 2); g.fillStyle = color; g.fillText(text, X, Y + 1);
  }
  private ghost(sf: PixelSurface, p: NonNullable<BoardInput['placing']>, e: SpriteEntry | null, t: number) {
    drawSprite(sf.main, e, p.tile.x, p.tile.y + FOOT - 4 - Math.round(Math.sin(t * 4) * 2), sf.dpu, { alpha: p.ok ? 0.85 : 0.45, gray: !p.ok });
    if (p.price) this.label(sf, Math.max(40, Math.min(W - 40, p.tile.x)), Math.max(14, p.tile.y - 44), p.price, '#ffd45a');
  }
}

const clampSpot = (p: Position): Position => ({ x: Math.max(T / 2, Math.min(W - T / 2, p.x)), y: Math.max(T / 2, Math.min(H - T / 2, p.y)) });
/** 거점 표식 자리 — 맵 밖 좌표는 안으로 당긴다. */
export const endSpots = (ps: Position[]): Position[] => ps.map(clampSpot);
