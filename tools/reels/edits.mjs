// Edit lists and scores for the Pokemon Aegis promo (assemble.mjs) — docs/promo/REELS-PLAN.md (cue sheet, the 2026-12-07 re-cut).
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
const PRE = 12; // beats of quiet before the drop in the wide cut (3 bars)

// ── the vertical cut's HUD (css px of the 1920×1080 desktop frame → canvas px of 1080×1920) ─────────────────────────────────────────
// A 9:16 window of the full frame puts the board at canvas y 129–1836; the strip above it would show random pieces of the top bar, so it is
// masked and the gold · lives · wave · towers chips are pasted there whole.
const TOP_MASK = [[0, 0, 1080, 126]];
const HUD_TOP = [{ from: [1096, 4, 350, 46], to: [85, 10], scale: 2.6 }];
const game = (cx) => ({ src: '16:9w', cx, mask: TOP_MASK, hud: HUD_TOP });

// ── the roll-call: one species per generation, one beat each, a generation pill under each ────────────────────────────────────────
const GENS = [1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 8, 9]; // ROLL of shots.mjs, in take order
const roll = (picks, extra = {}) => picks.map((k, i) => ({ cue: `C${i + 1}`, take: 'c-roll', cut: [ROLL_AT(k) + 0.08, B(1)], over: [{ card: 'tag', text: `${GENS[k]}세대`, at: 0, seconds: B(1) }], ...extra }));
const NINE = [0, 2, 3, 5, 6, 7, 8, 10, 11]; // 1세대 → 9세대
const FIVE = [0, 3, 6, 8, 11]; // 1 · 3 · 5 · 7 · 9세대

// cut points inside the takes that were set by looking at them (frame sheets)
const T = {
  open: 0.3, // o-open: the wave is in the window from the first frame
  shop: { open: 0.4, roll: 1.15, place: 3.55 }, // s-shop: picker up 0.75 s, reroll click 1.85 s, 가디 taken 2.95 s, put down 3.75 s, synergy list 4.8 s
  rank: 0.1, // f-rank: the battle summary is up from the first frame
  // the evolutions: still frames and cuts only (user 12-08: no decorative push-ins) — the choice window with the click in it, then a hard
  // cut to a still close crop of the new form. at: the window cut; form: the close cut; click: when the click lands. Crops are [fx, fy, fw]
  // of the take (one still window, dsf 3.5): wide = 16:9 close, tall = the vertical cut's 9:16 windows on the choice and on the new form.
  evo: { at: 0.15, form: 1.3, click: 1.1, wide: [0.2, 0, 0.523], tallPick: [0.404, 0, 0.316], tallForm: [0.303, 0, 0.316] },
  mega: { at: 0.3, form: 1.5, click: 1.3, wide: [0, 0.047, 0.453], tallPick: [0.577, 0, 0.316], tallForm: [0.068, 0, 0.316] },
  gmax: { at: 0.3, form: 1.5, click: 1.3, wide: [0, 0.009, 0.491], tallPick: [0.553, 0, 0.316], tallForm: [0.088, 0, 0.316] },
  arena: { fight: 2.0, last: 165 / 30 - B(3), close: [0.27, 0.16, 0.48], tall: [0.38, 0.1, 0.24] },
  rank2: { first: 0.1, next: 1.57 }, // f-rank2 jumps to the next arena's summary at 1.5 s (frame 45) // f-arena: the fight opens at 2.0 s (frame 60), the last blow lands at frame 239, frame 242 is the board again
  boss: { near: 0.0, hit: 2.9, death: 5.83, deathW: 6.19 }, // g-boss (grid-free retake): the wave-clear card is up from 5.97 s (16:9) · 6.33 s (16:9w)
};
// plain facts in the game's own words (user 12-07: no slogan parallelism, no comma-cut slogans)
const TAGLINE = '포켓몬 1025마리 타워 디펜스|TFT 모드 · 8인 대전';
// Kingdom Rush 5's enemy roll call names the threat on the footage itself (bottom centre, ~1.3 s): the boss cut gets the same caption
const BOSS = (seconds) => [{ card: 'big', text: '보스 웨이브', pos: 'bottom', at: 0.3, seconds }];
// the standings change: which round's table this is (the card's own round line is outside the clip) — above the table on the wide cut,
// between the chapter label and the stacked table on the vertical one, so no standings row is covered
const RANK = (text, seconds, pos = 0.015) => [{ card: 'big', text, pos, at: 0, seconds }];
// f-rank2's take (the clip at 2×): the pairings, the eight-trainer table — round 3 shows three pairings, round 6 four
// the table alone (「현재 순위」 to row 8, name to life) and its first row, for the vertical cut
const ROWS3 = { box: [458, 492, 906, 500], first: [462, 540, 898, 50] }, ROWS6 = { box: [458, 552, 906, 500], first: [462, 600, 898, 50] };
const STORY = (seconds) => [{ card: 'big', text: '스토리 모드', at: 0, seconds }];
/**
 * A chapter: its cuts carry the chapter's label on the footage (cards.mjs 'label'), wiped in on the first cut and held on the rest — the
 * user's rule for non-story games (2026-12-07): no black caption screens, captions sit on the game itself. The label runs a second past
 * the written cut, so beat-snapping and the vertical cut's dissolve never leave the outgoing clip without it (a one-frame dip, 12-07).
 */
