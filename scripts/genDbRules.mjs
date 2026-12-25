// scripts/genDbRules.mjs — database.rules.json 의 긴 식을 만든다.  실행: npm run rules:gen
//
// RTDB 규칙에는 반복문도 함수도 없다. "살아 있는 사람이 한 명 이하인가" 같은 조건은 자리 24칸을 전부
// 펼쳐 써야 해서, 손으로 고치면 한 칸을 빠뜨려도 눈에 띄지 않는다. 그런 식만 여기서 만들어 넣는다.
// 짧은 규칙(길이·타입·화이트리스트)은 여전히 database.rules.json 에서 직접 고친다.
//
// 무엇을 왜 막는지는 docs/MULTIPLAYER_RULES.md, 시험은 scripts/rulesCheck.mjs(에뮬레이터)와
// sim/multi2/rules.sim.ts(오프라인 평가기).
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../database.rules.json');

const range = (a, b) => Array.from({ length: b - a }, (_, i) => a + i);
const and = (...xs) => xs.flat().join(' && ');
const or = (...xs) => `(${xs.flat().join(' || ')})`;
const p = (x) => `(${x})`;

/** 사람은 방 정원(8) 안에서만 생긴다. 8번 뒤는 이탈 자리를 이어받은 AI뿐이다(players/$i 규칙). */
const HUMAN_SEATS = range(0, 8);
const ALL_SEATS = range(0, 24);
/** battleResults 에 동시에 남는 결과: 지난 배틀 ≤4 + 이번 배틀 ≤4. 여유를 둔다. */
const RESULT_SLOTS = range(0, 12);
const MATCH_SLOTS = range(0, 4);

// 클라이언트 상수와 짝이 맞아야 한다(rules.sim.ts 가 대조한다).
const WAIT_MIN_MS = 7000;      // 준비 시간은 적어도 이만큼 뒤로 적는다(클라이언트는 10초). 왕복 3초까지 봐준다.
const WAIT_MAX_MS = 20000;     // 10초보다 넉넉히. 끝없이 미뤄 판을 세우는 것을 막는다.
const PREP_MAX_MS = 75000;     // 첫 준비 60초
const EARLY_MS = 1000;         // 서버 시각 보정 오차. 일찍 보낸 쓰기는 거절되고 200ms 뒤 다시 온다.
const MAX_LIFE_LOSS = 9;       // 3 + 상대 생존 6 (battleRewards.ts)
const MAX_GOLD = 500;

// ─── 자주 쓰는 조각 ─────────────────────────────────────────────────────────
const ROOM = "root.child('rooms').child($roomId)";
const GS = "root.child('gameStates').child($roomId)";            // 쓰기 **전** 게임 상태
const isMember = "data.child('memberIds').child(auth.uid).exists()";
const isHost = "data.child('hostId').val() === auth.uid";
const isWaiting = "data.child('status').val() === 'waiting'";
const offline = (uid) => {
  const e = `root.child('presence').child($roomId).child(${uid})`;
  return `(${e}.child('online').val() === false && (!${e}.child('lastSeen').isNumber() || ${e}.child('lastSeen').val() <= now - 60000))`;
};

const seatDead = (i) => `${GS}.child('players/${i}/isAlive').val() !== true`;
const seatUid = (i) => `${GS}.child('players/${i}/userId').val()`;
/** 나 말고 살아 있는 사람이 없다(AI는 세지 않는다). 게임 상태가 없으면 참. */
const noOtherHumanAlive = and(HUMAN_SEATS.map(i => or(seatDead(i), `${seatUid(i)} === auth.uid`, `${seatUid(i)}.beginsWith('ai_')`)));
const noHumanAlive = and(HUMAN_SEATS.map(i => or(seatDead(i), `${seatUid(i)}.beginsWith('ai_')`)));
const noneAlive = (seats) => and(seats.map(seatDead));
/** 살아 있는 자리가 하나 이하 — 반으로 갈라 "한쪽은 0, 다른 쪽은 1 이하"로 센다(쌍을 전부 펼치지 않으려고). */
const atMostOneAlive = (seats) => {
  if (seats.length <= 1) return 'true';
  const mid = seats.length >> 1, l = seats.slice(0, mid), r = seats.slice(mid);
  const side = (a, b) => p(b.length > 1 ? and(noneAlive(a), atMostOneAlive(b)) : noneAlive(a));
  return or(side(l, r), side(r, l));
};
/** GameLayout 의 종료 조건과 같다: 남은 자리가 하나 이하이거나, 살아 있는 사람이 없다. */
const gameOver = or(p(noHumanAlive), p(and(atMostOneAlive(HUMAN_SEATS), noneAlive(range(8, 24)))));

