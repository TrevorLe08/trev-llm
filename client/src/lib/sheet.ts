import { marked, type Tokens } from 'marked';

// A spreadsheet the AI wrote is Markdown: each "## Name" then a table, first row the column names (Excel's row 1), a
// cell starting with = a formula (server/src/chat/office.ts builds the .xlsx the same way). Here: its sheets, their
// cells computed as Excel would show them, and a cell changed in place of its table, the rest of the text as it was.

export interface Sheet {
  name: string;
  cells: string[][]; // row 0 = column names; each cell as written (a formula keeps its "=")
  start: number; // where its table is in the Markdown
  end: number;
}

function toRaw(md: string) {
  const norm: string[] = [];
  const map: number[] = [];
  for (let i = 0; i < md.length; i++) {
    map.push(i);
    if (md[i] === '\r') {
      norm.push('\n');
      if (md[i + 1] === '\n') i++;
    } else norm.push(md[i]);
  }
  map.push(md.length);
  return { norm: norm.join(''), map };
}

export function parseSheets(md: string): Sheet[] {
  const { norm, map } = toRaw(md);
  const sheets: Sheet[] = [];
  let at = 0;
  let title = '';
  for (const t of marked.lexer(norm)) {
    if (t.type === 'heading') title = (t as Tokens.Heading).text.trim();
    if (t.type === 'table') {
      const tb = t as Tokens.Table;
      sheets.push({ name: title || `Sheet${sheets.length + 1}`, cells: [tb.header, ...tb.rows].map((r) => r.map((c) => c.text.trim())), start: map[at], end: map[at + t.raw.trimEnd().length] });
      title = '';
    }
    at += t.raw.length;
  }
  return sheets;
}

// The table's Markdown: every row as wide as the widest, a | in a cell escaped.
export const tableMd = (cells: string[][]) => {
  const cols = Math.max(1, ...cells.map((r) => r.length));
  const row = (r: string[]) => `| ${Array.from({ length: cols }, (_, c) => (r[c] ?? '').replace(/\r?\n/g, ' ').replace(/\|/g, '\\|')).join(' | ')} |`;
  return [row(cells[0] ?? []), `| ${Array(cols).fill('---').join(' | ')} |`, ...cells.slice(1).map(row)].join('\n');
};

export const withCells = (md: string, sheet: Sheet, cells: string[][]) => {
  const eol = md.includes('\r\n') ? '\r\n' : '\n';
  return md.slice(0, sheet.start) + tableMd(cells).replace(/\n/g, eol) + md.slice(sheet.end);
};

export const colName = (i: number): string => (i >= 26 ? colName(Math.floor(i / 26) - 1) : '') + String.fromCharCode(65 + (i % 26));
const colIndex = (s: string) => [...s.toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// ---------- formulas ----------

type Val = number | string | boolean;
type Node =
  | { k: 'v'; v: Val }
  | { k: 'ref'; sheet?: string; c: number; r: number }
  | { k: 'range'; sheet?: string; c1: number; r1: number; c2: number; r2: number }
  | { k: 'fn'; name: string; args: Node[] }
  | { k: 'op'; op: string; a: Node; b: Node }
  | { k: 'neg' | 'pct'; a: Node };

class FormulaError extends Error {}
const fail = (code: string): never => {
  throw new FormulaError(code);
};

const TOKEN = /\s*(?:(\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)|"((?:[^"]|"")*)"|([A-Za-z_][\w.]*)\s*\(|((?:'[^']+'|[A-Za-z_][\w.]*)!)?(\$?[A-Za-z]{1,3}\$?\d+(?::\$?[A-Za-z]{1,3}\$?\d+)?)\b|(TRUE|FALSE)\b|(<>|<=|>=|[-+*/^&=<>(),;%]))/iy;

