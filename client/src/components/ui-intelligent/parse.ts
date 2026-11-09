import { compile, type Expr } from './expr.ts';

// What a reply may draw: a ```ui code block holding one JSON object (the format the AI is taught in
// server/src/chat/ui-blocks.ts). Anything the checks below refuse is shown as the plain code block instead.

export interface Action {
  label: string;
  prompt: string; // put in the chat box when clicked, for the user to send
}
interface Base {
  title?: string;
  note?: string;
  actions?: Action[];
}
export interface Stat {
  label: string;
  value: string;
  unit?: string; // short, beside the value
  caption?: string; // a line under the value
  progress?: number; // 0..100
  trend?: 'up' | 'down';
  icon?: string;
}
export interface Field {
  id: string;
  label: string;
  kind: 'text' | 'textarea' | 'number' | 'select' | 'choice' | 'checks' | 'checkbox';
  options: string[];
  placeholder?: string;
}
export interface Card {
  front: string;
  back: string;
  hint?: string;
}
export interface Question {
  question: string;
  options: string[];
  answer: number; // index in options
  explanation: string;
}
export interface Tile {
  title: string;
  text?: string;
  icon?: string;
  tag?: string; // tiles with tags get filter chips
  badge?: string;
  prompt?: string; // put in the chat box when clicked
}
export interface MindNode {
  label: string;
  children?: MindNode[];
}
export type Block = Base &
  (
    | { type: 'stats'; items: Stat[] }
    | { type: 'chart'; kind: 'bar' | 'line' | 'pie'; labels: string[]; series: { name: string; values: number[] }[]; unit?: string }
    | { type: 'table'; columns: string[]; rows: string[][] }
    | {
        type: 'calculator';
        inputs: { id: string; label: string; min: number; max: number; step: number; value: number; unit?: string }[];
        outputs: { id?: string; label: string; expr: Expr; unit?: string; digits: number; bar: boolean }[];
      }
    | { type: 'cards'; layout: 'grid' | 'list'; items: Tile[] }
    | { type: 'checklist'; ordered: boolean; groups: { name: string; items: { text: string; hint?: string }[] }[] } // ordered: steps to do in turn
    | { type: 'text'; text: string } // Markdown: code, maths, lists (an answer, a worked solution)
    | { type: 'exercises'; items: { title?: string; question: string; hint?: string; answer: string }[] } // Markdown in all but the title
    | { type: 'timeline'; items: { time?: string; title: string; text?: string; done: boolean; icon?: string }[] }
    | { type: 'compare'; options: { name: string; badge?: string; text?: string; pros: string[]; cons: string[]; points: string[] }[] }
    | { type: 'places'; places: { name: string; address?: string; note?: string; lat?: number; lng?: number }[] }
    | { type: 'form'; fields: Field[]; submit: Action }
    | { type: 'study'; levels: { name: string; cards: Card[]; questions: Question[] }[] }
    | { type: 'mindmap'; root: MindNode }
    | { type: 'tabs'; tabs: { label: string; blocks: Block[] }[] }
    | { type: 'section'; blocks: Block[] } // several blocks one under another, e.g. a plan and its checklist
  );
export type BlockType = Block['type'];

class Bad extends Error {}
type Raw = Record<string, unknown>;

const obj = (v: unknown, at: string): Raw => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Bad(`${at} must be an object`);
  return v as Raw;
};
const str = (v: unknown, at: string, max = 400): string => {
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v !== 'string' || !v.trim()) throw new Bad(`${at} must be text`);
  return v.trim().slice(0, max);
};
const num = (v: unknown, at: string): number => {
  const n = typeof v === 'string' && v.trim() ? Number(v.replace(/[,_\s]/g, '')) : v;
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Bad(`${at} must be a number`);
  return n;
};
// Missing or empty optional fields become undefined; ones that are there must be right.
const opt = <T>(v: unknown, f: (v: unknown) => T): T | undefined => (v === undefined || v === null || v === '' ? undefined : f(v));
// Longer lists than `max` are cut rather than refused.
const list = <T>(v: unknown, at: string, max: number, f: (x: unknown, at: string) => T, min = 1): T[] => {
  if (!Array.isArray(v) || v.length < min) throw new Bad(`${at} must be a list of at least ${min}`);
  return v.slice(0, max).map((x, i) => f(x, `${at}[${i}]`));
};
const strs = (v: unknown, at: string, max: number, min = 1) => list(v, at, max, (x, a) => str(x, a), min);
const optStrs = (v: unknown, at: string, max: number) => opt(v, (x) => strs(x, at, max, 0)) ?? [];
const ID = /^[A-Za-z_]\w*$/;
const id = (v: unknown, at: string) => {
  const s = str(v, at, 40);
  if (!ID.test(s)) throw new Bad(`${at} must be a name like monthly_income`);
  return s;
};

