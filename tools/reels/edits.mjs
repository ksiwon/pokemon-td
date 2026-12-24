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
const OPEN_CX = 0.16; // the opening lane: the enemies' side and two whole columns of defenders
const game = (cx) => ({ src: '16:9w', cx, mask: TOP_MASK, hud: HUD_TOP });

// ── the roll-call: one species per generation, one beat each, a generation pill under each ────────────────────────────────────────
const GENS = [1, 1, 2, 3, 3, 4, 5, 6, 7, 7, 8, 9]; // ROLL of shots.mjs, in take order
const roll = (picks, extra = {}) => picks.map((k, i) => ({ cue: `C${i + 1}`, take: 'c-roll', cut: [ROLL_AT(k) + 0.03, B(1)], use: B(1) - 0.07, over: [{ card: 'tag', text: `${GENS[k]}세대`, at: 0, seconds: B(1) }], ...extra }));
const NINE = [0, 2, 3, 5, 6, 7, 8, 10, 11]; // 1세대 → 9세대
const FIVE = [0, 3, 6, 8, 11]; // 1 · 3 · 5 · 7 · 9세대

// cut points inside the takes that were set by looking at them (frame sheets)
const T = {
  open: 0.3, // o-open: the wave is in the window from the first frame
  // s-shop: picker up 0.87 s, reroll click 1.85 s, 가디 taken 2.95 s, put down 3.75 s, the cursor on 「불꽃 (4)」 from ~4.4 s, the two
  // synergy panels (현재 시너지 · 불꽃 (4)'s four members) open at 4.8 s (frame 144)
  shop: { open: 0.72, roll: 1.15, place: 3.53, syn: 4.35 },
  rank: 0.1, // f-rank: the battle summary is up from the first frame
  // the evolutions: still frames and cuts only (user 12-08: no decorative push-ins) — the choice window with the click in it, then a hard
  // cut to a still close crop of the new form. at: the window cut; form: the close cut; click: when the click lands. Crops are [fx, fy, fw]
  // of the take (one still window, dsf 3.5): wide = 16:9 close, tall = the vertical cut's 9:16 windows on the choice and on the new form.
  // tallForm (main review 12-08: the new form sat small in the top fifth over empty ground): a narrower window (0.19 of the take) set so the
  // tower is in the middle of the frame, about half the frame wide — the tower stands near the top of the take, so the window starts at 0.
  // card (vertical): the reward card alone, in take px — the wave-clear panel is wider than a 9:16 window, and a window on the third card
  // cut its title 「웨이브 N 클리어!」 in half (main review 12-08), so the card itself is set on the blurred frame, title left out whole.
  evo: { at: 0.15, form: 1.3, click: 1.1, wide: [0.2, 0, 0.523], tallPick: [0.404, 0, 0.316], tallForm: [0.3675, 0, 0.19] },
  mega: { at: 0.3, form: 1.5, click: 1.3, wide: [0, 0.047, 0.453], card: [2766, 932, 823, 466], tallForm: [0.131, 0, 0.19] },
  gmax: { at: 0.3, form: 1.5, click: 1.3, wide: [0, 0.009, 0.491], card: [2430, 837, 823, 466], tallForm: [0.15, 0, 0.19] },
  arena: { fight: 2.42, last: 9.75 - B(3), close: [0.16, 0.3, 0.7], both: [500, 130, 890, 900] },
  rank2: { first: 0.1, next: 1.57 }, // f-rank2 jumps to the next arena's summary at 1.5 s (frame 45) // f-arena: the fight opens at 2.0 s and is won at 9.8 s (the arena closes at frame 296); `both` (px of the 1920 frame) holds both lines and the two 영역 labels for the vertical cut
  boss: { near: 0.1, hit: 0.1 + B(5), death: 0.1 + B(8) + 0.35, nearW: 7.08 - B(7), deathW: 6.98 }, // g-boss: G1 · G2 · G3 run on without a jump (a skipped second made the HP bar leap); the kill lands at 4.93 s (16:9) · 6.53 s (16:9w), the wave-clear card 0.7 s later, and the vertical cut ends before it
};
// plain facts in the game's own words (user 12-07: no slogan parallelism, no comma-cut slogans)
const TAGLINE = '포켓몬 1025마리 타워 디펜스|TFT 모드 · 8인 대전';
// the standings change: which round's table this is (the card's own round line is outside the clip) — above the table on the wide cut,
// between the chapter label and the stacked table on the vertical one, so no standings row is covered
const RANK = (text, seconds, pos = 0.015) => [{ card: 'big', text, pos, at: 0, seconds }];
// f-rank2's take (the clip at 2×, take px): the pairings, the eight-trainer table — both rounds show four pairings. For the
// vertical cut (main review 12-08: the old window cut 「현재 순위」 and the life · gold column, and left half the frame empty): the pairings
// over the whole table (panel to panel), one scale, 40 px side margins — rows ≈ 25 px type — the table set on the bottom of the safe area
// so it stays put from round 3 to round 6; first: the first-place row, outlined
const ROWS6 = { pairs: [432, 16, 1056, 472], table: [426, 512, 1066, 564], first: [460, 598, 998, 52] };
const RANK_TALL = (R) => ({ layout: 'stack', K: 1, stack: [R.table], markBox: 0, mark: R.first, band: [430, 640, 40] });
// s-shop's take (the 16:9 take at 1.5×, take px): the synergy bar and both panels — 현재 시너지 3 (불꽃 (4) 스탯 1.3배) and 불꽃 (4)'s
// four members — for the vertical cut's 시너지 cue
// the standings alone, wide cut: the pairings' survivor counts belong to that run, not to the fight shown just before
const STAND = [421 / 1920, 483 / 1080, 0.553];
const SYN = [0, 0, 775, 505];
const PICKER = [660, 370, 1562, 880]; // the 「포켓몬 선택」 panel of the same take
const STORY = (seconds) => [{ card: 'big', text: '스토리 모드', at: 0, seconds }];
/**
 * A chapter: its cuts carry the chapter's label on the footage (cards.mjs 'label'), wiped in on the first cut and held on the rest — the
 * user's rule for non-story games (2026-12-07): no black caption screens, captions sit on the game itself. The label runs a second past
 * the written cut, so beat-snapping and the vertical cut's dissolve never leave the outgoing clip without it (a one-frame dip, 12-07).
 */