function parse(src: string): Node {
  const toks: { t: 'n' | 's' | 'fn' | 'ref' | 'b' | 'op'; v: string; sheet?: string }[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < src.length) {
    if (!src.slice(TOKEN.lastIndex).trim()) break;
    const m = TOKEN.exec(src);
    if (!m) fail('#NAME?');
    const [, n, s, fn, sheet, ref, b, op] = m!;
    if (n !== undefined) toks.push({ t: 'n', v: n });
    else if (s !== undefined) toks.push({ t: 's', v: s.replace(/""/g, '"') });
    else if (fn) toks.push({ t: 'fn', v: fn.toUpperCase() });
    else if (ref) toks.push({ t: 'ref', v: ref.replace(/\$/g, '').toUpperCase(), sheet: sheet?.slice(0, -1).replace(/^'|'$/g, '') });
    else if (b) toks.push({ t: 'b', v: b.toUpperCase() });
    else toks.push({ t: 'op', v: op === ';' ? ',' : op });
  }
  let i = 0;
  const peek = (v: string) => toks[i]?.t === 'op' && toks[i].v === v;
  const take = (v: string) => (peek(v) ? (i++, true) : false);
  const bin = (ops: string[], next: () => Node) => () => {
    let a = next();
    while (toks[i]?.t === 'op' && ops.includes(toks[i].v)) a = { k: 'op', op: toks[i++].v, a, b: next() };
    return a;
  };
  const primary = (): Node => {
    const t = toks[i++];
    if (!t) return fail('#VALUE!');
    if (t.t === 'n') return { k: 'v', v: +t.v };
    if (t.t === 's') return { k: 'v', v: t.v };
    if (t.t === 'b') return { k: 'v', v: t.v === 'TRUE' };
    if (t.t === 'ref') {
      const [a, b] = t.v.split(':').map((x) => /^([A-Z]+)(\d+)$/.exec(x)!);
      if (!b) return { k: 'ref', sheet: t.sheet, c: colIndex(a[1]), r: +a[2] - 1 };
      return { k: 'range', sheet: t.sheet, c1: Math.min(colIndex(a[1]), colIndex(b[1])), r1: Math.min(+a[2], +b[2]) - 1, c2: Math.max(colIndex(a[1]), colIndex(b[1])), r2: Math.max(+a[2], +b[2]) - 1 };
    }
    if (t.t === 'fn') {
      const args: Node[] = [];
      if (!take(')')) {
        do args.push(compare());
        while (take(','));
        if (!take(')')) fail('#VALUE!');
      }
      return { k: 'fn', name: t.v, args };
    }
    if (t.v === '(') {
      const e = compare();
      if (!take(')')) fail('#VALUE!');
      return e;
    }
    if (t.v === '-') return { k: 'neg', a: unary() };
    if (t.v === '+') return unary();
    return fail('#VALUE!');
  };
  const postfix = (): Node => {
    let a = primary();
    while (take('%')) a = { k: 'pct', a };
    return a;
  };
  const unary = postfix;
  const power = bin(['^'], unary);
  const mul = bin(['*', '/'], power);
  const add = bin(['+', '-'], mul);
  const concat = bin(['&'], add);
  const compare = bin(['=', '<>', '<', '>', '<=', '>='], concat);
  const e = compare();
  if (i < toks.length) fail('#VALUE!');
  return e;
}

const num = (v: Val): number => {
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return +v;
  if (v.trim() === '') return 0;
  const n = Number(v.replace(/,/g, ''));
  return Number.isFinite(n) ? n : fail('#VALUE!');
};
const str = (v: Val) => (typeof v === 'boolean' ? (v ? 'TRUE' : 'FALSE') : typeof v === 'number' ? fmt(v) : v);
const truthy = (v: Val) => (typeof v === 'string' ? (v === '' ? false : v.toUpperCase() === 'TRUE' ? true : v.toUpperCase() === 'FALSE' ? false : num(v) !== 0) : !!v);
export const fmt = (n: number) => String(+n.toPrecision(12));