// ─── rooms ──────────────────────────────────────────────────────────────────
const joinBranch = (old) => {
  // 비멤버의 대기방 입장 — 예전 식을 그대로 쓴다. 마지막 || 가지다.
  const at = old.indexOf("(data.child('status').val() === 'waiting' && newData.child('status').val() === 'waiting'");
  if (at < 0) throw new Error('rooms .write 에서 입장 가지를 찾지 못했다');
  return old.slice(at, -1);
};
const roomWrite = (old) => 'auth != null && ' + or(
  "(!data.exists() && newData.child('hostId').val() === auth.uid)",
  `(newData.exists() && ${isMember})`,
  "(!newData.exists() && data.child('createdAt').isNumber() && data.child('createdAt').val() < (now - 10800000))",
  p(and('!newData.exists()', isMember, or(
    p(and(isWaiting, isHost)),
    "data.child('status').val() === 'finished'",
    p(and("data.child('status').val() !== 'waiting'", noOtherHumanAlive)),
  ))),
  joinBranch(old),
);

const roomPlayerUid = (i) => `data.child('players/${i}/userId').val()`;
/** 명단의 남은 사람은 그대로 있어야 한다. 나간 사람 뒤 칸은 앞으로 당겨지므로 자기 칸 이하를 전부 본다. */
const seatKept = (i) => or(
  `!data.child('players/${i}').exists()`, `data.child('players/${i}/isAI').val() === true`, `${roomPlayerUid(i)} === auth.uid`,
  p(and(isWaiting, isHost)),
  range(0, i + 1).map(j => `newData.child('players/${j}/userId').val() === ${roomPlayerUid(i)}`),
  offline(roomPlayerUid(i)),
);
const memberKept = (uid) => or(`!data.child('memberIds').child(${uid}).exists()`, `newData.child('memberIds').child(${uid}).exists()`);
const roomValidate = "!newData.exists() || " + p(and(
  "newData.hasChildren(['id','hostId','createdAt'])",
  or('!data.exists()', p(and(
    "newData.child('hostId').val() === data.child('hostId').val()",
    "newData.child('id').val() === data.child('id').val()",
    "newData.child('createdAt').val() === data.child('createdAt').val()",
    or("!data.child('status').exists()", "newData.child('status').exists()"),
    HUMAN_SEATS.map(seatKept),
    or(p(and(isWaiting, or(isHost, p(and(HUMAN_SEATS.map(i => or(
      `!data.child('players/${i}').exists()`, `data.child('players/${i}/isAI').val() === true`, memberKept(roomPlayerUid(i)),
    ))))))),
    p(and("data.child('status').val() !== 'waiting'", HUMAN_SEATS.map(i => or(
      `!${GS}.child('players/${i}/userId').exists()`, memberKept(seatUid(i)),
    ))))),
  ))),
  "(!newData.child('name').exists() || (newData.child('name').isString() && newData.child('name').val().length <= 100))",
));

const statusValidate = and(
  'newData.isString()', 'newData.val().matches(/^(waiting|starting|playing|finished)$/)',
  or('!data.exists()', 'newData.val() === data.val()',
    p(and("data.val() === 'waiting'", `${ROOM}.child('hostId').val() === auth.uid`)),
    p(and("data.val() !== 'waiting'", "data.val() !== 'finished'", "newData.val() !== 'waiting'",
      or("newData.val() !== 'finished'", gameOver)))),
);

// ─── gameStates ─────────────────────────────────────────────────────────────
const same = (k) => `newData.child('${k}').val() === data.child('${k}').val()`;
const from = (x) => `data.child('currentPhase').val() === '${x}'`;
const to = (x) => `newData.child('currentPhase').val() === '${x}'`;
const waitWithin = (max) => and("newData.child('phaseEndTime').isNumber()",
  `newData.child('phaseEndTime').val() >= now + ${WAIT_MIN_MS}`, `newData.child('phaseEndTime').val() <= now + ${max}`);
const waitOver = and("data.child('phaseEndTime').isNumber()", `data.child('phaseEndTime').val() <= now + ${EARLY_MS}`);
const allCompleted = and(ALL_SEATS.map(i => or(
  `newData.child('players/${i}/isAlive').val() !== true`, `newData.child('players/${i}/waveCompleted').val() === true`)));
const round = "newData.child('currentRound').val()";

