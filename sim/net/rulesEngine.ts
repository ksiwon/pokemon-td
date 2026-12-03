// sim/net/rulesEngine.ts
// ────────────────────────────────────────────────────────────────────────────
// Realtime Database 보안 규칙(database.rules.json)의 **오프라인 평가기**.
//
// 왜 있나: 규칙 테스트(scripts/rulesCheck.mjs)는 에뮬레이터가 있어야 돈다. 에뮬레이터를 못 돌리는
// 환경에서도 "규칙을 조이면 실제 게임 흐름이 막히지 않는가"를 볼 수 있어야 한다. 그래서 규칙 언어 중
// **이 저장소의 규칙이 쓰는 부분**을 직접 평가해 인메모리 RTDB(src/services/rtdb/memoryRtdb.ts)의
// 서버측 쓰기 직전 훅에 물린다. 그러면 2인 시뮬 전체가 실 MultiplayerService 그대로 규칙 아래에서 돈다.
//
// ⚠ 이것은 Firebase 가 아니다. 여기서 통과했다는 것은 "이 평가기의 해석으로는 통과"라는 뜻이고,
//   Firebase 가 같은 식을 같게 평가한다는 보증이 아니다. 배포 전 확인은 에뮬레이터로 한다
//   (npm run rules:check — 같은 케이스가 scripts/rulesCheck.mjs 에 있다).
//
// 재현하는 것
//   · `.write` 캐스케이드: 쓰는 경로와 그 조상 중 하나라도 true 면 허용(자손의 .write 는 보지 않는다).
//   · `.validate`: 쓰는 경로의 조상(새 값이 있는 것) + 쓰는 경로 + 새 값의 모든 자손에서 전부 true 여야 한다.
//     캐스케이드하지 않고, **새 값이 null 인 노드에서는 평가하지 않는다**(삭제는 .validate 로 못 막는다).
//   · `$변수`: 리터럴 자식이 우선, 없으면 와일드카드.
//   · data / newData / root / auth / now, child·parent·hasChild·hasChildren·exists·val·isString·isNumber·isBoolean,
//     문자열 length·beginsWith·endsWith·contains·matches·replace·toLowerCase·toUpperCase,
//     연산자 + - * / % 비교 === !== == != && || ! ?:, 정규식 리터럴.
//   · update() 다중 경로: 경로마다 따로 검사하되 newData 는 전체 쓰기를 반영한 결과.
//   · 타입 오류(null.uid, 숫자 아닌 값의 < 비교, 불리언 아닌 값의 && 등)는 **그 규칙 전체가 false**.
//     Firebase 가 이런 경우를 어떻게 처리하든 결과가 같도록, 규칙 쪽은 타입 오류가 나지 않게
//     (isNumber()·exists() 로 먼저 가르고) 쓰는 것이 원칙이다.
//
// 재현하지 않는 것(알고 빼는 것)
//   · `.read` 와 쿼리 규칙(query.*), `.indexOn`, 우선순위(getPriority 는 항상 null).
//   · 규칙 파일 크기·식 길이 제한, 배포 시점의 정적 타입 검사.
//   · 트랜잭션의 해시 대조는 memoryRtdb 가 먼저 한다(값이 다르면 규칙을 보기 전에 재시도) — 실서버도
//     그 순서라고 **가정**한 것이다. rulesCheck.mjs 의 '찬 캐시 트랜잭션' 케이스가 에뮬레이터에서 확인한다.

export type Json = null | boolean | number | string | { [k: string]: Json } | Json[];

// ─── 식 파서 ────────────────────────────────────────────────────────────────

type Tok =
  | { t: 'num'; v: number }
  | { t: 'str'; v: string }
  | { t: 'regex'; v: RegExp }
  | { t: 'id'; v: string }
  | { t: 'op'; v: string };

