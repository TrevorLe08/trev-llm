// A calculator's formulas: + - * / ^, brackets, numbers, the names it is given and a few functions. Parsed here,
// never eval'd, so a reply can't run code.
const FNS: Record<string, (...a: number[]) => number> = {
  min: Math.min,
  max: Math.max,
  abs: Math.abs,
  sqrt: Math.sqrt,
  floor: Math.floor,
  ceil: Math.ceil,
  pow: Math.pow,
  log: Math.log, // natural log, as in JavaScript
  ln: Math.log,
  log10: Math.log10,
  log2: Math.log2,
  exp: Math.exp,
  round: (x, d = 0) => Math.round(x * 10 ** d) / 10 ** d,
  sign: Math.sign,
  hypot: Math.hypot,
  clamp: (x, lo, hi) => Math.min(Math.max(x, lo), hi),
  // angles in radians
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  asin: Math.asin,
  acos: Math.acos,
  atan: Math.atan,
  atan2: Math.atan2,
  sinh: Math.sinh,
  cosh: Math.cosh,
  tanh: Math.tanh,
};
const CONSTS: Record<string, number> = { pi: Math.PI, e: Math.E }; // an input of the same name wins

export type Expr = (vars: Record<string, number>) => number;

export function compile(src: string, names: Set<string>): Expr {
  const tokens = src.match(/\d+(?:\.\d+)?(?:e[+-]?\d+)?|[A-Za-z_]\w*|\*\*|\S/gi) ?? [];
  let i = 0;
  const peek = () => tokens[i];
  const eat = (want?: string) => {
    const t = tokens[i++];
    if (t === undefined) throw new Error(`"${src}" ends too early`);
    if (want && t !== want) throw new Error(`expected "${want}" in "${src}"`);
    return t;
  };
  const sum = (): Expr => {
    let l = product();
    while (peek() === '+' || peek() === '-') {
      const [a, op, b] = [l, eat(), product()];
      l = op === '+' ? (v) => a(v) + b(v) : (v) => a(v) - b(v);
    }
    return l;
  };
  const product = (): Expr => {
    let l = unary();
    while (peek() === '*' || peek() === '/') {
      const [a, op, b] = [l, eat(), unary()];
      l = op === '*' ? (v) => a(v) * b(v) : (v) => a(v) / b(v);
    }
    return l;
  };
  // -2^2 is -(2^2), as in maths
  const unary = (): Expr => {
    if (peek() === '-') {
      eat();
      const a = unary();
      return (v) => -a(v);
    }
    if (peek() === '+') eat();
    return power();
  };
  const power = (): Expr => {
    const a = atom();
    if (peek() !== '^' && peek() !== '**') return a;
    eat();
    const b = unary();
    return (v) => a(v) ** b(v);
  };
  const atom = (): Expr => {
    const t = eat();
    if (t === '(') {
      const e = sum();
      eat(')');
      return e;
    }
    if (/^\d/.test(t)) {
      const n = Number(t);
      return () => n;
    }
    if (!/^[A-Za-z_]/.test(t)) throw new Error(`unexpected "${t}" in "${src}"`);
    if (peek() !== '(') {
      if (names.has(t)) return (v) => v[t];
      const c = CONSTS[t.toLowerCase()];
      if (Object.hasOwn(CONSTS, t.toLowerCase())) return () => c;
      throw new Error(`"${t}" in "${src}" is not an input`);
    }
    const f = Object.hasOwn(FNS, t.toLowerCase()) ? FNS[t.toLowerCase()] : undefined; // not "constructor" and the like
    if (!f) throw new Error(`unknown function "${t}" in "${src}"`);
    eat('(');
    const args: Expr[] = [];
    if (peek() !== ')') {
      args.push(sum());
      while (peek() === ',') (eat(), args.push(sum()));
    }
    eat(')');
    return (v) => f(...args.map((a) => a(v)));
  };
  const e = sum();
  if (i < tokens.length) throw new Error(`unexpected "${tokens[i]}" in "${src}"`);
  return e;
}