const chapter = (word, cues) => cues.map((e, i) => (e.nolabel ? e : { ...e, over: [...(e.over ?? []), { card: 'label', text: word, at: 0, enter: i === 0, seconds: e.cut[1] + 1 }] }));

// User 2026-12-07: the story mode is a side mode — tower defence and TFT lead, the story comes last and short; and black caption screens
// are for story games — Aegis puts every caption on the footage. So: one single-play wave carries the opening (plain → the tagline over it
// → the drop → the logo over it), then 배치 → 시너지 → 대전 (the TFT half) → 진화 → 방어, one story scene, and the end card over the lane.
export const EDITS = {
  main: {
    // 가로 본편 (~53 s, 92 beats)
    '16:9': [
      // pre-drop: 12 beats of pads — the wave walks into six defenders; the tagline comes up over the same lane
      { cue: 'O1', take: 'o-open', cut: [T.open, B(6)], over: [{ card: 'note', pos: 'corner', at: 0, seconds: B(6) }] },
      { cue: 'T', take: 'o-open', cut: [T.open + B(6), B(6)], dim: 0.45, over: [{ card: 'burst', text: TAGLINE, beat: B(2), at: 0, seconds: B(6) }] },
      // the drop (kick at 20.34 s of the wav = 12 beats in): white flash on the volley, then the logo over the fight
      { cue: 'O2', take: 'o-open', cut: [T.open + B(12), B(4)], flash: true },
      { cue: 'L', take: 'o-open', cut: [T.open + B(16), B(4)], dim: 0.5, blur: 3, over: [{ card: 'logo', at: 0, seconds: B(4) }] },
      ...chapter('배치', roll(NINE)),
      // TFT: three cards and a reroll → the fourth fire type → 불꽃 (4) lights up and its list opens
      ...chapter('시너지', [
        { cue: 'P1', take: 's-shop', cut: [T.shop.open, B(4)], zoom: [0.2, 0.2, 0.6] }, // the picker, the reroll, 가디 picked
        { cue: 'P2', take: 's-shop', cut: [T.shop.place - 0.25, B(5)], zoom: [0, 0, 0.68] },
      ]),
      // TFT: the arena fight, the last blow, eight trainers' standings
      ...chapter('8인 대전', [
        // the window starts at the top so the 「당신 VS AI 3」 title stays whole (main-session review 12-07: it was cut in half)
        { cue: 'F1', take: 'f-arena', cut: [T.arena.fight, B(3)], zoom: [0.11, 0, 0.78] },
        { cue: 'F2', take: 'f-arena', cut: [T.arena.last, B(3)], zoom: T.arena.close }, // close on the melee, ends on the last blow
        // 배틀 요약 of one run: round 3's standings, then the next arena's (f-rank2 jumps inside the take) — the standings move
        { cue: 'F3', take: 'f-rank2', cut: [T.rank2.first, B(2)], over: RANK('3라운드 순위', B(2)) },
        { cue: 'F5', take: 'f-rank2', cut: [T.rank2.next, B(3)], over: RANK('6라운드 순위', B(3)) },
      ]),
      ...chapter('진화', [
        { cue: 'D1', take: 'd-evo', cut: [T.evo.at, B(2)] },
        { cue: 'D1f', take: 'd-evo', cut: [T.evo.form, B(2)], zoom: T.evo.wide },
        { cue: 'D2', take: 'd-mega', cut: [T.mega.at, B(2)] },
        { cue: 'D2f', take: 'd-mega', cut: [T.mega.form, B(2)], zoom: T.mega.wide },
        { cue: 'D3', take: 'd-gmax', cut: [T.gmax.at, B(2)] },
        { cue: 'D3f', take: 'd-gmax', cut: [T.gmax.form, B(2)], zoom: T.gmax.wide },
      ]),
      ...chapter('웨이브', [
        { cue: 'E1', take: 'e-desert', cut: [0.2, B(2)] },
        { cue: 'E2', take: 'e-snow', cut: [0.2, B(2)] },
        { cue: 'E3', take: 'e-cave', cut: [0.2, B(2)] },
        { cue: 'E4', take: 'e-water', cut: [0.2, B(2)] },
        { cue: 'G1', take: 'g-boss', cut: [T.boss.near, B(5)], zoom: [1 / 3, 0.026, 2 / 3], over: BOSS(B(5) - 0.3) },
        { cue: 'G2', take: 'g-boss', cut: [T.boss.hit, B(3)], zoom: [0.42, 0.1, 0.5] },
        { cue: 'G3', take: 'g-boss', cut: [T.boss.death - 0.35, B(3)] }, // the last blow and the wave-clear card, the whole lane
      ]),
      // the story mode, once and short: the stopped clock of the empty town
      { cue: 'Y', take: 'a-clock', cut: [0.1, B(5)], over: STORY(B(5)) },
      // outro: white flash, 0.2 s of silence (the score has a gap), logo + address over the opening lane, darkened and soft
      { cue: 'H', take: 'o-open', cut: [T.open + B(2), B(7)], dim: 0.6, blur: 6, flash: true, over: [{ card: 'wordmark', at: 0, seconds: B(7) }] },
    ],
    // 세로 쇼츠 (~36 s, 62 beats): the drop lands at 2.31 s (one bar of pads, then the kick); cuts join as 3-frame dissolves (assemble: SOFT_CUT 0.1 for 9:16*)
    '9:16c': [
      // Instagram cut (REELS-INSTAGRAM.md, 12-07): the tagline is on the screen inside the first second, over the opening wave itself;
      // nothing in the top 10 %, the bottom 20 % or the right 12 % (account name, caption, buttons); every cut fills the 9:16 frame
      { cue: 'S1', take: 'o-open', ...game(0.3), cut: [T.open + B(2), B(4)], dim: 0.3, over: [{ card: 'burst', text: TAGLINE, beat: B(1), at: 0.1, seconds: B(4) - 0.1 }, { card: 'note', pos: 'leftSafe', at: B(1), seconds: B(3) }] },
      { cue: 'S2', take: 'o-open', ...game(0.3), cut: [T.open + B(6), B(4)], flash: 0.15 },
      ...chapter('배치', roll(FIVE, { src: '16:9w', cx: 0.5 })),
      ...chapter('시너지', [
        // a 9:16 window on the picker: the middle card (가디 after the reroll) and the reroll button under the cursor
        { cue: 'P1', take: 's-shop', src: '16:9', cut: [T.shop.open, B(4)], cx: 0.5 },
        // a full-height 9:16 window on the left edge: the synergy chips, the 「불꽃 (4)」 list (파이리 · 브케인 · 불꽃숭이 · 가디), the board's
        // left side. The chapter label (top-left) would sit on the list, so this cut goes without it — P1 has just shown it
        { cue: 'P2', take: 's-shop', src: '16:9', cut: [T.shop.place - 0.25, B(4)], cx: 0.04, nolabel: true },
      ]),
      ...chapter('8인 대전', [
        { cue: 'F1', take: 'f-arena', src: '16:9', cut: [T.arena.fight, B(3)], cx: 0.5 },
        { cue: 'F2', take: 'f-arena', src: '16:9', cut: [T.arena.last, B(3)], zoom: T.arena.tall }, // close on the melee, ends on the last blow
        // the standings of one run, round 3 then the next arena: only the eight rows (name · life, the gold column left out) at the full
        // width, first place outlined
        { cue: 'F3', take: 'f-rank2', src: '16:9', cut: [T.rank2.first, B(2)], layout: 'stack', K: 1, stack: [ROWS3.box], mark: ROWS3.first, margin: 300, over: RANK('3라운드 순위', B(2), 0.175) },
        { cue: 'F5', take: 'f-rank2', src: '16:9', cut: [T.rank2.next, B(3)], layout: 'stack', K: 1, stack: [ROWS6.box], mark: ROWS6.first, margin: 300, over: RANK('6라운드 순위', B(3), 0.175) },
      ]),
      ...chapter('진화', [
        // a still 9:16 window on the choice (the card and the click, one beat), then a still 9:16 window on the new form (two beats)
        { cue: 'D1', take: 'd-evo', src: '16:9', cut: [T.evo.click - 0.5, B(1)], zoom: T.evo.tallPick },
        { cue: 'D1f', take: 'd-evo', src: '16:9', cut: [T.evo.form - 0.05, B(2)], zoom: T.evo.tallForm },
        { cue: 'D2', take: 'd-mega', src: '16:9', cut: [T.mega.click - 0.5, B(1)], zoom: T.mega.tallPick },
        { cue: 'D2f', take: 'd-mega', src: '16:9', cut: [T.mega.form - 0.05, B(2)], zoom: T.mega.tallForm },
        { cue: 'D3', take: 'd-gmax', src: '16:9', cut: [T.gmax.click - 0.5, B(1)], zoom: T.gmax.tallPick },
        { cue: 'D3f', take: 'd-gmax', src: '16:9', cut: [T.gmax.form - 0.05, B(2)], zoom: T.gmax.tallForm },
      ]),
      ...chapter('웨이브', [
        { cue: 'E1', take: 'e-desert', ...game(0.3), cut: [0.2, B(2)] },
        { cue: 'G1', take: 'g-boss', ...game(0.55), cut: [T.boss.near, B(4)], over: BOSS(B(4) - 0.3) },
        // the wave-clear card is wider than a 9:16 window, so the short cuts away on the last blow
        { cue: 'G3', take: 'g-boss', ...game(0.58), cut: [T.boss.deathW + 0.1 - B(3), B(3)] },
      ]),
      // no story cut on the vertical one: in a 9:16 window the dim story scene reads as an empty dark screen (main review 12-08)
      { cue: 'H', take: 'o-open', ...game(0.3), cut: [T.open + B(2), B(7)], dim: 0.6, blur: 8, flash: 0.15, over: [{ card: 'wordmark', at: 0, seconds: B(7) }] },
    ],
  },
};

// every cut stays exactly where the beat grid puts it (no onset snapping)
for (const e of Object.values(EDITS.main).flat()) if (e.take) e.snap = false;

/** score: the song's pieces. `from` = seconds into aegis-open.wav; 'continue' = the song as if it had never stopped (after the 0.2 s gap). */
export const SCORES = {
  main: {
    '16:9': [
      { src: 'aegis-open', cue: 'O1', from: DROP - B(PRE), until: 'H', fadeIn: 0.3, fadeOut: 0.06 },
      { src: 'aegis-open', cue: 'H', at: 0.2, from: 'continue', until: 'end', fadeIn: 0.04, fadeOut: 1.8 },
    ],
    '9:16c': [
      { src: 'aegis-open', cue: 'S1', from: DROP - B(4), until: 'H', fadeIn: 0.1, fadeOut: 0.06 },
      { src: 'aegis-open', cue: 'H', at: 0.2, from: 'continue', until: 'end', fadeIn: 0.04, fadeOut: 1.6 },
    ],
  },
};
