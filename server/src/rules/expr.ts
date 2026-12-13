// A tiny, safe expression evaluator for survey `showIf` and `consistency.when` (never `eval`).
// Supports: answers.<id>, numbers, 'strings', true/false/null, ( ), ! - (unary),
// * / %, + -, < <= > >=, == != (=== !==), &&, ||.
//
// Missing answers are `undefined`, and anything computed from `undefined` stays `undefined`,
// so a rule only fires once every answer it mentions is known. One exception, for consistency rules:
// a missing number whose question has a `min` is "at least min", carried through `+` and the order
// comparisons, so `a + b >= c` fires once a alone reaches c. Nothing else (no `-`, no `==`) guesses.

type Node =
  | { t: 'lit'; v: unknown }
  | { t: 'ref'; id: string }
  | { t: 'un'; op: string; a: Node }
  | { t: 'bin'; op: string; a: Node; b: Node }

const TOKEN = /\s*(?:(\d+(?:\.\d+)?)|'([^']*)'|"([^"]*)"|([A-Za-z_][\w.]*)|(===|!==|==|!=|<=|>=|&&|\|\||[-+*/%<>!()]))/y

function tokenize(src: string): string[] {
  const out: string[] = []
  TOKEN.lastIndex = 0
  while (TOKEN.lastIndex < src.length) {
    if (/^\s*$/.test(src.slice(TOKEN.lastIndex))) break
    const m = TOKEN.exec(src)
    if (!m) throw new Error(`Bad expression near "${src.slice(TOKEN.lastIndex)}"`)
    if (m[1] !== undefined) out.push(`#${m[1]}`)
    else if (m[2] !== undefined || m[3] !== undefined) out.push(`'${m[2] ?? m[3]}`)
    else out.push(m[4] ?? m[5])
  }
  return out
}

const LEVELS = [['||'], ['&&'], ['==', '!=', '===', '!=='], ['<', '<=', '>', '>='], ['+', '-'], ['*', '/', '%']]

function parse(src: string): Node {
  const toks = tokenize(src)
  let i = 0
  const peek = () => toks[i]
  const next = () => toks[i++]

  function primary(): Node {
    const tok = next()
    if (tok === undefined) throw new Error(`Unexpected end of "${src}"`)
    if (tok === '(') {
      const n = level(0)
      if (next() !== ')') throw new Error(`Missing ) in "${src}"`)
      return n
    }
    if (tok === '!' || tok === '-') return { t: 'un', op: tok, a: primary() }
    if (tok[0] === '#') return { t: 'lit', v: Number(tok.slice(1)) }
    if (tok[0] === "'") return { t: 'lit', v: tok.slice(1) }
    if (tok === 'true' || tok === 'false') return { t: 'lit', v: tok === 'true' }
    if (tok === 'null') return { t: 'lit', v: undefined }
    if (tok.startsWith('answers.') && /^answers\.\w+$/.test(tok)) return { t: 'ref', id: tok.slice(8) }
    throw new Error(`Unknown name "${tok}" in "${src}" (only answers.<id> is allowed)`)
  }

  function level(l: number): Node {
    if (l === LEVELS.length) return primary()
    let n = level(l + 1)
    while (LEVELS[l].includes(peek())) {
      const op = next()
      n = { t: 'bin', op, a: n, b: level(l + 1) }
    }
    return n
  }

  const n = level(0)
  if (i < toks.length) throw new Error(`Unexpected "${toks[i]}" in "${src}"`)
  return n
}

class AtLeast {
  constructor(readonly lo: number) {}
}
const known = (v: unknown) => (v instanceof AtLeast ? undefined : v)
const lo = (v: unknown) => (v instanceof AtLeast ? v.lo : Number(v))
const hi = (v: unknown) => (v instanceof AtLeast ? Infinity : Number(v))

function run(n: Node, answers: Record<string, unknown>, mins: Record<string, number>): unknown {
  switch (n.t) {
    case 'lit':
      return n.v
    case 'ref':
      return answers[n.id] !== undefined || mins[n.id] === undefined ? answers[n.id] : new AtLeast(mins[n.id])
    case 'un': {
      const a = known(run(n.a, answers, mins))
      if (a === undefined) return undefined
      return n.op === '!' ? !a : -Number(a)
    }
    case 'bin': {
      const a = run(n.a, answers, mins)
      if (n.op === '&&') {
        if (a === false) return false
        const b = known(run(n.b, answers, mins))
        return b === false ? false : known(a) === undefined || b === undefined ? undefined : Boolean(a) && Boolean(b)
      }
      if (n.op === '||') {
        if (a === true) return true
        const b = known(run(n.b, answers, mins))
        return b === true ? true : known(a) === undefined || b === undefined ? undefined : Boolean(a) || Boolean(b)
      }
      const b = run(n.b, answers, mins)
      if (a === undefined || b === undefined) return undefined
      if (a instanceof AtLeast || b instanceof AtLeast) {
        // Only what holds for every value the missing answer could take; otherwise "not known yet".
        const proven = { '>': lo(a) > hi(b), '>=': lo(a) >= hi(b), '<': hi(a) < lo(b), '<=': hi(a) <= lo(b) }[n.op]
        if (n.op === '+') return Number.isNaN(lo(a) + lo(b)) ? undefined : new AtLeast(lo(a) + lo(b))
        return proven ? true : undefined
      }
      const x = a as any
      const y = b as any
      switch (n.op) {
        case '==':
        case '===':
          return x === y
        case '!=':
        case '!==':
          return x !== y
        case '<':
          return x < y
        case '<=':
          return x <= y
        case '>':
          return x > y
        case '>=':
          return x >= y
        case '+':
          return Number(x) + Number(y)
        case '-':
          return x - y
        case '*':
          return x * y
        case '/':
          return y === 0 ? undefined : x / y
        case '%':
          return y === 0 ? undefined : x % y
      }
    }
  }
}

const cache = new Map<string, Node>()

// Throws on a malformed expression, so a broken survey file fails loudly at load.
export function compile(src: string): Node {
  let n = cache.get(src)
  if (!n) {
    n = parse(src)
    cache.set(src, n)
  }
  return n
}

// Returns true, false, or undefined (not enough answers to decide).
// `mins`: the lowest value each number question allows, used only for answers still missing.
export function test(src: string, answers: Record<string, unknown>, mins: Record<string, number> = {}): boolean | undefined {
  const v = known(run(compile(src), answers, mins))
  return v === undefined ? undefined : Boolean(v)
}