const phaseStep = or(
  // 같은 페이즈 안에서는 시계와 대진표를 건드리지 않는다.
  p(and(same('currentPhase'), same('phaseEndTime'), same('battleStartTime'),
    MATCH_SLOTS.map(m => or(`!data.child('roundMatchups/matches/${m}').exists()`, `newData.child('roundMatchups/matches/${m}').exists()`)))),
  p(and(from('loading'), to('waiting_wave'), waitWithin(PREP_MAX_MS))),
  p(and(from('waiting_wave'), to('wave'), waitOver, `${round} === data.child('currentRound').val() + 1`)),
  p(and(from('wave'), waitWithin(WAIT_MAX_MS), or(
    p(and(to('waiting_battle'), `${round} > 0`, `${round} % 3 === 0`)),
    p(and(to('waiting_wave'), or(`${round} === 0`, `${round} % 3 !== 0`))),
  ), allCompleted)),
  p(and(from('waiting_battle'), to('battle'), waitOver, `newData.child('roundMatchups/roundNumber').val() === ${round}`,
    "newData.child('battleStartTime').isNumber()", "newData.child('battleStartTime').val() >= now - 60000", "newData.child('battleStartTime').val() <= now + 10000")),
  p(and(from('battle'), to('waiting_wave'), waitWithin(WAIT_MAX_MS))),
);
const gsValidate = and(
  "newData.hasChildren(['roomId','players','currentRound','currentPhase'])",
  ALL_SEATS.map(i => or(`!data.child('players/${i}').exists()`, `newData.child('players/${i}').exists()`)),
  ALL_SEATS.map(i => or(`!data.child('rankings/${i}').exists()`, `newData.child('rankings/${i}').exists()`)),
  or('!data.exists()', phaseStep),
);
const currentRoundValidate = and('newData.isNumber()', 'newData.val() >= 0', or('!data.exists()', 'newData.val() === data.val()',
  p(and('newData.val() === data.val() + 1', "data.parent().child('currentPhase').val() === 'waiting_wave'", "newData.parent().child('currentPhase').val() === 'wave'"))));

/** 시작할 때는 모두 같은 조건이다 — 방장이 한 사람만 라이프 1로 두고 시작하지 못하게. */
const freshSeat = and(`!${GS}.exists()`, '$i.matches(/^[0-7]$/)', "newData.child('isAlive').val() === true",
  "newData.child('lives').val() === newData.parent().child('0/lives').val()",
  "newData.child('money').val() === newData.parent().child('0/money').val()", "!newData.child('rewardLedger').exists()");
const seatValidate = (old) => {
  const plain = `(!${GS}.exists() || `;
  if (old.includes(plain)) return old.replace(plain, `((${freshSeat}) || `);
  if (old.includes(freshSeat)) return old;
  throw new Error('players/$i .validate 에서 생성 가지를 찾지 못했다');
};

// 대진표는 배틀에 들어갈 때 한 번 적는다.
const enteringBattle = `(${GS}.child('currentPhase').val() === 'waiting_battle' && UP.child('currentPhase').val() === 'battle')`;
const frozenAfterDraw = (base, up) => and(base, or('newData.val() === data.val()', enteringBattle.replace('UP', up)));
const isId = 'newData.isString() && newData.val().length <= 128 && newData.val().matches(/^[-A-Za-z0-9_]+$/)';
const UP = (n) => 'newData' + '.parent()'.repeat(n);

const resultUp = UP(2);
const pairInDraw = or(MATCH_SLOTS.flatMap(m => [['player1Id', 'player2Id'], ['player2Id', 'player1Id']].map(([a, b]) => p(and(
  `newData.child('player1Id').val() === ${resultUp}.child('roundMatchups/matches/${m}/${a}').val()`,
  `newData.child('player2Id').val() === ${resultUp}.child('roundMatchups/matches/${m}/${b}').val()`)))));
const sameResult = p(and('data.exists()', ['roundNumber', 'player1Id', 'player2Id', 'winnerId'].map(same)));
const resultValidate = and('$n.matches(/^[0-9]+$/)', '$n.length <= 3', or(sameResult, p(and(
  // 이번 배틀에서 이미 적힌 결과는 배틀이 끝날 때까지 바꾸지 못한다(끝날 때는 지난 결과를 잘라내며 칸이 당겨진다).
  or('!data.exists()', `data.child('roundNumber').val() !== ${resultUp}.child('currentRound').val()`, `${resultUp}.child('currentPhase').val() !== 'battle'`),
  `${GS}.child('currentPhase').val() === 'battle'`,
  `newData.child('roundNumber').val() === ${resultUp}.child('currentRound').val()`,
  or("newData.child('winnerId').val() === newData.child('player1Id').val()", "newData.child('winnerId').val() === newData.child('player2Id').val()"),
  pairInDraw))));