const action = (v: unknown, at: string): Action => {
  const a = obj(v, at);
  return { label: str(a.label, `${at}.label`, 60), prompt: str(a.prompt, `${at}.prompt`, 2000) };
};

function mind(v: unknown, at: string, depth: number, count: { n: number }): MindNode {
  if (++count.n > 120) throw new Bad('mindmap: at most 120 nodes');
  const n = obj(v, at);
  const kids = depth < 4 ? opt(n.children, (c) => list(c, `${at}.children`, 12, (x, a) => mind(x, a, depth + 1, count), 0)) : undefined;
  return { label: str(n.label, `${at}.label`, 120), ...(kids?.length && { children: kids }) };
}

// The icon names the AI is given (server/src/chat/ui-blocks.ts), drawn by ICONS in Views.tsx, and other words models pick
// for the same pictures.
export const ICON_NAMES = new Set(
  'wallet money target calendar chart users clock star check alert trending pin book heart zap cart home globe brain bot code idea rocket flag dashboard search tool palette school database monitor phone bug workflow image pen wand file shield tasks kanban timer compass sparkles map chat layers branch'.split(' '),
);
const ICON_ALIASES: Record<string, string> = {
  document: 'file', doc: 'file', note: 'file', paper: 'file', text: 'file', report: 'file', outline: 'file', page: 'file',
  slide: 'layers', presentation: 'monitor', screen: 'monitor', laptop: 'monitor', computer: 'monitor', mobile: 'phone',
  quiz: 'tasks', quizzes: 'tasks', test: 'tasks', exam: 'tasks', checklist: 'tasks', todo: 'tasks', list: 'tasks', task: 'tasks',
  question: 'chat', message: 'chat', mail: 'chat', email: 'chat', comment: 'chat', discussion: 'chat', talk: 'chat',
  education: 'school', graduation: 'school', student: 'school', class: 'school', study: 'book', learn: 'book', learning: 'book', library: 'book', reading: 'book',
  team: 'users', people: 'users', user: 'users', person: 'users', group: 'users', community: 'users',
  time: 'clock', hour: 'clock', deadline: 'timer', stopwatch: 'timer', date: 'calendar', schedule: 'calendar', event: 'calendar',
  location: 'pin', place: 'pin', mappin: 'pin', address: 'pin',
  dollar: 'money', finance: 'money', cash: 'money', price: 'money', cost: 'money', budget: 'wallet', payment: 'wallet',
  growth: 'trending', trend: 'trending', increase: 'trending', warning: 'alert', danger: 'alert', risk: 'alert', error: 'alert',
  success: 'check', done: 'check', complete: 'check', ok: 'check', lightbulb: 'idea', bulb: 'idea', tip: 'idea', hint: 'idea',
  ai: 'brain', mind: 'brain', think: 'brain', robot: 'bot', agent: 'bot', settings: 'tool', gear: 'tool', wrench: 'tool', tools: 'tool',
  analytics: 'chart', stat: 'chart', graph: 'chart', bar: 'chart', goal: 'target', aim: 'target', objective: 'target',
  security: 'shield', lock: 'shield', safe: 'shield', web: 'globe', world: 'globe', internet: 'globe', language: 'globe',
  photo: 'image', picture: 'image', design: 'palette', art: 'palette', color: 'palette', write: 'pen', edit: 'pen', draw: 'pen',
  magic: 'wand', launch: 'rocket', start: 'rocket', speed: 'zap', fast: 'zap', energy: 'zap', power: 'zap', love: 'heart', health: 'heart',
  favorite: 'star', rating: 'star', shop: 'cart', shopping: 'cart', store: 'cart', house: 'home', data: 'database', storage: 'database',
  process: 'workflow', flow: 'workflow', step: 'workflow', pipeline: 'workflow', git: 'branch', stack: 'layers', layer: 'layers',
  explore: 'compass', navigation: 'compass', direction: 'compass', board: 'kanban', debug: 'bug', find: 'search', magnifier: 'search',
  terminal: 'code', programming: 'code', developer: 'code', milestone: 'flag', finish: 'flag', sparkle: 'sparkles', new: 'sparkles',
};
// An icon name the app draws, from what the AI wrote ("Document", "map-pin", "lucide-users", "slides"); undefined if none fits.
export function iconKey(name?: string) {
  if (!name) return undefined;
  const n = name.toLowerCase().replace(/^lucide/, '').replace(/[^a-z]/g, '');
  for (const k of [n, n.replace(/s$/, ''), n.replace(/es$/, '')]) if (ICON_NAMES.has(k) || ICON_ALIASES[k]) return ICON_NAMES.has(k) ? k : ICON_ALIASES[k];
}
// Items in one block line up only if all of them have an icon or none has: when some do, the rest get `fallback`.
const fillIcons = <T extends { icon?: string }>(items: T[], fallback: string): T[] => {
  const keys = items.map((x) => iconKey(x.icon));
  const any = keys.some(Boolean);
  return items.map((x, i) => ({ ...x, icon: keys[i] ?? (any ? fallback : undefined) }));
};

