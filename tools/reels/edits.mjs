// Edit lists and scores for the Pokemon Aegis promo (assemble.mjs) — the 2026-12-06 re-plan (docs/promo/REELS-PLAN.md + docs/promo/PREP.md).
// take: capture id, cut: [start s in the take, length s]; card: cards.mjs kind (+ text, art, seconds); flash: white flash on this cue's head;
// over: transparent cards on the take; freeze: [t, frames] holds the frame at t s into the cut (the catch on a transformation).
//
// Song: the game's own BGM (assets-src/audio/dj-pikachu.m4a), the stretch that opens 516 s into the mix → music/aegis-open.wav
//   (node tools/reels/music.mjs --name=aegis-open --from=516 --to=606 — or music-cands.mjs). 103.99 BPM (beat 0.5770 s, bar 2.3080 s), A major all
//   the way: 7 bars of pads (the breakdown starts at 519 s of the mix), then the kick enters at 536.34 s of the mix — 20.34 s into the wav — and
//   the groove holds and builds for 64 s (loudest 570–598 s). Quiet → drop is contiguous in the mix, so there is no seam to hide. Every cut
//   length below is a whole number of beats so cuts stay on the beat grid.
const BEAT = 60 / 103.99, B = (n) => n * BEAT;
const DROP = 536.34 - 516; // seconds into aegis-open.wav where the kick comes in
const PRE = 28; // beats of quiet before the drop in the wide cut (7 bars)

// ── the vertical cut's HUD pieces (css px of the 1920×1080 desktop frame → canvas px of 1080×1920) ─────────────────────────────────
// The 9:16 window of the board fills the canvas; the board itself spans canvas y 254–1678, so the dark bands above and below it carry the HUD:
// gold · lives · wave on top, the wave button and the Pokémon button below. (Boxes measured from the 1920×1080 stills; re-check on prep/*.)
const HUD = {
  gold: { from: [12, 772, 144, 104], to: [48, 70], scale: 1.9 },
  lives: { from: [164, 772, 144, 104], to: [398, 70], scale: 1.9 },
  wave: { from: [12, 884, 144, 104], to: [748, 70], scale: 1.9 },
  start: { from: [1616, 752, 140, 104], to: [150, 1710], scale: 1.9 },
  poke: { from: [1768, 752, 140, 104], to: [664, 1710], scale: 1.9 },
};
const GAME_HUD = [HUD.gold, HUD.lives, HUD.wave, HUD.start, HUD.poke];

// ── the roll-call: 12 species, one beat each, a generation pill under each ────────────────────────────────────────────────
const GENS = [1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 8, 9];
const roll = (n = 12, from = 0) => GENS.slice(from, from + n).map((g, i) => ({ cue: `C${from + i + 1}`, take: 'c-roll', cut: [B(from + i), B(1)], snap: false, over: [{ card: 'tag', text: `${g}세대`, at: 0, seconds: B(1) }] }));