type Ast =
  | { k: 'lit'; v: unknown }
  | { k: 'id'; name: string }
  | { k: 'member'; obj: Ast; name: string }
  | { k: 'index'; obj: Ast; idx: Ast }
  | { k: 'call'; callee: Ast; args: Ast[] }
  | { k: 'unary'; op: string; arg: Ast }
  | { k: 'bin'; op: string; l: Ast; r: Ast }
  | { k: 'cond'; c: Ast; a: Ast; b: Ast }
  | { k: 'array'; items: Ast[] };

const OPS = ['===', '!==', '==', '!=', '<=', '>=', '&&', '||', '<', '>', '+', '-', '*', '/', '%', '!', '(', ')', '[', ']', '.', ',', '?', ':'];

function tokenize(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  /** 직전 토큰 뒤에 '피연산자'가 올 자리인가 — `/` 가 나눗셈인지 정규식 시작인지 가른다. */
  const operandExpected = (): boolean => {
    const p = out[out.length - 1];
    if (!p) return true;
    if (p.t === 'op') return p.v !== ')' && p.v !== ']';
    return false;
  };
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9]/.test(c)) {
      let j = i;
      while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ t: 'num', v: Number(src.slice(i, j)) });
      i = j; continue;
    }
    if (c === '\'' || c === '"') {
      let j = i + 1; let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') { s += src[j + 1]; j += 2; } else { s += src[j]; j++; }
      }
      if (j >= src.length) throw new Error(`규칙 식 구문 오류: 닫히지 않은 문자열 (${src.slice(i, i + 20)}…)`);
      out.push({ t: 'str', v: s });
      i = j + 1; continue;
    }
    if (c === '/' && operandExpected()) {
      let j = i + 1; let inClass = false;
      while (j < src.length && (src[j] !== '/' || inClass)) {
        if (src[j] === '\\') { j += 2; continue; }
        if (src[j] === '[') inClass = true;
        else if (src[j] === ']') inClass = false;
        j++;
      }
      if (j >= src.length) throw new Error('규칙 식 구문 오류: 닫히지 않은 정규식');
      const body = src.slice(i + 1, j);
      let k = j + 1; let flags = '';
      while (k < src.length && /[a-z]/.test(src[k])) { flags += src[k]; k++; }
      // Firebase 규칙의 정규식은 i 플래그만 있다.
      if (flags !== '' && flags !== 'i') throw new Error(`규칙 식 구문 오류: 지원하지 않는 정규식 플래그 '${flags}'`);
      out.push({ t: 'regex', v: new RegExp(body, flags) });
      i = k; continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[A-Za-z0-9_$]/.test(src[j])) j++;
      out.push({ t: 'id', v: src.slice(i, j) });
      i = j; continue;
    }
    const op = OPS.find(o => src.startsWith(o, i));
    if (!op) throw new Error(`규칙 식 구문 오류: 알 수 없는 문자 '${c}' (위치 ${i})`);
    out.push({ t: 'op', v: op });
    i += op.length;
  }
  return out;
}