function body(b: Raw, type: string, nested: boolean): Block {
  switch (type) {
    case 'stats':
      return {
        type,
        items: fillIcons(list(b.items, 'items', 8, (v, at) => {
          const s = obj(v, at);
          const progress = opt(s.progress, (p) => Math.min(100, Math.max(0, num(p, `${at}.progress`))));
          const trend = s.trend === 'up' || s.trend === 'down' ? s.trend : undefined;
          const [unit, rest] = splitUnit(opt(s.unit, (u) => str(u, `${at}.unit`, 60)));
          const caption = opt(s.text, (t) => str(t, `${at}.text`, 120)) ?? rest;
          return { label: str(s.label, `${at}.label`, 80), value: str(s.value, `${at}.value`, 40), unit, caption, progress, trend, icon: opt(s.icon, (i) => str(i, `${at}.icon`, 30)) };
        }), 'chart'),
      };
    case 'chart': {
      const kind = b.kind === 'line' || b.kind === 'pie' ? b.kind : 'bar';
      const labels = strs(b.labels, 'labels', 40, 2);
      const series = list(b.series, 'series', kind === 'pie' ? 1 : 5, (v, at) => {
        const s = obj(v, at);
        const values = list(s.values, `${at}.values`, labels.length, (x, a) => num(x, a));
        if (values.length !== labels.length) throw new Bad(`${at}.values needs one number per label (${labels.length})`);
        if (kind === 'pie' && values.some((x) => x < 0)) throw new Bad('a pie chart cannot show negative values');
        return { name: opt(s.name, (n) => str(n, `${at}.name`, 60)) ?? '', values };
      });
      return { type, kind, labels, series, unit: opt(b.unit, (u) => str(u, 'unit', 30)) };
    }
    case 'table': {
      const columns = strs(b.columns, 'columns', 12);
      const rows = list(b.rows, 'rows', 300, (r, at) => {
        if (!Array.isArray(r)) throw new Bad(`${at} must be a list of cells`);
        return columns.map((_, k) => (r[k] === undefined || r[k] === null ? '' : typeof r[k] === 'object' ? JSON.stringify(r[k]) : String(r[k]).slice(0, 400)));
      });
      return { type, columns, rows };
    }
    case 'calculator': {
      // refused rather than cut: the formulas would name the inputs left out
      if (Array.isArray(b.inputs) && b.inputs.length > 16) throw new Bad('a calculator has at most 16 inputs');
      const inputs = list(b.inputs, 'inputs', 16, (v, at) => {
        const x = obj(v, at);
        const min = num(x.min ?? 0, `${at}.min`);
        const max = num(x.max, `${at}.max`);
        if (max <= min) throw new Bad(`${at}: max must be more than min`);
        const value = Math.min(max, Math.max(min, num(x.value ?? min, `${at}.value`)));
        const step = opt(x.step, (s) => num(s, `${at}.step`)) ?? (max - min) / 100;
        if (step <= 0) throw new Bad(`${at}.step must be more than 0`);
        return { id: id(x.id, `${at}.id`), label: str(x.label, `${at}.label`, 80), min, max, step, value, unit: opt(x.unit, (u) => str(u, `${at}.unit`, 20)) };
      });
      const names = new Set(inputs.map((x) => x.id));
      const outputs = list(b.outputs, 'outputs', 8, (v, at) => {
        const o = obj(v, at);
        let expr: Expr;
        try {
          expr = compile(str(o.expr, `${at}.expr`, 300), names);
        } catch (e) {
          throw new Bad(`${at}.expr: ${(e as Error).message}`);
        }
        // an output with an id can be used by the ones after it
        const oid = opt(o.id, (x) => id(x, `${at}.id`));
        if (oid) names.add(oid);
        const digits = Math.min(6, Math.max(0, Math.round(opt(o.digits, (d) => num(d, `${at}.digits`)) ?? 2)));
        return { id: oid, label: str(o.label, `${at}.label`, 80), expr, unit: opt(o.unit, (u) => str(u, `${at}.unit`, 20)), digits, bar: o.bar === true };
      });
      return { type, inputs, outputs };
    }
    case 'cards':
      return {
        type,
        layout: b.layout === 'list' ? 'list' : 'grid',
        items: fillIcons(list(b.items, 'items', 24, (v, at) => {
          const t = obj(v, at);
          const s = (k: string, max: number) => opt(t[k], (x) => str(x, `${at}.${k}`, max));
          return { title: str(t.title, `${at}.title`, 80), text: s('text', 1000), icon: s('icon', 30), tag: s('tag', 30), badge: s('badge', 30), prompt: s('prompt', 2000) };
        }), 'sparkles'),
      };
    case 'checklist': {
      const group = (v: unknown, at: string) => {
        const g = obj(v, at);
        // an item is its text, or {"text","hint"} with a hint the user can open
        const item = (x: unknown, a: string) => {
          if (typeof x !== 'object' || x === null) return { text: str(x, a, 200) };
          const t = obj(x, a);
          return { text: str(t.text, `${a}.text`, 200), hint: opt(t.hint, (h) => str(h, `${a}.hint`, 2000)) };
        };
        return { name: opt(g.name, (n) => str(n, `${at}.name`, 60)) ?? '', items: list(g.items, `${at}.items`, 30, item) };
      };
      return { type, ordered: b.ordered === true, groups: b.groups !== undefined ? list(b.groups, 'groups', 6, group) : [group({ items: b.items }, 'checklist')] };
    }
    case 'text':
      return { type, text: str(b.text, 'text', 8000) };
    case 'exercises':
      return {
        type,
        items: list(b.items, 'items', 12, (v, at) => {
          const e = obj(v, at);
          return {
            title: opt(e.title, (x) => str(x, `${at}.title`, 120)),
            question: str(e.question, `${at}.question`, 3000),
            hint: opt(e.hint, (x) => str(x, `${at}.hint`, 2000)),
            answer: str(e.answer, `${at}.answer`, 4000),
          };
        }),
      };
    case 'timeline':
      return {
        type,
        items: list(b.items, 'items', 30, (v, at) => {
          const t = obj(v, at);
          return { time: opt(t.time, (x) => str(x, `${at}.time`, 40)), title: str(t.title, `${at}.title`, 120), text: opt(t.text, (x) => str(x, `${at}.text`, 600)), done: t.done === true, icon: iconKey(opt(t.icon, (x) => str(x, `${at}.icon`, 30))) }; // no icon: its number
        }),
      };
    case 'compare':
      return {
        type,
        options: list(b.options, 'options', 4, (v, at) => {
          const o = obj(v, at);
          return {
            name: str(o.name, `${at}.name`, 80),
            badge: opt(o.badge, (x) => str(x, `${at}.badge`, 30)),
            text: opt(o.text, (x) => str(x, `${at}.text`, 400)),
            pros: optStrs(o.pros, `${at}.pros`, 8),
            cons: optStrs(o.cons, `${at}.cons`, 8),
            points: optStrs(o.points, `${at}.points`, 10),
          };
        }, 2),
      };
    case 'places':
      return {
        type,
        places: list(b.places, 'places', 20, (v, at) => {
          const p = obj(v, at);
          const lat = opt(p.lat, (x) => num(x, `${at}.lat`));
          const lng = opt(p.lng, (x) => num(x, `${at}.lng`));
          const ok = lat !== undefined && lng !== undefined && Math.abs(lat) <= 90 && Math.abs(lng) <= 180; // both or neither
          return { name: str(p.name, `${at}.name`, 100), address: opt(p.address, (x) => str(x, `${at}.address`, 200)), note: opt(p.note, (x) => str(x, `${at}.note`, 300)), ...(ok && { lat, lng }) };
        }),
      };
    case 'form': {
      if (Array.isArray(b.fields) && b.fields.length > 12) throw new Bad('a form has at most 12 fields'); // its prompt names them
      const fields = list(b.fields, 'fields', 12, (v, at): Field => {
        const f = obj(v, at);
        const kind = (['text', 'textarea', 'number', 'select', 'choice', 'checks', 'checkbox'] as const).find((k) => k === f.kind) ?? 'text';
        const options = kind === 'select' || kind === 'choice' || kind === 'checks' ? strs(f.options, `${at}.options`, 12, 2) : [];
        return { id: id(f.id, `${at}.id`), label: str(f.label, `${at}.label`, 100), kind, options, placeholder: opt(f.placeholder, (x) => str(x, `${at}.placeholder`, 100)) };
      });
      const submit = action(b.submit, 'submit');
      const known = new Set(fields.map((f) => f.id));
      const unknown = [...submit.prompt.matchAll(/\{(\w+)\}/g)].find((m) => !known.has(m[1]));
      if (unknown) throw new Bad(`submit.prompt uses {${unknown[1]}}, which is not a field`);
      return { type, fields, submit };
    }
    case 'study':
      return {
        type,
        levels: list(b.levels, 'levels', 6, (v, at) => {
          const l = obj(v, at);
          const cards = opt(l.cards, (c) =>
            list(c, `${at}.cards`, 30, (x, a) => {
              const k = obj(x, a);
              return { front: str(k.front, `${a}.front`, 600), back: str(k.back, `${a}.back`, 1200), hint: opt(k.hint, (h) => str(h, `${a}.hint`, 300)) };
            }, 0),
          ) ?? [];
          const questions = opt(l.questions, (c) =>
            list(c, `${at}.questions`, 30, (x, a) => {
              const q = obj(x, a);
              const options = strs(q.options, `${a}.options`, 6, 2);
              const answer = num(q.answer, `${a}.answer`);
              if (!Number.isInteger(answer) || answer < 0 || answer >= options.length) throw new Bad(`${a}.answer must be the index (from 0) of the right option`);
              return { question: str(q.question, `${a}.question`, 600), options, answer, explanation: opt(q.explanation, (e) => str(e, `${a}.explanation`, 800)) ?? '' };
            }, 0),
          ) ?? [];
          if (!cards.length && !questions.length) throw new Bad(`${at} needs cards or questions`);
          return { name: opt(l.name, (n) => str(n, `${at}.name`, 60)) ?? '', cards, questions };
        }),
      };
    case 'mindmap':
      return { type, root: mind(b.root, 'root', 0, { n: 0 }) };
    case 'tabs':
      if (nested) throw new Bad('tabs cannot hold more tabs');
      return {
        type,
        tabs: list(b.tabs, 'tabs', 6, (v, at) => {
          const t = obj(v, at);
          return { label: str(t.label, `${at}.label`, 40), blocks: list(t.blocks, `${at}.blocks`, 6, (x, a) => block(x, a, true)) };
        }),
      };
    case 'section':
      return {
        type,
        blocks: list(b.blocks, 'blocks', 6, (x, a) => {
          const kind = obj(x, a).type;
          if (kind === 'section' || kind === 'tabs') throw new Bad(`a section cannot hold ${kind}`);
          return block(x, a, true);
        }),
      };
    default:
      throw new Bad(`unknown type "${type}"`);
  }
}