const chapter = (word, cues) => cues.map((e, i) => (e.nolabel ? e : { ...e, over: [...(e.over ?? []), { card: 'label', text: e.label ?? word, pos: e.labelPos, at: 0, enter: i === 0 || (e.label ?? word) !== (cues[i - 1].label ?? word), seconds: e.labelFor ?? e.cut[1] + 1 }] }));

// User 2026-12-07: the story mode is a side mode — tower defence and TFT lead, the story comes last and short; and black caption screens
// are for story games — Aegis puts every caption on the footage. So: one single-play wave carries the opening (plain → the tagline over it
// → the drop → the logo over it), then 배치 → 시너지 → 대전 (the TFT half) → 진화 → 방어, one story scene, and the end card over the lane.
export const EDITS = {
  main: {
    // 가로 본편 (~53 s, 92 beats)
    '16:9': [
      // pre-drop: 12 beats of pads — the wave walks into six defenders; the tagline comes up over the same lane
      { cue: 'O1', take: 'o-open', cut: [T.open, B(6)], over: [{ card: 'note', pos: 'corner', at: 0, seconds: B(6) }] },
      { cue: 'T', take: 'o-open', cut: [T.open + B(6), B(6)], dim: 0.62, blur: 4, over: [{ card: 'burst', text: TAGLINE, beat: B(2), at: 0, seconds: B(6) }] },
      // the drop (kick at 20.34 s of the wav = 12 beats in): the volley, then the logo over the fight
      // a straight cut on the kick (main review 12-08: the white flash before the logo was decoration)
      { cue: 'O2', take: 'o-open', cut: [T.open + B(12), B(4)] },
      { cue: 'L', take: 'o-open', cut: [T.open + B(16), B(4)], dim: 0.5, blur: 3, over: [{ card: 'logo', at: 0, seconds: B(4) }] },
      ...chapter('배치', roll(NINE).map((e) => ({ ...e, labelPos: 0.12 }))), // over the grass: at the bottom it hid the wave
      // TFT: three cards and a reroll → the fourth fire type → 불꽃 (4) lights up and its list opens. The label says what is on screen
      // (main review 12-08): 상점 on the picker, 시너지 on the cut with the synergy bar and panels
      ...chapter('상점', [{ cue: 'P1', take: 's-shop', cut: [T.shop.open, B(4)], zoom: [0.2, 0.2, 0.6] }]), // the picker, the reroll, 가디 picked
      ...chapter('시너지', [{ cue: 'P2', take: 's-shop', cut: [T.shop.place, B(5)], zoom: [0, 0, 0.77] }]),
      // TFT: the arena fight, the last blow, eight trainers' standings
      ...chapter('8인 대전', [
        // both 「영역」 labels whole, the 「AI n VS 나」 title left out: the standings that follow come from another run, so its opponent would
        // not match; the chapter label sits between the two rows, off the units
        { cue: 'F1', take: 'f-arena', cut: [T.arena.fight, B(2)], zoom: [0.035, 0.065, 0.93], labelPos: 0.52 },
        { cue: 'F2', take: 'f-arena', cut: [T.arena.last - B(1), B(4)], zoom: T.arena.close, labelPos: 0.52 }, // close on the melee, ends on the last blow
        // 배틀 요약 of one run: round 3's standings, then the next arena's (f-rank2 jumps inside the take) — the standings move
        { cue: 'F3', take: 'f-rank2', cut: [T.rank2.first, B(2)], zoom: STAND, over: RANK('3라운드 순위', B(2)), nolabel: true },
        { cue: 'F5', take: 'f-rank2', cut: [T.rank2.next, B(3)], zoom: STAND, over: RANK('6라운드 순위', B(3)), nolabel: true },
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
        { cue: 'E1', take: 'e-desert', cut: [0.2, B(2)], labelPos: 'right' },
        { cue: 'E2', take: 'e-snow', cut: [0.2, B(2)], labelPos: 'right:0.62' },
        { cue: 'E3', take: 'e-cave', cut: [0.2, B(2)], labelPos: 'right' },
        { cue: 'E4', take: 'e-water', cut: [0.2, B(2)], labelPos: 'right' },
        { cue: 'G1', take: 'g-boss', cut: [T.boss.near, B(5)], zoom: [1 / 3, 0.026, 2 / 3], label: '보스 웨이브', labelPos: 0.66 },
        { cue: 'G2', take: 'g-boss', cut: [T.boss.hit, B(3)], zoom: [0.42, 0.1, 0.5], label: '보스 웨이브', labelPos: 0.66 },
        { cue: 'G3', take: 'g-boss', cut: [T.boss.death - 0.35, B(3)], label: '보스 웨이브', labelPos: 0.66, labelFor: 0.85 }, // the last blow and the wave-clear card, the whole lane
      ]),
      // the story mode, once and short: the stopped clock of the empty town
      { cue: 'Y', take: 'a-clock', cut: [0.1, B(5)], over: STORY(B(5)) },
      // outro: 0.2 s of silence (the score has a gap), then logo + address over the opening lane, darkened and soft — no flash (12-08)
      { cue: 'H', take: 'o-open', cut: [T.open + B(2), B(7)], dim: 0.6, blur: 6, over: [{ card: 'wordmark', at: 0, seconds: B(7) }] },
    ],
    // 세로 쇼츠 (~36 s, 62 beats): the drop lands at 2.31 s (one bar of pads, then the kick); cuts join as 3-frame dissolves (assemble: SOFT_CUT 0.1 for 9:16*)
    '9:16c': [
      // Instagram cut (REELS-INSTAGRAM.md, 12-07): the tagline is on the screen inside the first second, over the opening wave itself;
      // nothing in the top 10 %, the bottom 20 % or the right 12 % (account name, caption, buttons); every cut fills the 9:16 frame
      { cue: 'S1', take: 'o-open', ...game(OPEN_CX), cut: [T.open + B(2), B(4)], dim: 0.3, over: [{ card: 'burst', text: TAGLINE, beat: B(1), at: 0.1, seconds: B(4) - 0.1 }, { card: 'note', pos: 'leftSafe', at: B(1), seconds: B(3) }] },
      { cue: 'S2', take: 'o-open', ...game(OPEN_CX), cut: [T.open + B(6), B(4)] },
      ...chapter('배치', roll(FIVE, { src: '16:9w', cx: 0.5 })),
      // the whole picker panel at the full width (a 9:16 window cut the outer two cards in half): three cards → the reroll → 가디 picked,
      // then a 9:16 window on the lane as 가디 is put down next to the other fire types
      ...chapter('상점', [
        // the panel for one beat, then a window on the middle card and the reroll button: at the panel's full width the card text is ~15 px
        { cue: 'P1', take: 's-shop', src: '16:9', cut: [1.1, B(1)], layout: 'stack', K: 1, stack: [PICKER], band: [420, 800, 20] },
        { cue: 'P1z', take: 's-shop', src: '16:9', cut: [1.1 + B(1), B(2)], zoom: [0.416, 0.333, 0.167] },
        { cue: 'P1b', take: 's-shop', src: '16:9', cut: [T.shop.place, B(2)], cx: 0.38 },
      ]),
      // the synergy bar and both panels at the full width: the click on 「불꽃 (4)」, then 현재 시너지 (불꽃 (4) 스탯 1.3배) and the four
      // fire types (파이리 · 브케인 · 불꽃숭이 · 가디). 
      ...chapter('시너지', [{ cue: 'P2', take: 's-shop', src: '16:9', cut: [4.82, B(3)], layout: 'stack', K: 1, stack: [SYN], band: [400, 700, 40] }]),
      ...chapter('8인 대전', [
        // one unbroken cut to the last blow, both sides whole (a tighter window cut both teams at the frame's edge)
        { cue: 'F1', take: 'f-arena', src: '16:9', cut: [T.arena.last - B(3), B(6)], layout: 'stack', stack: [T.arena.both], band: [440, 388, 0] },
        // the standings of one run, round 3 then the next arena: that round's pairings over the whole table, first place outlined
        { cue: 'F3', take: 'f-rank2', src: '16:9', cut: [T.rank2.first, B(2)], ...RANK_TALL(ROWS6), over: RANK('3라운드 순위', B(2), 0.335) },
        { cue: 'F5', take: 'f-rank2', src: '16:9', cut: [T.rank2.next, B(3)], ...RANK_TALL(ROWS6), over: RANK('6라운드 순위', B(3), 0.335) },
      ]),
      ...chapter('진화', [
        // the choice (one beat: the 진화 확인 window in a 9:16 window; the reward card alone on the blurred frame), then a still 9:16 window
        // on the new form (two beats)
        { cue: 'D1', take: 'd-evo', src: '16:9', cut: [T.evo.click - 0.68, B(1)], zoom: T.evo.tallPick },
        { cue: 'D1f', take: 'd-evo', src: '16:9', cut: [T.evo.form - 0.05, B(2)], zoom: T.evo.tallForm },
        { cue: 'D2', take: 'd-mega', src: '16:9', cut: [T.mega.click - 0.74, B(1)], layout: 'stack', K: 1, stack: [T.mega.card], band: [400, 760, 90] },
        { cue: 'D2f', take: 'd-mega', src: '16:9', cut: [T.mega.form - 0.05, B(2)], zoom: T.mega.tallForm },
        { cue: 'D3', take: 'd-gmax', src: '16:9', cut: [T.gmax.click - 0.74, B(1)], layout: 'stack', K: 1, stack: [T.gmax.card], band: [400, 760, 90] },
        { cue: 'D3f', take: 'd-gmax', src: '16:9', cut: [T.gmax.form - 0.05, B(2)], zoom: T.gmax.tallForm },
      ]),
      ...chapter('웨이브', [
        { cue: 'E1', take: 'e-desert', ...game(0.3), cut: [0.2, B(2)] },
        { cue: 'G1', take: 'g-boss', ...game(0.55), cut: [T.boss.nearW, B(4)], label: '보스 웨이브', labelPos: 0.7 },
        // the wave-clear card is wider than a 9:16 window, so the short cuts away on the last blow
        { cue: 'G3', take: 'g-boss', ...game(0.58), cut: [T.boss.deathW + 0.1 - B(3), B(3)], label: '보스 웨이브', labelPos: 0.7 },
      ]),
      // no story cut on the vertical one: in a 9:16 window the dim story scene reads as an empty dark screen (main review 12-08)
      { cue: 'H', take: 'o-open', ...game(0.3), cut: [T.open + B(2), B(7)], dim: 0.6, blur: 8, over: [{ card: 'wordmark', at: 0, seconds: B(7) }] },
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