function parse(src: string): Ast {
  const toks = tokenize(src);
  let p = 0;
  const peekOp = (v: string): boolean => { const t = toks[p]; return !!t && t.t === 'op' && t.v === v; };
  const eatOp = (v: string): boolean => { if (peekOp(v)) { p++; return true; } return false; };
  const need = (v: string): void => { if (!eatOp(v)) throw new Error(`규칙 식 구문 오류: '${v}' 가 와야 한다 (토큰 ${p})`); };

  const binLevel = (ops: string[], next: () => Ast): (() => Ast) => () => {
    let l = next();
    for (;;) {
      const t = toks[p];
      if (!t || t.t !== 'op' || !ops.includes(t.v)) return l;
      p++;
      l = { k: 'bin', op: t.v, l, r: next() };
    }
  };

  const primary = (): Ast => {
    const t = toks[p];
    if (!t) throw new Error('규칙 식 구문 오류: 식이 중간에 끝났다');
    if (t.t === 'num' || t.t === 'str' || t.t === 'regex') { p++; return { k: 'lit', v: t.v }; }
    if (t.t === 'id') {
      p++;
      if (t.v === 'true') return { k: 'lit', v: true };
      if (t.v === 'false') return { k: 'lit', v: false };
      if (t.v === 'null') return { k: 'lit', v: null };
      return { k: 'id', name: t.v };
    }
    if (eatOp('(')) { const e = ternary(); need(')'); return e; }
    if (eatOp('[')) {
      const items: Ast[] = [];
      if (!peekOp(']')) { do { items.push(ternary()); } while (eatOp(',')); }
      need(']');
      return { k: 'array', items };
    }
    throw new Error(`규칙 식 구문 오류: 예상하지 못한 토큰 '${(t as any).v}'`);
  };
  const postfix = (): Ast => {
    let e = primary();
    for (;;) {
      if (eatOp('.')) {
        const t = toks[p];
        if (!t || t.t !== 'id') throw new Error('규칙 식 구문 오류: . 뒤에 이름이 와야 한다');
        p++;
        e = { k: 'member', obj: e, name: t.v };
      } else if (eatOp('(')) {
        const args: Ast[] = [];
        if (!peekOp(')')) { do { args.push(ternary()); } while (eatOp(',')); }
        need(')');
        e = { k: 'call', callee: e, args };
      } else if (eatOp('[')) {
        const idx = ternary(); need(']');
        e = { k: 'index', obj: e, idx };
      } else return e;
    }
  };
  const unary = (): Ast => {
    if (eatOp('!')) return { k: 'unary', op: '!', arg: unary() };
    if (eatOp('-')) return { k: 'unary', op: '-', arg: unary() };
    return postfix();
  };
  const mul = binLevel(['*', '/', '%'], unary);
  const add = binLevel(['+', '-'], mul);
  const rel = binLevel(['<', '<=', '>', '>='], add);
  const eq = binLevel(['===', '!==', '==', '!='], rel);
  const and = binLevel(['&&'], eq);
  const or = binLevel(['||'], and);
  function ternary(): Ast {
    const c = or();
    if (!eatOp('?')) return c;
    const a = ternary(); need(':');
    const b = ternary();
    return { k: 'cond', c, a, b };
  }

  const ast = ternary();
  if (p < toks.length) throw new Error(`규칙 식 구문 오류: 남은 토큰 '${(toks[p] as any).v}'`);
  return ast;
}

// ─── 평가 ───────────────────────────────────────────────────────────────────

/** 타입 오류 — 잡히면 그 규칙 전체가 false 가 된다. */
class RuleTypeError extends Error {}
const typeErr = (msg: string): never => { throw new RuleTypeError(msg); };

/** 자식이 있는 노드의 val() — 어떤 값과도 같지 않고, 연산에 쓰면 타입 오류다. */
const OBJECT_SENTINEL = Symbol('rule-object-value');

const isObj = (v: unknown): v is { [k: string]: Json } => v !== null && typeof v === 'object' && !Array.isArray(v);

function nodeAt(root: Json, path: string[]): Json {
  let cur: Json = root;
  for (const s of path) {
    if (Array.isArray(cur)) cur = (cur[Number(s)] ?? null) as Json;
    else if (isObj(cur)) cur = cur[s] ?? null;
    else return null;
  }
  return cur ?? null;
}

const splitPath = (p: string): string[] => p.split('/').filter(s => s.length > 0);