// A typed cell as Excel reads it: a number, a percent, or text (Markdown emphasis left out, "\=" text starting with =).
function literal(raw: string): Val {
  const t = raw.replace(/\*\*|__|`/g, '').trim();
  if (t.startsWith('\\=')) return t.slice(1);
  if (/^-?\d+(\.\d+)?$/.test(t)) return +t;
  if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(t)) return +t.replace(/,/g, '');
  if (/^-?\d+(\.\d+)?%$/.test(t)) return parseFloat(t) / 100;
  return t;
}

// "criteria" of COUNTIF/SUMIF: ">5", "<>x", "=x" or a value
function matches(v: Val, crit: Val) {
  const m = typeof crit === 'string' ? /^(<>|<=|>=|=|<|>)(.*)$/.exec(crit) : null;
  const op = m?.[1] ?? '=';
  const want = m ? literal(m[2]) : crit;
  if (typeof want === 'number') {
    if (typeof v !== 'number') return op === '<>';
    const cmp = v - want;
    return { '=': cmp === 0, '<>': cmp !== 0, '<': cmp < 0, '>': cmp > 0, '<=': cmp <= 0, '>=': cmp >= 0 }[op]!;
  }
  if ((op === '<' || op === '>' || op === '<=' || op === '>=') && (v === '' || typeof v !== 'string')) return false;
  const cmp = str(v).toLowerCase().localeCompare(str(want).toLowerCase());
  return { '=': cmp === 0, '<>': cmp !== 0, '<': cmp < 0, '>': cmp > 0, '<=': cmp <= 0, '>=': cmp >= 0 }[op]!;
}

const ROUND = (n: number, d: number, how: (x: number) => number) => how(n * 10 ** d) / 10 ** d;

// Every cell of every sheet as shown: a formula's result, or its error (#DIV/0!, #REF!, #NAME?, #VALUE!, #CYCLE!).
export function computeSheets(sheets: Sheet[]): string[][][] {
  const memo = new Map<string, Val | FormulaError>();
  const busy = new Set<string>();
  const sheetOf = (name: string | undefined, si: number) => (name === undefined ? si : sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()));
  const cell = (si: number, r: number, c: number): Val => {
    const sh = sheets[si];
    if (!sh) return fail('#REF!');
    const raw = sh.cells[r]?.[c] ?? '';
    if (r === 0 || !raw.startsWith('=')) return literal(raw);
    const key = `${si}:${r}:${c}`;
    if (busy.has(key)) return fail('#CYCLE!');
    if (!memo.has(key)) {
      busy.add(key);
      try {
        memo.set(key, run(parse(raw.slice(1)), si));
      } catch (e) {
        memo.set(key, e instanceof FormulaError ? e : new FormulaError('#VALUE!'));
      } finally {
        busy.delete(key);
      }
    }
    const v = memo.get(key)!;
    if (v instanceof FormulaError) throw v;
    return v;
  };
  // a range's values, row by row
  const range = (n: Extract<Node, { k: 'range' }>, si: number): Val[] => {
    const s = sheetOf(n.sheet, si);
    if (s < 0) return fail('#REF!');
    const cols = Math.max(0, ...sheets[s].cells.map((row) => row.length));
    const out: Val[] = [];
    for (let r = n.r1; r <= Math.min(n.r2, sheets[s].cells.length - 1); r++) for (let c = n.c1; c <= Math.min(n.c2, cols - 1); c++) out.push(cell(s, r, c));
    return out;
  };
  // the values of the arguments; numbers only from ranges (text and blanks there are skipped, as Excel does)
  const nums = (args: Node[], si: number) =>
    args.flatMap((a) => (a.k === 'range' ? range(a, si).filter((v): v is number => typeof v === 'number') : [num(run(a, si))]));
  const run = (n: Node, si: number): Val => {
    switch (n.k) {
      case 'v':
        return n.v;
      case 'ref': {
        const s = sheetOf(n.sheet, si);
        return s < 0 ? fail('#REF!') : cell(s, n.r, n.c);
      }
      case 'range':
        return fail('#VALUE!');
      case 'neg':
        return -num(run(n.a, si));
      case 'pct':
        return num(run(n.a, si)) / 100;
      case 'op': {
        const a = run(n.a, si);
        const b = run(n.b, si);
        switch (n.op) {
          case '+':
            return num(a) + num(b);
          case '-':
            return num(a) - num(b);
          case '*':
            return num(a) * num(b);
          case '/':
            return num(b) === 0 ? fail('#DIV/0!') : num(a) / num(b);
          case '^':
            return num(a) ** num(b);
          case '&':
            return str(a) + str(b);
          default: {
            const cmp = typeof a === 'number' && typeof b === 'number' ? a - b : str(a).toLowerCase().localeCompare(str(b).toLowerCase());
            return { '=': cmp === 0, '<>': cmp !== 0, '<': cmp < 0, '>': cmp > 0, '<=': cmp <= 0, '>=': cmp >= 0 }[n.op]!;
          }
        }
      }
      case 'fn': {
        const a = n.args;
        const arg = (i: number) => (a[i] ? run(a[i], si) : fail('#VALUE!'));
        const all = () => a.flatMap((x) => (x.k === 'range' ? range(x, si) : [run(x, si)]));
        switch (n.name) {
          case 'SUM':
            return nums(a, si).reduce((s, x) => s + x, 0);
          case 'PRODUCT':
            return nums(a, si).reduce((s, x) => s * x, 1);
          case 'AVERAGE': {
            const xs = nums(a, si);
            return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : fail('#DIV/0!');
          }
          case 'MIN':
            return nums(a, si).length ? Math.min(...nums(a, si)) : 0;
          case 'MAX':
            return nums(a, si).length ? Math.max(...nums(a, si)) : 0;
          case 'COUNT':
            return all().filter((v) => typeof v === 'number').length;
          case 'COUNTA':
            return all().filter((v) => v !== '').length;
          case 'COUNTIF':
          case 'SUMIF':
          case 'AVERAGEIF': {
            if (a[0]?.k !== 'range') return fail('#VALUE!');
            const where = range(a[0], si);
            const crit = arg(1);
            if (n.name === 'COUNTIF') return where.filter((v) => matches(v, crit)).length;
            const of = a[2]?.k === 'range' ? range(a[2], si) : where;
            const xs = where.flatMap((v, i) => (matches(v, crit) && typeof of[i] === 'number' ? [of[i] as number] : []));
            return n.name === 'SUMIF' ? xs.reduce((s, x) => s + x, 0) : xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : fail('#DIV/0!');
          }
          case 'ROUND':
            return ROUND(num(arg(0)), a[1] ? num(arg(1)) : 0, Math.round);
          case 'ROUNDUP':
            return ROUND(num(arg(0)), a[1] ? num(arg(1)) : 0, (x) => Math.sign(x) * Math.ceil(Math.abs(x)));
          case 'ROUNDDOWN':
            return ROUND(num(arg(0)), a[1] ? num(arg(1)) : 0, Math.trunc);
          case 'INT':
            return Math.floor(num(arg(0)));
          case 'ABS':
            return Math.abs(num(arg(0)));
          case 'SQRT':
            return num(arg(0)) < 0 ? fail('#NUM!') : Math.sqrt(num(arg(0)));
          case 'POWER':
            return num(arg(0)) ** num(arg(1));
          case 'MOD':
            return num(arg(1)) === 0 ? fail('#DIV/0!') : num(arg(0)) - num(arg(1)) * Math.floor(num(arg(0)) / num(arg(1)));
          case 'IF':
            return truthy(arg(0)) ? arg(1) : a[2] ? arg(2) : false;
          case 'IFERROR':
            try {
              return arg(0);
            } catch (e) {
              if (e instanceof FormulaError) return arg(1);
              throw e;
            }
          case 'AND':
            return all().every(truthy);
          case 'OR':
            return all().some(truthy);
          case 'NOT':
            return !truthy(arg(0));
          case 'CONCAT':
          case 'CONCATENATE':
            return all().map(str).join('');
          case 'LEN':
            return str(arg(0)).length;
          case 'UPPER':
            return str(arg(0)).toUpperCase();
          case 'LOWER':
            return str(arg(0)).toLowerCase();
          case 'TRIM':
            return str(arg(0)).trim().replace(/\s+/g, ' ');
          case 'LEFT': {
            const k = a[1] ? Math.max(0, Math.floor(num(arg(1)))) : 1;
            return str(arg(0)).slice(0, k);
          }
          case 'RIGHT': {
            const k = a[1] ? Math.max(0, Math.floor(num(arg(1)))) : 1;
            return k === 0 ? '' : str(arg(0)).slice(-k);
          }
          default:
            return fail('#NAME?');
        }
      }
    }
  };
  return sheets.map((sh, si) =>
    sh.cells.map((row, r) =>
      row.map((raw, c) => {
        if (r === 0 || !raw.startsWith('=')) {
          const clean = raw.replace(/\*\*|__|`/g, '');
          return clean.startsWith('\\=') ? clean.slice(1) : clean;
        }
        try {
          const v = cell(si, r, c);
          return typeof v === 'number' ? fmt(v) : str(v);
        } catch (e) {
          return e instanceof FormulaError ? e.message : '#VALUE!';
        }
      }),
    ),
  );
}