export const EDITS = {
  main: {
    // 가로 본편 (~66 s, 114 beats)
    '16:9': [
      // pre-drop: 28 beats of pads — the story's two lines, the twist cards, the first enemies coming
      { cue: 'A1', take: 'a-clock', cut: [0.1, B(7)], snap: false, over: [{ card: 'note', pos: 'corner', at: 0, seconds: B(7) }] },
      { cue: 'A2', take: 'a-dust', cut: [0.1, B(7)], snap: false },
      { cue: 'T1', card: 'one', text: '사람들이 사라졌다', seconds: B(4) },
      { cue: 'T2', card: 'one', text: '남은 건, 포켓몬뿐', seconds: B(4) },
      { cue: 'B1', take: 'b-first', cut: [0, B(6)], snap: false },
      // the drop (kick at 20.34 s of the wav = 28 beats in): white flash on the volley, then the logo once (UNITE puts its logo at ~4 s)
      { cue: 'B2', take: 'b-first', cut: [B(6), B(4)], snap: false, flash: true },
      { cue: 'L', card: 'logo', seconds: B(4) },
      { cue: 'W1', card: 'word', text: '배치', art: 25, seconds: B(3) },
      ...roll(12),
      { cue: 'W2', card: 'word', text: '진화', art: 6, seconds: B(3) },
      { cue: 'D1', take: 'd-evo', cut: [0.2, B(4)], freeze: [1.0, 4], flash: true }, // freeze time: the frame of the swap (check against prep/D1)
      { cue: 'D2', take: 'd-mega', cut: [0.2, B(4)], freeze: [1.3, 4], flash: true },
      { cue: 'D3', take: 'd-gmax', cut: [0.2, B(4)], freeze: [1.3, 4], flash: true },
      { cue: 'E1', take: 'e-desert', cut: [0.2, B(3)], snap: false },
      { cue: 'E2', take: 'e-snow', cut: [0.2, B(3)], snap: false },
      { cue: 'E3', take: 'e-cave', cut: [0.2, B(3)], snap: false },
      { cue: 'E4', take: 'e-water', cut: [0.2, B(3)], snap: false },
      { cue: 'W3', card: 'word', text: '대전', art: 448, seconds: B(3) },
      { cue: 'F1', take: 'f-arena', cut: [1.0, B(6)], snap: false },
      { cue: 'F2', take: 'f-arena', cut: [8.0, B(6)], snap: false }, // the winner's screen: set from prep/F
      { cue: 'W4', card: 'word', text: '방어', art: 9, seconds: B(3) },
      { cue: 'G1', take: 'g-boss', cut: [0.0, B(4)], snap: false },
      { cue: 'G2', take: 'g-boss', cut: [B(4), B(2)], snap: false },
      { cue: 'G3', take: 'g-boss', cut: [B(6), B(6)], snap: false }, // 2 s+ on the last blow and the wave-clear card (the longest cut)
      // outro: white flash, 0.2 s of silence (the score has a gap), logo + address on one screen
      { cue: 'H', card: 'wordmark', seconds: B(7), flash: true },
    ],
    // 세로 쇼츠 (~40 s): the drop lands at 2.31 s (one bar of pads, then the kick); cuts join as 3-frame dissolves (assemble: SOFT_CUT 0.1 for 9:16*)
    '9:16c': [
      { cue: 'S1', take: 'b-first', hud: GAME_HUD, cut: [0, B(4)], snap: false, cx: 0.4, over: [{ card: 'note', pos: 'cornerSafe', at: 0, seconds: B(4) }] },
      { cue: 'S2', take: 'b-first', hud: GAME_HUD, cut: [B(4), B(4)], snap: false, cx: 0.45, flash: true },
      { cue: 'A', take: 'a-dust', cut: [0.1, B(4)], layout: 'fit' },
      { cue: 'T1', card: 'one', text: '사람들이|사라졌다', seconds: B(4) },
      { cue: 'W1', card: 'word', text: '배치', art: 25, seconds: B(3), flash: true },
      ...roll(6, 6).map((e) => ({ ...e, cut: [e.cut[0], e.cut[1]] })),
      { cue: 'W2', card: 'word', text: '진화', art: 6, seconds: B(3) },
      { cue: 'D1', take: 'd-evo', cut: [0.2, B(3)], freeze: [1.0, 4], flash: true, layout: 'fit' },
      { cue: 'D2', take: 'd-mega', cut: [0.2, B(3)], freeze: [1.3, 4], layout: 'fit' },
      { cue: 'D3', take: 'd-gmax', cut: [0.2, B(3)], freeze: [1.3, 4], layout: 'fit' },
      { cue: 'E1', take: 'e-desert', cut: [0.2, B(2)], hud: GAME_HUD, snap: false, cx: 0.5 },
      { cue: 'E2', take: 'e-snow', cut: [0.2, B(2)], hud: GAME_HUD, snap: false, cx: 0.5 },
      { cue: 'E3', take: 'e-cave', cut: [0.2, B(2)], hud: GAME_HUD, snap: false, cx: 0.5 },
      { cue: 'W3', card: 'word', text: '대전', art: 448, seconds: B(3) },
      // the arena in a vertical frame: the two halves of the grid stacked (the opponent's over mine) — boxes in 1920×1080 css px, set from prep/F
      { cue: 'F1', take: 'f-arena', cut: [1.0, B(4)], layout: 'stack', stack: [[480, 130, 480, 820], [960, 130, 480, 820]] },
      { cue: 'F2', take: 'f-arena', cut: [8.0, B(4)], layout: 'fit' },
      { cue: 'W4', card: 'word', text: '방어', art: 9, seconds: B(3) },
      { cue: 'G1', take: 'g-boss', cut: [0.0, B(4)], snap: false, cx: 0.7, hud: GAME_HUD },
      { cue: 'G3', take: 'g-boss', cut: [B(6), B(5)], snap: false, cx: 0.7, hud: GAME_HUD },
      { cue: 'H', card: 'wordmark', seconds: B(7), flash: true },
    ],
  },
};

// ── pipeline check (short): node tools/reels/capture.mjs e-desert a-dust --aspect=16:9w --dur=2 ; … --aspect=16:9 --dur=2
//    node tools/reels/assemble.mjs --edit=test [--aspect=9:16c]   — cards, tag over a take, freeze, flash, the 0.2 s gap, crop+HUD / fit / stack
EDITS.test = {
  '16:9': [
    { cue: 't1', take: 'e-desert', cut: [0, B(3)], snap: false, freeze: [0.8, 4], over: [{ card: 'tag', text: '3세대', at: 0, seconds: B(1) }] },
    { cue: 't2', card: 'one', text: '사람들이 사라졌다', seconds: B(3) },
    { cue: 't3', card: 'word', text: '배치', art: 25, seconds: B(3), flash: true },
    { cue: 't4', take: 'e-desert', cut: [0.5, B(2)], snap: false },
    { cue: 'H', card: 'wordmark', seconds: B(4), flash: true },
  ],
  '9:16c': [
    { cue: 't1', take: 'e-desert', cut: [0, B(2)], snap: false, hud: GAME_HUD },
    { cue: 't2', take: 'a-dust', cut: [0, B(2)], layout: 'fit' },
    { cue: 't3', take: 'e-desert', cut: [0.5, B(2)], layout: 'stack', stack: [[360, 143, 600, 800], [960, 143, 600, 800]] },
    { cue: 'H', card: 'wordmark', seconds: B(4), flash: true },
  ],
};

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

SCORES.test = {
  '16:9': [{ src: 'aegis-open', cue: 't1', from: DROP - B(2), until: 'H', fadeIn: 0.1, fadeOut: 0.06 }, { src: 'aegis-open', cue: 'H', at: 0.2, from: 'continue', until: 'end', fadeIn: 0.04, fadeOut: 0.8 }],
  '9:16c': [{ src: 'aegis-open', cue: 't1', from: DROP - B(2), until: 'H', fadeIn: 0.1, fadeOut: 0.06 }, { src: 'aegis-open', cue: 'H', at: 0.2, from: 'continue', until: 'end', fadeIn: 0.04, fadeOut: 0.8 }],
};