const ledgerUp = UP(3);
const me = "newData.parent().child('userId').val()";
const res = (n, k) => `${ledgerUp}.child('battleResults/${n}/${k}').val()`;
const wonNow = or(RESULT_SLOTS.map(n => p(and(`${res(n, 'roundNumber')} === newData.child('round').val()`, `${res(n, 'winnerId')} === ${me}`))));
const lostNow = or(RESULT_SLOTS.map(n => p(and(`${res(n, 'roundNumber')} === newData.child('round').val()`, `${res(n, 'winnerId')} !== ${me}`,
  or(`${res(n, 'player1Id')} === ${me}`, `${res(n, 'player2Id')} === ${me}`)))));
const L = "newData.child('lives').val()", L0 = "data.child('lives').val()", G = "newData.child('gold').val()", G0 = "data.child('gold').val()";
const had = 'data.exists()', none = '!data.exists()';
const ledgerValidate = and("newData.hasChildren(['gold','lives','round'])", "newData.child('gold').isNumber()", "newData.child('lives').isNumber()", "newData.child('round').isNumber()",
  or(p(and(had, same('gold'), same('lives'), same('round'))),
    p(and(`${GS}.child('currentPhase').val() === 'battle'`, `newData.child('round').val() === ${ledgerUp}.child('currentRound').val()`,
      or(p(and(none, "newData.child('round').val() >= 1", `${G} >= 0`, `${G} <= ${MAX_GOLD}`, `${L} <= 0`, `${L} >= -${MAX_LIFE_LOSS}`)),
        p(and(had, "data.child('gold').isNumber()", "data.child('lives').isNumber()", "data.child('round').isNumber()", "newData.child('round').val() > data.child('round').val()",
          `${G} - ${G0} >= 0`, `${G} - ${G0} <= ${MAX_GOLD}`, `${L} - ${L0} <= 0`, `${L} - ${L0} >= -${MAX_LIFE_LOSS}`))),
      or(`${me}.beginsWith('ai_')`,
        p(and(or(p(and(none, `${L} === 0`)), p(and(had, `${L} === ${L0}`))), wonNow)),
        p(and(or(p(and(none, `${L} < 0`)), p(and(had, `${L} < ${L0}`))), lostNow)))))));

// ─── 써 넣기 ────────────────────────────────────────────────────────────────
const json = JSON.parse(readFileSync(FILE, 'utf8'));
const room = json.rules.rooms.$roomId, gs = json.rules.gameStates.$roomId, seat = gs.players.$i;
room['.write'] = roomWrite(room['.write']);
room['.validate'] = roomValidate;
room.status['.validate'] = statusValidate;
// AI 표시는 id 접두어와 늘 같다 — 남을 AI로 표시해 명단에서 빼는 길을 막는다.
room.players.$i.isAI['.validate'] = "newData.isBoolean() && newData.parent().child('userId').isString() && newData.val() === newData.parent().child('userId').val().beginsWith('ai_')";
gs['.validate'] = gsValidate;
gs.currentRound['.validate'] = currentRoundValidate;
seat['.validate'] = seatValidate(seat['.validate']);
seat.rewardLedger['.validate'] = ledgerValidate;
gs.roundMatchups.roundNumber['.validate'] = frozenAfterDraw('newData.isNumber()', UP(2));
gs.roundMatchups.skipPlayerId['.validate'] = frozenAfterDraw(isId, UP(2));
gs.roundMatchups.matches.$m['.validate'] = "$m.matches(/^[0-3]$/) && newData.hasChildren(['player1Id','player2Id'])";
gs.roundMatchups.matches.$m.player1Id['.validate'] = frozenAfterDraw(isId, UP(4));
gs.roundMatchups.matches.$m.player2Id['.validate'] = frozenAfterDraw(isId, UP(4));
gs.battleResults.$n['.validate'] = resultValidate;

const out = JSON.stringify(json, null, 2) + '\n';
const before = readFileSync(FILE, 'utf8');
const eol = before.includes('\r\n') ? '\r\n' : '\n';
const next = out.replace(/\n/g, eol);
if (process.argv.includes('--check')) {
  if (before.trimEnd() !== next.trimEnd()) { console.error('database.rules.json 이 생성기와 다르다 — npm run rules:gen'); process.exit(1); }
  console.log('database.rules.json: 생성기와 같다');
} else {
  writeFileSync(FILE, before.endsWith('\n') ? next : next.trimEnd());
  console.log(`database.rules.json ${(next.length / 1024).toFixed(1)}KB`);
}