class RuleSnap {
  constructor(private readonly rootVal: Json, readonly path: string[]) {}
  private node(): Json { return nodeAt(this.rootVal, this.path); }
  val(): unknown {
    const n = this.node();
    return n !== null && typeof n === 'object' ? OBJECT_SENTINEL : n;
  }
  child(p: unknown): RuleSnap {
    if (typeof p !== 'string') return typeErr('child() 의 인자가 문자열이 아니다');
    if (/[.#$[\]]/.test(p)) return typeErr(`child() 경로에 쓸 수 없는 문자: ${p}`);
    return new RuleSnap(this.rootVal, [...this.path, ...splitPath(p)]);
  }
  parent(): RuleSnap {
    if (this.path.length === 0) return typeErr('루트의 parent()');
    return new RuleSnap(this.rootVal, this.path.slice(0, -1));
  }
  hasChild(p: unknown): boolean { return this.child(p).exists(); }
  hasChildren(keys?: unknown): boolean {
    const n = this.node();
    if (keys === undefined) return n !== null && typeof n === 'object' && Object.keys(n).length > 0;
    if (!Array.isArray(keys) || keys.length === 0) return typeErr('hasChildren() 의 인자는 비어 있지 않은 배열이어야 한다');
    return keys.every(k => this.hasChild(k));
  }
  exists(): boolean { return this.node() !== null; }
  isNumber(): boolean { return typeof this.node() === 'number'; }
  isString(): boolean { return typeof this.node() === 'string'; }
  isBoolean(): boolean { return typeof this.node() === 'boolean'; }
  getPriority(): null { return null; }
}

const SNAP_METHODS = new Set(['val', 'child', 'parent', 'hasChild', 'hasChildren', 'exists', 'isNumber', 'isString', 'isBoolean', 'getPriority']);
const STRING_METHODS = new Set(['contains', 'beginsWith', 'endsWith', 'replace', 'toLowerCase', 'toUpperCase', 'matches']);

interface BoundMethod { __bound: true; target: unknown; name: string }
const isBound = (v: unknown): v is BoundMethod => !!v && typeof v === 'object' && (v as any).__bound === true;

export interface RuleScope {
  auth: { uid: string; token?: Record<string, unknown>; provider?: string } | null;
  now: number;
  data: RuleSnap;
  newData: RuleSnap;
  root: RuleSnap;
  vars: Record<string, string>;
}

function evalAst(a: Ast, s: RuleScope): unknown {
  switch (a.k) {
    case 'lit': return a.v;
    case 'array': return a.items.map(i => evalAst(i, s));
    case 'id': {
      if (a.name === 'auth') return s.auth;
      if (a.name === 'now') return s.now;
      if (a.name === 'data') return s.data;
      if (a.name === 'newData') return s.newData;
      if (a.name === 'root') return s.root;
      if (a.name.startsWith('$')) {
        if (!(a.name in s.vars)) return typeErr(`정의되지 않은 변수 ${a.name}`);
        return s.vars[a.name];
      }
      return typeErr(`알 수 없는 이름 ${a.name}`);
    }
    case 'member': {
      const o = evalAst(a.obj, s);
      if (o instanceof RuleSnap) {
        if (!SNAP_METHODS.has(a.name)) return typeErr(`스냅샷에 없는 메서드 ${a.name}`);
        return { __bound: true, target: o, name: a.name } satisfies BoundMethod;
      }
      if (typeof o === 'string') {
        if (a.name === 'length') return o.length;
        if (!STRING_METHODS.has(a.name)) return typeErr(`문자열에 없는 메서드 ${a.name}`);
        return { __bound: true, target: o, name: a.name } satisfies BoundMethod;
      }
      if (o !== null && typeof o === 'object' && !Array.isArray(o) && !isBound(o) && !(o instanceof RegExp)) {
        // auth / auth.token — 없는 속성은 null
        const v = (o as Record<string, unknown>)[a.name];
        return v === undefined ? null : v;
      }
      return typeErr(`${o === null ? 'null' : typeof o} 의 속성 ${a.name}`);
    }
    case 'index': {
      const o = evalAst(a.obj, s);
      const i = evalAst(a.idx, s);
      if (o !== null && typeof o === 'object' && !(o instanceof RuleSnap) && typeof i === 'string') {
        const v = (o as Record<string, unknown>)[i];
        return v === undefined ? null : v;
      }
      return typeErr('[] 접근 대상이 맞지 않는다');
    }
    case 'call': {
      const f = evalAst(a.callee, s);
      if (!isBound(f)) return typeErr('함수가 아닌 것을 호출');
      const args = a.args.map(x => evalAst(x, s));
      if (f.target instanceof RuleSnap) {
        return (f.target as any)[f.name](...args);
      }
      const str = f.target as string;
      const strArg = (i: number): string => (typeof args[i] === 'string' ? (args[i] as string) : typeErr(`${f.name}() 의 인자가 문자열이 아니다`));
      switch (f.name) {
        case 'contains': return str.includes(strArg(0));
        case 'beginsWith': return str.startsWith(strArg(0));
        case 'endsWith': return str.endsWith(strArg(0));
        case 'replace': return str.split(strArg(0)).join(strArg(1));
        case 'toLowerCase': return str.toLowerCase();
        case 'toUpperCase': return str.toUpperCase();
        case 'matches': {
          const re = args[0];
          if (!(re instanceof RegExp)) return typeErr('matches() 의 인자가 정규식이 아니다');
          return new RegExp(re.source, re.flags).test(str);
        }
      }
      return typeErr(`알 수 없는 메서드 ${f.name}`);
    }
    case 'unary': {
      const v = evalAst(a.arg, s);
      if (a.op === '!') return typeof v === 'boolean' ? !v : typeErr('! 의 대상이 불리언이 아니다');
      return typeof v === 'number' ? -v : typeErr('- 의 대상이 숫자가 아니다');
    }
    case 'cond': {
      const c = evalAst(a.c, s);
      if (typeof c !== 'boolean') return typeErr('?: 의 조건이 불리언이 아니다');
      return evalAst(c ? a.a : a.b, s);
    }
    case 'bin': {
      if (a.op === '&&' || a.op === '||') {
        const l = evalAst(a.l, s);
        if (typeof l !== 'boolean') return typeErr(`${a.op} 의 왼쪽이 불리언이 아니다`);
        if (a.op === '&&' ? !l : l) return l;
        const r = evalAst(a.r, s);
        return typeof r === 'boolean' ? r : typeErr(`${a.op} 의 오른쪽이 불리언이 아니다`);
      }
      const l = evalAst(a.l, s);
      const r = evalAst(a.r, s);
      const prim = (v: unknown): boolean => v === null || typeof v === 'boolean' || typeof v === 'number' || typeof v === 'string';
      switch (a.op) {
        case '===': case '==':
          return prim(l) && prim(r) ? l === r : false;
        case '!==': case '!=':
          return prim(l) && prim(r) ? l !== r : true;
        case '<': case '<=': case '>': case '>=': {
          const ok = (typeof l === 'number' && typeof r === 'number') || (typeof l === 'string' && typeof r === 'string');
          if (!ok) return typeErr(`${a.op} 의 양쪽 타입이 맞지 않는다`);
          const x = l as number, y = r as number;
          return a.op === '<' ? x < y : a.op === '<=' ? x <= y : a.op === '>' ? x > y : x >= y;
        }
        case '+':
          if (typeof l === 'number' && typeof r === 'number') return l + r;
          if (typeof l === 'string' && typeof r === 'string') return l + r;
          return typeErr('+ 의 양쪽 타입이 맞지 않는다');
        case '-': case '*': case '/': case '%': {
          if (typeof l !== 'number' || typeof r !== 'number') return typeErr(`${a.op} 의 대상이 숫자가 아니다`);
          return a.op === '-' ? l - r : a.op === '*' ? l * r : a.op === '/' ? l / r : l % r;
        }
      }
      return typeErr(`알 수 없는 연산자 ${a.op}`);
    }
  }
}

// ─── 규칙 트리 ──────────────────────────────────────────────────────────────

interface RuleNode {
  write?: { src: string; ast: Ast };
  validate?: { src: string; ast: Ast };
  children: Map<string, RuleNode>;
  wildcard?: { name: string; node: RuleNode };
}

function compileNode(raw: Record<string, unknown>, where: string): RuleNode {
  const node: RuleNode = { children: new Map() };
  for (const [key, val] of Object.entries(raw)) {
    if (key === '.read' || key === '.indexOn') continue; // 읽기·인덱스는 평가하지 않는다
    if (key === '.write' || key === '.validate') {
      const src = typeof val === 'boolean' ? String(val) : String(val);
      let ast: Ast;
      try { ast = parse(src); } catch (e) { throw new Error(`${where}/${key}: ${(e as Error).message}`); }
      if (key === '.write') node.write = { src, ast }; else node.validate = { src, ast };
      continue;
    }
    if (key.startsWith('.')) throw new Error(`${where}: 알 수 없는 규칙 키 ${key}`);
    if (!isObj(val)) throw new Error(`${where}/${key}: 규칙 노드가 객체가 아니다`);
    const child = compileNode(val as Record<string, unknown>, `${where}/${key}`);
    if (key.startsWith('$')) {
      if (node.wildcard) throw new Error(`${where}: 와일드카드가 둘이다 (${node.wildcard.name}, ${key})`);
      node.wildcard = { name: key, node: child };
    } else node.children.set(key, child);
  }
  return node;
}

export interface WriteOp { path: string; value: Json }
export interface WriteCheck {
  auth: { uid: string } | null;
  now: number;
  /** 쓰기 전 전체 데이터(저장 형태 — null 이 가지치기된 객체 트리). */
  root: Json;
  /** 한 번의 요청에 든 쓰기들. set/remove/트랜잭션은 1개, update() 는 자식 경로마다 1개. */
  writes: WriteOp[];
}
export interface Denial { path: string; rulePath: string; kind: '.write' | '.validate'; detail: string }

/** null 가지치기를 지키며 값을 심은 **새 트리**를 돌려준다(원본은 건드리지 않는다 — 바뀐 경로만 복사). */
function setAt(root: Json, path: string[], value: Json): Json {
  if (path.length === 0) return prune(value);
  const base: { [k: string]: Json } = isObj(root) ? root : {};
  const [head, ...rest] = path;
  const next = setAt(base[head] ?? null, rest, value);
  const copy = { ...base };
  if (next === null) delete copy[head]; else copy[head] = next;
  return Object.keys(copy).length === 0 ? null : copy;
}

/** 읽기 형태(배열 포함)를 저장 형태(숫자 키 객체, null·빈 객체 가지치기)로. checkWrite 의 root 는 이 형태여야 한다. */
export function toStorageForm(v: Json): Json { return prune(v); }

function prune(v: Json): Json {
  if (v === null || typeof v !== 'object') return v;
  const out: { [k: string]: Json } = {};
  const entries: Array<[string, Json]> = Array.isArray(v) ? v.map((x, i) => [String(i), x]) : Object.entries(v);
  for (const [k, x] of entries) {
    const p = prune(x);
    if (p !== null) out[k] = p;
  }
  return Object.keys(out).length === 0 ? null : out;
}

export class RulesEngine {
  private readonly top: RuleNode;

  constructor(rulesJson: { rules: Record<string, unknown> }) {
    this.top = compileNode(rulesJson.rules, 'rules');
  }

  /** 허용이면 null, 거절이면 어느 규칙에서 막혔는지. */
  checkWrite(req: WriteCheck): Denial | null {
    let newRoot: Json = req.root;
    for (const w of req.writes) newRoot = setAt(newRoot, splitPath(w.path), w.value);

    for (const w of req.writes) {
      const d = this.checkOne(req, newRoot, splitPath(w.path));
      if (d) return d;
    }
    return null;
  }

  private checkOne(req: WriteCheck, newRoot: Json, path: string[]): Denial | null {
    const rootSnap = new RuleSnap(req.root, []);
    const scopeAt = (at: string[], vars: Record<string, string>): RuleScope => ({
      auth: req.auth, now: req.now, root: rootSnap, vars,
      data: new RuleSnap(req.root, at), newData: new RuleSnap(newRoot, at),
    });
    const truthy = (rule: { ast: Ast }, scope: RuleScope): { ok: boolean; err?: string } => {
      try { return { ok: evalAst(rule.ast, scope) === true }; }
      catch (e) {
        if (e instanceof RuleTypeError) return { ok: false, err: e.message };
        throw e;
      }
    };
    const strPath = path.join('/');
    const deny = (kind: '.write' | '.validate', at: string[], src: string, err?: string): Denial => ({
      path: strPath, rulePath: at.join('/'), kind,
      detail: `${err ? `[타입 오류: ${err}] ` : ''}${src.length > 160 ? `${src.slice(0, 160)}…` : src}`,
    });

    // 1) 루트 → 쓰는 경로: .write 는 하나라도 true 면 허용, .validate 는 새 값이 있는 노드에서 전부 true.
    let node: RuleNode | undefined = this.top;
    const vars: Record<string, string> = {};
    let granted = false;
    let lastWrite: { at: string[]; src: string; err?: string } | null = null;
    for (let depth = 0; depth <= path.length && node; depth++) {
      const at = path.slice(0, depth);
      const scope = scopeAt(at, { ...vars });
      if (node.write && !granted) {
        const r = truthy(node.write, scope);
        if (r.ok) granted = true; else lastWrite = { at, src: node.write.src, err: r.err };
      }
      if (node.validate && scope.newData.exists()) {
        const r = truthy(node.validate, scope);
        if (!r.ok) return deny('.validate', at, node.validate.src, r.err);
      }
      if (depth === path.length) break;
      const seg = path[depth];
      const lit: RuleNode | undefined = node.children.get(seg);
      if (lit) node = lit;
      else if (node.wildcard) { vars[node.wildcard.name] = seg; node = node.wildcard.node; }
      else node = undefined;
    }
    if (!granted) {
      return lastWrite
        ? deny('.write', lastWrite.at, lastWrite.src, lastWrite.err)
        : { path: strPath, rulePath: '', kind: '.write', detail: '이 경로를 허용하는 .write 규칙이 없다' };
    }

    // 2) 쓰는 경로 아래: 새 값이 있는 모든 자손의 .validate.
    if (!node) return null;
    const walk = (rule: RuleNode, at: string[], v: Record<string, string>): Denial | null => {
      const value = nodeAt(newRoot, at);
      if (value === null || typeof value !== 'object') return null;
      for (const key of Object.keys(value)) {
        const lit = rule.children.get(key);
        const childRule = lit ?? rule.wildcard?.node;
        if (!childRule) continue;
        const childVars = lit ? v : { ...v, [rule.wildcard!.name]: key };
        const childAt = [...at, key];
        if (childRule.validate) {
          const r = truthy(childRule.validate, scopeAt(childAt, childVars));
          if (!r.ok) return deny('.validate', childAt, childRule.validate.src, r.err);
        }
        const d = walk(childRule, childAt, childVars);
        if (d) return d;
      }
      return null;
    };
    return walk(node, path, { ...vars });
  }
}

// ─── 인메모리 RTDB 에 물리기 ────────────────────────────────────────────────
// 상태는 globalThis 에 둔다 — 클라이언트마다 모듈 그래프가 따로라(clientKit.ts) 모듈 스코프에 두면 갈라진다.
// resetWorld() 로 세계를 비워도 남는다(규칙과 로그인은 데이터가 아니다).

export interface RecordedDenial extends Denial { clientId: string; uid: string | null }

interface RulesState {
  engine: RulesEngine;
  /** clientId → uid. 여기 없는 클라이언트는 **관리자**(규칙 미적용)로 본다 — 테스트 하네스의 직접 쓰기. */
  auth: Map<string, string | null>;
  denials: RecordedDenial[];
  quiet: boolean;
  /** 규칙을 타지 않는 방 id(하네스가 방 없이 쓰는 경우 — installRulesGuard 주석). */
  exemptRooms: Set<string>;
}

const G = globalThis as any;
const state = (): RulesState | undefined => G.__SIM_RULES_STATE as RulesState | undefined;

/** AI 대전(로컬) 방 id — rtdbDriver.ts 의 LOCAL_ROOM_RE 와 같은 꼴. */
const LOCAL_ROOM_RE = /^-LOCAL\d{12}$/;

/**
 * 규칙을 인메모리 RTDB 의 쓰기 직전 훅에 건다. 여러 번 불러도 한 번만 건다.
 * 환경변수 SIM_RULES=off 면 걸지 않는다(규칙 없이 돌려 차이를 볼 때).
 *
 * 규칙을 타지 않는 쓰기 — 셋뿐이다.
 *   1. setClientAuth 로 등록되지 않은 클라이언트: 테스트 하네스가 직접 하는 쓰기(관리자 SDK 격).
 *      seedServer 는 애초에 이 훅을 지나지 않는다.
 *   2. AI 대전(로컬) 방(`-LOCAL…`): 그 판은 브라우저 안에서만 돌고 서버에 가지 않는다 — 실제로도 규칙이 없다.
 *      (시뮬에서는 로컬 저장소 모듈이 '마지막에 띄운 클라이언트' 것으로 잡혀 uid 가 어긋나기도 한다.)
 *   3. opts.exemptRooms: 방을 만들지 않고 하위 경로만 쓰는 테스트의 방 id. 실서버라면 거절될 쓰기이므로
 *      원칙은 그 테스트가 방을 시드하는 것이다 — 고칠 수 없는 동안만 쓰는 좁은 예외.
 *
 * opts.assumeIfMissing 은 예외가 아니라 **전제 보충**이다: 테스트가 "그 사람은 탭을 닫았다"고 가정하면서
 * presence 를 심지 않은 경우, 그 경로가 비어 있을 때에 한해 이 값이 있는 것으로 보고 규칙을 평가한다.
 * 규칙 자체는 전부 그대로 적용된다(데이터는 바꾸지 않는다 — 평가 입력에만 겹친다).
 */
export function installRulesGuard(
  rulesJson: { rules: Record<string, unknown> },
  opts: { exemptRooms?: string[]; assumeIfMissing?: Array<{ path: string; value: Json }> } = {},
): void {
  if (process.env.SIM_RULES === 'off') return;
  if (state()) return;
  const st: RulesState = {
    engine: new RulesEngine(rulesJson), auth: new Map(), denials: [], quiet: false,
    exemptRooms: new Set(opts.exemptRooms ?? []),
  };
  G.__SIM_RULES_STATE = st;
  G.__SIM_RTDB_WRITE_GUARD = (req: { clientId: string; root: Json; writes: WriteOp[]; now: number }): void => {
    if (!st.auth.has(req.clientId)) return; // 1. 관리자(하네스)
    const roomOf = (path: string): string => splitPath(path)[1] ?? '';
    if (req.writes.every(w => LOCAL_ROOM_RE.test(roomOf(w.path)) || st.exemptRooms.has(roomOf(w.path)))) return; // 2·3
    const uid = st.auth.get(req.clientId) ?? null;
    let root = req.root;
    for (const a of opts.assumeIfMissing ?? []) {
      if (nodeAt(root, splitPath(a.path)) === null) root = setAt(root, splitPath(a.path), a.value);
    }
    const d = st.engine.checkWrite({ auth: uid === null ? null : { uid }, now: req.now, root, writes: req.writes });
    if (!d) return;
    st.denials.push({ ...d, clientId: req.clientId, uid });
    if (!st.quiet) {
      console.warn(`[RULES-SIM] 거절 uid=${uid} path=${d.path} ${d.kind}@${d.rulePath || '(없음)'} :: ${d.detail}`);
    }
    // 실 SDK: set/update 는 "PERMISSION_DENIED: Permission denied", 트랜잭션은 "permission_denied".
    const err = new Error(`PERMISSION_DENIED: Permission denied (permission_denied) — ${d.path} ${d.kind}@${d.rulePath}`);
    (err as any).code = 'PERMISSION_DENIED';
    throw err;
  };
}

/** 이 클라이언트가 누구로 로그인했는지 알린다. null = 로그인하지 않은 클라이언트(auth == null). */
export function setClientAuth(clientId: string, uid: string | null): void {
  state()?.auth.set(clientId, uid);
}

export function rulesActive(): boolean { return !!state(); }
export function rulesDenials(): RecordedDenial[] { return [...(state()?.denials ?? [])]; }
export function clearRulesDenials(): void { const s = state(); if (s) s.denials = []; }
/** 거절될 것을 알고 하는 테스트에서 콘솔 경고를 끈다. */
export function setRulesQuiet(quiet: boolean): void { const s = state(); if (s) s.quiet = quiet; }
