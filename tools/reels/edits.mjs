// Edit lists and scores for the Pokemon Aegis promo (assemble.mjs) — docs/promo/REELS-PLAN.md (cue sheet, the 2026-12-07 cut).
// take: capture id, cut: [start s in the take, length s]; card: cards.mjs kind (+ text, art, seconds); flash: white flash on this cue's head;
// over: transparent cards on the take; freeze: [t, frames] holds the frame at t s into the cut (the catch on a transformation);
// zoom: [fx, fy, fw] a window of a wide take (assemble.mjs); src: read the take of another aspect ('16:9' takes in the vertical cut).
//
// Song: the game's own BGM (assets-src/audio/dj-pikachu.m4a), the stretch that opens 516 s into the mix → music/aegis-open.wav
//   (node tools/reels/music-cands.mjs aegis-open:516:606). 103.99 BPM (beat 0.5770 s, bar 2.3080 s), A major all the way: pads from 519 s of
//   the mix, then the kick enters at 536.34 s of the mix — 20.34 s into the wav — and the groove holds and builds for 64 s. Quiet → drop is
//   contiguous in the mix, so there is no seam to hide. Every length below is a whole number of beats (B), so every cut sits on the grid.
import { ROLL_AT } from './shots.mjs';

const BEAT = 60 / 103.99, B = (n) => n * BEAT;
const DROP = 536.34 - 516; // seconds into aegis-open.wav where the kick comes in
const PRE = 28; // beats of quiet before the drop in the wide cut (7 bars)

// ── the vertical cut's HUD (css px of the 1920×1080 desktop frame → canvas px of 1080×1920) ─────────────────────────────────────────
// A 9:16 window of the full frame puts the board at canvas y 129–1836; the strip above it would show random pieces of the top bar, so it is
// masked and the gold · lives · wave · towers chips are pasted there whole.
const TOP_MASK = [[0, 0, 1080, 126]];
const HUD_TOP = [{ from: [1096, 4, 350, 46], to: [85, 10], scale: 2.6 }];
const game = (cx) => ({ src: '16:9w', cx, mask: TOP_MASK, hud: HUD_TOP });

// ── the roll-call: 12 species, one beat each, a generation pill under each ─────────────────────────────────────────────────────
const GENS = [1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 8, 9];
const roll = (n = 12, from = 0, extra = {}) => GENS.slice(from, from + n).map((g, i) => ({ cue: `C${from + i + 1}`, take: 'c-roll', cut: [ROLL_AT(from + i) + 0.08, B(1)], over: [{ card: 'tag', text: `${g}세대`, at: 0, seconds: B(1) }], ...extra }));

// cut points inside the takes that were set by looking at them (frame sheets, 2026-12-07 takes)
const T = {
  evo: { at: 0.75, freeze: 0.35 }, // d-evo: the click lands at 1.1 s of the take (frame 33 is the new form)
  mega: { at: 0.95, freeze: 0.35 }, // d-mega / d-gmax: the click lands at 1.3 s (frame 39)
  gmax: { at: 0.95, freeze: 0.35 },
  arena: { fight: 2.0, last: 160 / 30, card: 7.6 }, // f-arena: the fight runs 1.7 s → the last blow at frame 212; frame 213 is the board, the result card is up from 7.5 s
  boss: { near: 0.0, hit: 3.9, death: 6.83 }, // g-boss: the boss falls at 6.83 s, the wave-clear card is up from 6.97 s
};