function block(v: unknown, at: string, nested: boolean): Block {
  const b = obj(v, at);
  const parsed = body(b, typeof b.type === 'string' ? b.type : '', nested);
  const title = opt(b.title, (x) => str(x, 'title', 120));
  const note = opt(b.note, (x) => str(x, 'note', 400));
  const actions = opt(b.actions, (x) => list(x, 'actions', 4, action, 0));
  return { ...parsed, ...(title && { title }), ...(note && { note }), ...(actions?.length && { actions }) };
}

// LaTeX in a block's strings needs its backslashes doubled in JSON ("$\\frac{1}{2}$"), and models often write one, which
// JSON reads as another character (\f, \t, \n, \b, \r) or refuses (\int, \sqrt). Inside $…$ every lone backslash is
// doubled; elsewhere only the ones JSON would refuse, so a real \n stays a line break.
export function fixLatex(src: string) {
  const math = src.replace(/\$\$[^"]+?\$\$|\$[^$\n"]+?\$/g, (m) => m.replace(/\\+/g, (r) => (r.length % 2 ? `${r}\\` : r)));
  return math.replace(/(?<!\\)((?:\\\\)*)\\(?=[^"\\/bfnrtu]|u(?![0-9a-fA-F]{4}))/g, '$1\\\\');
}

// A string of a block as text and maths: $…$ or \(…\) inline, $$…$$ shown on its own. A $ that opens on a space, closes
// after one or sits before a digit is money ("$5 and $10"), not maths.
export type Piece = { text: string } | { tex: string; display: boolean };
export function splitMath(s: string): Piece[] {
  const out: Piece[] = [];
  let last = 0;
  for (const m of s.matchAll(/\$\$([\s\S]+?)\$\$|\\\(([\s\S]+?)\\\)|\$(?=\S)((?:\\\$|[^$\n])+?)(?<=\S)\$(?!\d)/g)) {
    if (m.index > last) out.push({ text: s.slice(last, m.index) });
    out.push(m[1] !== undefined ? { tex: m[1].trim(), display: true } : { tex: (m[2] ?? m[3]).trim(), display: false });
    last = m.index + m[0].length;
  }
  if (last < s.length) out.push({ text: s.slice(last) });
  return out;
}

// Models lose count of brackets at the end of a deep block ("…}]}]}]}" with one too many, or one missing). Outside
// strings: a closer that closes nothing is dropped, one that skips an open bracket closes that first, and what is still
// open at the end is closed.
export function balance(src: string) {
  const open: string[] = [];
  let out = '';
  let inStr = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (inStr) {
      if (c === '\\') out += c + (src[++i] ?? '');
      else {
        if (c === '"') inStr = false;
        out += c;
      }
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{' || c === '[') open.push(c === '{' ? '}' : ']');
    else if (c === '}' || c === ']') {
      if (!open.includes(c)) continue;
      while (open.at(-1) !== c) out += open.pop();
      open.pop();
    }
    out += c;
  }
  return out + open.reverse().join('');
}

export function parseUi(src: string): { block: Block } | { error: string } {
  let raw: unknown;
  const fixed = fixLatex(src);
  try {
    raw = JSON.parse(fixed);
  } catch {
    try {
      raw = JSON.parse(balance(fixed).replace(/,\s*""\s*}/g, '}')); // models also leave a stray empty key at the end of an object
    } catch {
      return { error: 'not valid JSON' };
    }
  }
  try {
    return { block: block(raw, 'block', false) };
  } catch (e) {
    if (e instanceof Bad) return { error: e.message };
    throw e;
  }
}

// A stat's unit as models write it: "%", "triệu đồng", or a whole phrase like "% nền tảng". What is short stays by the
// number; a phrase goes to the line under it (keeping a leading sign like % by the number), so cards do not wrap.
export function splitUnit(u?: string): [string | undefined, string | undefined] {
  if (!u) return [undefined, undefined];
  const m = /^([^\p{L}\d\s]{1,3})\s+(\S.*)$/u.exec(u);
  if (m) return [m[1], m[2]];
  return u.length <= 12 ? [u, undefined] : [undefined, u];
}

// The number a table cell starts with, to sort by: "12", "1.234,5", "1,234.5", "12 triệu", "5%". The last mark is the
// decimal one when both are used, when 1-2 digits follow it or after a lone 0; otherwise marks group thousands.
export function numOf(s: string) {
  const t = /^[-+]?\d[\d.,\s]*/.exec(s.trim())?.[0].replace(/[\s.,]+$/, '').replace(/\s/g, '');
  if (!t) return null;
  const last = Math.max(t.lastIndexOf('.'), t.lastIndexOf(','));
  const decimal = last >= 0 && (t.length - last - 1 < 3 || (t.includes('.') && t.includes(',')) || /^[-+]?0$/.test(t.slice(0, last)));
  const n = Number(decimal ? `${t.slice(0, last).replace(/[.,]/g, '')}.${t.slice(last + 1)}` : t.replace(/[.,]/g, ''));
  return Number.isFinite(n) ? n : null;
}

// A form's prompt with each {id} replaced by what was entered.
export const fillPrompt = (prompt: string, values: Record<string, string>) => prompt.replace(/\{(\w+)\}/g, (_, k: string) => values[k]?.trim() || '(not given)');