export const EDITS = {
  main: {
    // 가로 본편 (~61 s, 106 beats)
    '16:9': [
      // pre-drop: 28 beats of pads — the story's two lines about the day the people vanished, the tagline, the first wave coming
      { cue: 'A1', take: 'a-clock', cut: [0.1, B(6)], over: [{ card: 'note', pos: 'corner', at: 0, seconds: B(6) }] },
      { cue: 'A2', take: 'a-dust', cut: [0.1, B(6)] },
      { cue: 'T', card: 'burst', text: '사람이 사라진 성도,|길목을 지키는 건|포켓몬뿐', beat: B(2), seconds: B(8) },
      { cue: 'B1', take: 'b-first', cut: [0.3, B(8)] },
      // the drop (kick at 20.34 s of the wav = 28 beats in): white flash on the volley, then the logo once (UNITE puts its logo at ~4 s)
      { cue: 'B2', take: 'b-first', cut: [0.3 + B(8), B(4)], flash: true },
      { cue: 'L', card: 'logo', seconds: B(4) },
      { cue: 'W1', card: 'word', text: '배치', art: 25, seconds: B(3) },
      ...roll(12),
      { cue: 'W2', card: 'word', text: '진화', art: 6, seconds: B(3) },
      { cue: 'D1', take: 'd-evo', cut: [T.evo.at, B(4)], freeze: [T.evo.freeze, 4] },
      { cue: 'D2', take: 'd-mega', cut: [T.mega.at, B(4)], freeze: [T.mega.freeze, 4] },
      { cue: 'D3', take: 'd-gmax', cut: [T.gmax.at, B(4)], freeze: [T.gmax.freeze, 4] },
      { cue: 'E1', take: 'e-desert', cut: [0.2, B(2)] },
      { cue: 'E2', take: 'e-snow', cut: [0.2, B(2)] },
      { cue: 'E3', take: 'e-cave', cut: [0.2, B(2)] },
      { cue: 'E4', take: 'e-water', cut: [0.2, B(2)] },
      { cue: 'W3', card: 'word', text: '대전', art: 448, seconds: B(3) },
      { cue: 'F1', take: 'f-arena', cut: [T.arena.fight, B(4)], zoom: [0.125, 0.05, 0.75] },
      { cue: 'F2', take: 'f-arena', cut: [T.arena.last, B(3)] }, // ends on the last blow
      { cue: 'F3', take: 'f-arena', cut: [T.arena.card, B(2)], zoom: [0.25, 0.5, 0.5] }, // 배틀 요약 · 승리!
      { cue: 'W4', card: 'word', text: '방어', art: 9, seconds: B(3) },
      { cue: 'G1', take: 'g-boss', cut: [T.boss.near, B(4)], zoom: [1 / 3, 0.026, 2 / 3] },
      { cue: 'G2', take: 'g-boss', cut: [T.boss.hit, B(3)], zoom: [0.42, 0.1, 0.5] },
      { cue: 'G3', take: 'g-boss', cut: [T.boss.death - 0.35, B(3)] }, // the last blow and the wave-clear card, the whole lane
      // outro: white flash, 0.2 s of silence (the score has a gap), logo + address on one screen
      { cue: 'H', card: 'wordmark', seconds: B(7), flash: true },
    ],
    // 세로 쇼츠 (~40 s): the drop lands at 2.31 s (one bar of pads, then the kick); cuts join as 3-frame dissolves (assemble: SOFT_CUT 0.1 for 9:16*)
    '9:16c': [
      { cue: 'S1', take: 'b-first', ...game(0.22), cut: [0.3 + B(4), B(4)], over: [{ card: 'note', pos: 'cornerSafe', at: 0, seconds: B(4) }] },
      { cue: 'S2', take: 'b-first', ...game(0.26), cut: [0.3 + B(8), B(4)], flash: true },
      { cue: 'A', take: 'a-dust', src: '16:9', cut: [0.1, B(4)], layout: 'mid', wf: 0.5, cx: 0.5 },
      { cue: 'T1', card: 'one', text: '사람들이 사라졌다', seconds: B(4) },
      { cue: 'W1', card: 'word', text: '배치', art: 25, seconds: B(3) },
      ...roll(6, 6, { src: '16:9w', cx: 0.5 }),
      { cue: 'W2', card: 'word', text: '진화', art: 6, seconds: B(3) },
      { cue: 'D1', take: 'd-evo', src: '16:9', cut: [T.evo.at, B(3)], freeze: [T.evo.freeze, 4], layout: 'mid', wf: 0.75 },
      { cue: 'D2', take: 'd-mega', src: '16:9', cut: [T.mega.at, B(3)], freeze: [T.mega.freeze, 4], layout: 'mid', wf: 0.75 },
      { cue: 'D3', take: 'd-gmax', src: '16:9', cut: [T.gmax.at, B(3)], freeze: [T.gmax.freeze, 4], layout: 'mid', wf: 0.75 },
      { cue: 'E1', take: 'e-desert', ...game(0.3), cut: [0.2, B(2)] },
      { cue: 'E2', take: 'e-snow', ...game(0.5), cut: [0.2, B(2)] },
      { cue: 'E3', take: 'e-cave', ...game(0.45), cut: [0.2, B(2)] },
      { cue: 'W3', card: 'word', text: '대전', art: 448, seconds: B(3) },
      { cue: 'F1', take: 'f-arena', src: '16:9', cut: [T.arena.fight, B(4)], layout: 'mid', wf: 0.74, cx: 0.5 },
      { cue: 'F2', take: 'f-arena', src: '16:9', cut: [T.arena.last, B(3)], layout: 'mid', wf: 0.74, cx: 0.5 },
      { cue: 'W4', card: 'word', text: '방어', art: 9, seconds: B(3) },
      { cue: 'G1', take: 'g-boss', ...game(0.55), cut: [T.boss.near, B(4)] },
      // the wave-clear card is wider than a 9:16 window, so the short cuts away on the last blow (into the white flash of H)
      { cue: 'G3', take: 'g-boss', ...game(0.58), cut: [T.boss.death + 0.1 - B(3), B(3)] },
      { cue: 'H', card: 'wordmark', seconds: B(7), flash: true },
    ],
  },
};

// every cut stays exactly where the beat grid puts it (no onset snapping)
for (const e of Object.values(EDITS.main).flat()) if (e.take) e.snap = false;

/** score: the song's pieces. `from` = seconds into aegis-open.wav; 'continue' = the song as if it had never stopped (after the 0.2 s gap). */
export const SCORES = {
  main: {
    '16:9': [
      { src: 'aegis-open', cue: 'A1', from: DROP - B(PRE), until: 'H', fadeIn: 0.3, fadeOut: 0.06 },
      { src: 'aegis-open', cue: 'H', at: 0.2, from: 'continue', until: 'end', fadeIn: 0.04, fadeOut: 1.8 },
    ],
    '9:16c': [
      { src: 'aegis-open', cue: 'S1', from: DROP - B(4), until: 'H', fadeIn: 0.1, fadeOut: 0.06 },
      { src: 'aegis-open', cue: 'H', at: 0.2, from: 'continue', until: 'end', fadeIn: 0.04, fadeOut: 1.6 },
    ],
  },
};
