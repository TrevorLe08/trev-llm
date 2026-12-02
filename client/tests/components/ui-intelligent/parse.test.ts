import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compile } from '../../../src/components/ui-intelligent/expr.ts';
import { ICON_NAMES, balance, fillPrompt, fixLatex, iconKey, numOf, parseUi, splitMath, splitUnit, type Block } from '../../../src/components/ui-intelligent/parse.ts';

const ok = (v: unknown) => {
  const r = parseUi(JSON.stringify(v));
  if ('error' in r) assert.fail(r.error);
  return r.block;
};
const bad = (v: unknown) => {
  const r = parseUi(typeof v === 'string' ? v : JSON.stringify(v));
  assert.ok('error' in r, 'should be refused');
  return r.error;
};

test('formulas: precedence, brackets, functions, names; no code runs', () => {
  const f = (s: string, v: Record<string, number> = {}) => compile(s, new Set(Object.keys(v)))(v);
  assert.equal(f('1 + 2 * 3'), 7);
  assert.equal(f('(1 + 2) * 3'), 9);
  assert.equal(f('-2^2'), -4);
  assert.equal(f('2^3^2'), 512);
  assert.equal(f('round(income - spend, 1) / 1e3', { income: 9000.26, spend: 6000 }), 3.0003);
  assert.equal(f('max(1, 5, 3) + min(4, 2)'), 7);
  assert.throws(() => f('alert(1)'), /unknown function/);
  assert.throws(() => f('constructor(1)'), /unknown function/);
  // a tank lying on its side: R²·acos((R-h)/R) - (R-h)·√(2Rh-h²), half full = half the circle
  assert.ok(Math.abs(f('R^2*acos(clamp((R-h)/R, -1, 1)) - (R-h)*sqrt(2*R*h - h^2)', { R: 1, h: 1 }) - Math.PI / 2) < 1e-12);
  assert.equal(f('pi * r^2', { r: 2 }), 4 * Math.PI);
  assert.equal(f('e', { e: 5 }), 5); // an input named like a constant wins
  assert.equal(f('round(atan2(1, 1) * 180 / pi)'), 45);
  assert.throws(() => f('constructor'), /not an input/);
  assert.throws(() => f('10%'), /unexpected "%"/);
  assert.throws(() => f('(1 + 2'), /ends too early/);
  assert.throws(() => f('1 2'), /unexpected "2"/);
});

test('calculator: values clamp into range, outputs can use earlier outputs', () => {
  const b = ok({
    type: 'calculator',
    inputs: [{ id: 'income', label: 'Thu nhập', min: 1e6, max: 5e7, step: 1e5, value: 9e9 }, { id: 'spend', label: 'Chi', max: '50,000,000', value: 6e6 }],
    outputs: [{ id: 'left', label: 'Còn lại', expr: 'income - spend' }, { label: 'Tỷ lệ', expr: 'left / income * 100', unit: '%', digits: 0 }],
  }) as Extract<Block, { type: 'calculator' }>;
  assert.deepEqual(b.inputs.map((i) => [i.value, i.min, i.max]), [[5e7, 1e6, 5e7], [6e6, 0, 5e7]]);
  const v = { income: 9e6, spend: 6e6, left: 3e6 };
  assert.deepEqual(b.outputs.map((o) => o.expr(v)), [3e6, (3e6 / 9e6) * 100]);
  assert.match(bad({ type: 'calculator', inputs: [{ id: 'a', label: 'A', max: 1 }], outputs: [{ label: 'x', expr: 'b * 2' }] }), /outputs\[0\]\.expr: "b"/);
  assert.match(bad({ type: 'calculator', inputs: [{ id: 'a b', label: 'A', max: 1 }], outputs: [] }), /name like/);
  // a 10-input budget (a real reply): every input is kept, so a formula naming the 10th works
  const ids = Array.from({ length: 10 }, (_, i) => `x${i}`);
  const big = ok({ type: 'calculator', inputs: ids.map((id) => ({ id, label: id, max: 10, value: 1 })), outputs: [{ label: 'sum', expr: ids.join('+') }] });
  assert.equal(big.type === 'calculator' && big.outputs[0].expr(Object.fromEntries(ids.map((id) => [id, 1]))), 10);
  assert.match(bad({ type: 'calculator', inputs: Array.from({ length: 17 }, (_, i) => ({ id: `x${i}`, label: 'x', max: 1 })), outputs: [{ label: 's', expr: 'x0' }] }), /at most 16 inputs/);
});

test('charts need one number per label; pies have one series without negatives', () => {
  const b = ok({ type: 'chart', kind: 'bar', title: 'Doanh thu', labels: ['T1', 'T2'], series: [{ name: 'DT', values: [12, '18'] }] });
  assert.deepEqual(b, { type: 'chart', kind: 'bar', title: 'Doanh thu', labels: ['T1', 'T2'], series: [{ name: 'DT', values: [12, 18] }], unit: undefined });
  assert.match(bad({ type: 'chart', labels: ['a', 'b'], series: [{ values: [1] }] }), /one number per label/);
  assert.match(bad({ type: 'chart', kind: 'pie', labels: ['a', 'b'], series: [{ values: [1, -1] }] }), /negative/);
});

test('table cells become text and rows are padded to the columns', () => {
  const b = ok({ type: 'table', columns: ['Tháng', 'Doanh thu'], rows: [['T1', 12], ['T2']] });
  assert.deepEqual('rows' in b && b.rows, [['T1', '12'], ['T2', '']]);
});

test('checklist from items or groups; an item may carry a hint; steps when ordered', () => {
  assert.deepEqual(ok({ type: 'checklist', items: ['a', 'b'] }), { type: 'checklist', ordered: false, groups: [{ name: '', items: [{ text: 'a' }, { text: 'b' }] }] });
  const b = ok({ type: 'checklist', ordered: true, groups: [{ name: 'G', items: [{ text: 'Đọc n', hint: 'Dùng `cin >> n`' }, { text: 'x', hint: '' }] }] });
  assert.deepEqual(b.type === 'checklist' && [b.ordered, b.groups[0].items], [true, [{ text: 'Đọc n', hint: 'Dùng `cin >> n`' }, { text: 'x', hint: undefined }]]);
  assert.match(bad({ type: 'checklist', items: [{ hint: 'no text' }] }), /items\[0\]\.text must be text/);
});

test('icons: other names map to ours; when some items have one, the rest get a default so they line up', () => {
  assert.deepEqual(['Document', 'map-pin', 'lucide-users', 'slides', 'notes', 'quizzes', 'books', 'nonsense', ''].map((n) => iconKey(n)), ['file', 'pin', 'users', 'layers', 'file', 'tasks', 'book', undefined, undefined]);
  const c = ok({ type: 'cards', items: [{ title: 'a', icon: 'presentation' }, { title: 'b', icon: 'weird' }, { title: 'c' }] });
  assert.deepEqual(c.type === 'cards' && c.items.map((t) => t.icon), ['monitor', 'sparkles', 'sparkles']);
  const none = ok({ type: 'cards', items: [{ title: 'a', icon: 'weird' }, { title: 'b' }] });
  assert.deepEqual(none.type === 'cards' && none.items.map((t) => t.icon), [undefined, undefined]); // none fits: no icons at all
  const s = ok({ type: 'stats', items: [{ label: 'x', value: '1', icon: 'money' }, { label: 'y', value: '2' }] });
  assert.deepEqual(s.type === 'stats' && s.items.map((t) => t.icon), ['money', 'chart']);
  const t = ok({ type: 'timeline', items: [{ title: 'x', icon: 'deadline' }, { title: 'y' }] });
  assert.deepEqual(t.type === 'timeline' && t.items.map((x) => x.icon), ['timer', undefined]); // a timeline step without one shows its number
});

test('exercises: each needs a question and an answer; title and hint are optional', () => {
  const b = ok({ type: 'exercises', items: [{ title: 'Quãng đường', question: 'Tính $\\int_0^4 v\\,dt$', hint: 'Lấy nguyên hàm', answer: '$80$ m' }, { question: 'q', answer: 'a', hint: '' }] });
  assert.deepEqual(b.type === 'exercises' && b.items, [
    { title: 'Quãng đường', question: 'Tính $\\int_0^4 v\\,dt$', hint: 'Lấy nguyên hàm', answer: '$80$ m' },
    { title: undefined, question: 'q', hint: undefined, answer: 'a' },
  ]);
  assert.match(bad({ type: 'exercises', items: [{ question: 'q' }] }), /items\[0\]\.answer must be text/);
});

test('text: a Markdown passage, required', () => {
  assert.deepEqual(ok({ type: 'text', title: 'Đáp án', text: '```cpp\nint main() {}\n```' }), { type: 'text', title: 'Đáp án', text: '```cpp\nint main() {}\n```' });
  assert.match(bad({ type: 'text' }), /text must be text/);
});

test('study: levels hold cards, questions or both; answers must point at an option', () => {
  const b = ok({ type: 'study', levels: [{ name: 'Cơ bản', cards: [{ front: 'AI?', back: 'Trí tuệ nhân tạo', hint: 'Tự giải thích trước' }] }, { questions: [{ question: 'q', options: ['a', 'b'], answer: '1' }] }] });
  assert.deepEqual(b.type === 'study' && b.levels.map((l) => [l.name, l.cards.length, l.questions.map((q) => q.answer)]), [['Cơ bản', 1, []], ['', 0, [1]]]);
  assert.match(bad({ type: 'study', levels: [{ name: 'x' }] }), /needs cards or questions/);
  assert.match(bad({ type: 'study', levels: [{ questions: [{ question: 'q', options: ['a', 'b'], answer: 2 }] }] }), /index \(from 0\)/);
  assert.match(bad({ type: 'quiz', questions: [] }), /unknown type/); // replaced by study
});

test('forms: prompts only use their fields, and are filled in', () => {
  const b = ok({ type: 'form', fields: [{ id: 'city', label: 'Thành phố' }, { id: 'days', label: 'Số ngày', kind: 'number' }], submit: { label: 'Lên lịch', prompt: 'Lịch {days} ngày ở {city}' } });
  assert.equal(b.type === 'form' && fillPrompt(b.submit.prompt, { city: 'Huế', days: ' ' }), 'Lịch (not given) ngày ở Huế');
  assert.match(bad({ type: 'form', fields: [{ id: 'a', label: 'A' }], submit: { label: 'x', prompt: '{b}' } }), /\{b\}/);
  assert.match(bad({ type: 'form', fields: [{ id: 'a', label: 'A', kind: 'select', options: ['x'] }], submit: { label: 'x', prompt: 'y' } }), /at least 2/);
  assert.match(bad({ type: 'form', fields: [{ id: 'a', label: 'A', kind: 'checks' }], submit: { label: 'x', prompt: 'y' } }), /options/);
});

test('cards: grid by default, list when asked; each needs a title', () => {
  const b = ok({ type: 'cards', layout: 'list', items: [{ title: 'Research Agent', icon: 'search', tag: 'AI', prompt: 'Build one' }, { title: 'Tutor' }] });
  assert.ok(b.type === 'cards' && b.layout === 'list' && b.items[0].prompt === 'Build one' && b.items[1].text === undefined);
  assert.equal(ok({ type: 'cards', items: [{ title: 'x' }] }).type === 'cards' && (ok({ type: 'cards', items: [{ title: 'x' }] }) as Extract<Block, { type: 'cards' }>).layout, 'grid');
  assert.match(bad({ type: 'cards', items: [{ text: 'no title' }] }), /title/);
});

test('a section stacks blocks, also inside a tab, but holds no tabs or sections', () => {
  const plan = { type: 'section', title: 'Plan', blocks: [{ type: 'timeline', items: [{ title: 'Day 1' }] }, { type: 'checklist', items: ['x'] }] };
  const b = ok(plan) as Extract<Block, { type: 'section' }>;
  assert.deepEqual(b.blocks.map((x) => x.type), ['timeline', 'checklist']);
  assert.equal(ok({ type: 'tabs', tabs: [{ label: 'A', blocks: [plan] }] }).type, 'tabs');
  assert.match(bad({ type: 'section', blocks: [plan] }), /cannot hold section/);
  assert.match(bad({ type: 'section', blocks: [{ type: 'tabs', tabs: [] }] }), /cannot hold tabs/);
});

test('tabs hold other blocks but not more tabs; title, note and actions are kept', () => {
  const b = ok({ type: 'tabs', title: 'T', note: 'n', actions: [{ label: 'Go', prompt: 'p' }], tabs: [{ label: 'A', blocks: [{ type: 'checklist', items: ['x'] }] }] });
  assert.deepEqual([b.title, b.note, b.actions], ['T', 'n', [{ label: 'Go', prompt: 'p' }]]);
  assert.match(bad({ type: 'tabs', tabs: [{ label: 'A', blocks: [{ type: 'tabs', tabs: [] }] }] }), /more tabs/);
});

test('broken or unknown blocks are refused with a reason', () => {
  assert.equal(bad('{"type": "stats", "items": [,]}'), 'not valid JSON');
  assert.match(bad('{"type": "stats", "items": ['), /items must be a list/); // cut off: closed, then refused for what it lacks
  assert.match(bad({ type: 'video' }), /unknown type "video"/);
  assert.match(bad([1]), /must be an object/);
  assert.match(bad({ type: 'stats', items: [{ label: 'x' }] }), /items\[0\]\.value must be text/);
  assert.match(bad({ type: 'compare', options: [{ name: 'only one' }] }), /at least 2/);
});

test('places keep coordinates only when both are valid; mind maps stop at 4 levels', () => {
  const p = ok({ type: 'places', places: [{ name: 'Hồ Gươm', lat: 21.03, lng: 105.85 }, { name: 'X', lat: 200, lng: 1 }] });
  assert.deepEqual(p.type === 'places' && p.places.map((x) => [x.lat, x.lng]), [[21.03, 105.85], [undefined, undefined]]);
  const deep = (n: number): unknown => ({ label: `L${n}`, children: n < 7 ? [deep(n + 1)] : [] });
  const m = ok({ type: 'mindmap', root: deep(0) });
  let depth = 0;
  for (let n = m.type === 'mindmap' ? m.root : undefined; n?.children; n = n.children[0]) depth++;
  assert.equal(depth, 4);
});

test('table cells sort by the number they start with, in either way of writing it', () => {
  assert.deepEqual(['12', '1.234,5', '1,234.5', '12 triệu', '5%', '12.345', '0.125', '-3', 'T1', ''].map(numOf), [12, 1234.5, 1234.5, 12, 5, 12345, 0.125, -3, null, null]);
});

test('stat units: short ones stay by the number, phrases go under it, a leading % stays by the number', () => {
  assert.deepEqual(['%', 'triệu đồng', '% nền tảng', '% giúp giải quyết vấn đề', 'đơn vị diện tích', undefined].map(splitUnit), [
    ['%', undefined],
    ['triệu đồng', undefined],
    ['%', 'nền tảng'],
    ['%', 'giúp giải quyết vấn đề'],
    [undefined, 'đơn vị diện tích'],
    [undefined, undefined],
  ]);
  const b = ok({ type: 'stats', items: [{ label: 'Vị mặn', value: 40, unit: '% nền tảng' }, { label: 'x', value: 1, unit: 'đ', text: 'mỗi tháng' }] });
  assert.deepEqual(b.type === 'stats' && b.items.map((s) => [s.value, s.unit, s.caption]), [['40', '%', 'nền tảng'], ['1', 'đ', 'mỗi tháng']]);
});

test('LaTeX written with single backslashes still reads; correct JSON and real line breaks are kept', () => {
  // a JSON string as the model wrote it (raw) → the text it meant
  const read = (raw: string) => JSON.parse(fixLatex(`"${raw}"`)) as string;
  assert.equal(read(String.raw`Tính $\frac{1}{2} + \beta$`), String.raw`Tính $\frac{1}{2} + \beta$`); // \f, \b: form feed, backspace
  assert.equal(read(String.raw`Tính $\\frac{1}{2}$`), String.raw`Tính $\frac{1}{2}$`); // doubled as JSON wants: kept
  assert.equal(read(String.raw`\int_0^3 2x\,dx và \(\sqrt{x}\)`), String.raw`\int_0^3 2x\,dx và \(\sqrt{x}\)`); // escapes JSON refuses
  assert.equal(read(String.raw`\underline{a}`), String.raw`\underline{a}`);
  assert.equal(read(String.raw`dòng 1\ndòng 2`), 'dòng 1\ndòng 2'); // outside maths, \n is a line break
  const quiz = parseUi(String.raw`{"type":"study","levels":[{"questions":[{"question":"Nếu $A \cap B = \emptyset$ thì?","options":["$\frac{1}{2}$","$\theta$"],"answer":0}]}]}`);
  assert.ok('block' in quiz && quiz.block.type === 'study');
  assert.deepEqual([quiz.block.levels[0].questions[0].question, ...quiz.block.levels[0].questions[0].options], [String.raw`Nếu $A \cap B = \emptyset$ thì?`, String.raw`$\frac{1}{2}$`, String.raw`$\theta$`]);
});

test('maths in a string: $…$, \\(…\\) and $$…$$; money is left alone', () => {
  assert.deepEqual(splitMath(String.raw`A $x^2$ và \(y\) rồi $$\int f$$`), [
    { text: 'A ' },
    { tex: 'x^2', display: false },
    { text: ' và ' },
    { tex: 'y', display: false },
    { text: ' rồi ' },
    { tex: String.raw`\int f`, display: true },
  ]);
  assert.deepEqual(splitMath('costs $5 and $10'), [{ text: 'costs $5 and $10' }]);
  assert.deepEqual(splitMath('no maths'), [{ text: 'no maths' }]);
});


test('the icon names are the same where they are drawn and where the AI is told them', async () => {
  const { readFile } = await import('node:fs/promises');
  const views = await readFile(new URL('../../../src/components/ui-intelligent/Views.tsx', import.meta.url), 'utf8');
  const drawn = /const ICONS[^{]*\{([^}]*)\}/.exec(views)![1].match(/^\s*(\w+):/gm)!.map((k) => k.trim().slice(0, -1));
  const prompt = await readFile(new URL('../../../../server/src/chat/ui-blocks.ts', import.meta.url), 'utf8');
  const told = /icons: ([a-z ]+)/.exec(prompt)![1].trim().split(' ');
  assert.deepEqual([drawn.sort(), told.sort()], [[...ICON_NAMES].sort(), [...ICON_NAMES].sort()]);
});

test('brackets a model miscounted are put right; brackets inside strings are left alone', () => {
  const tabs = { type: 'tabs', tabs: [{ label: 'A', blocks: [{ type: 'text', text: 'if (a[0]) { x(); } "q" \\' }] }] };
  const json = JSON.stringify(tabs);
  assert.equal(balance(json), json); // correct JSON is kept as it is
  assert.deepEqual(ok(tabs), (parseUi(`${json}]}`) as { block: Block }).block); // one too many at the end
  assert.ok('block' in parseUi(json.slice(0, -2))); // the last two missing
  assert.ok('block' in parseUi(json.replace('}]}]}', '}]}}'))); // a "]" skipped before a "}"
  assert.ok('error' in parseUi('{"type": "text", "text": }'));
  assert.ok('block' in parseUi('{"type":"exercises","items":[{"question":"q","answer":"a",""},{"question":"r","answer":"b"}]}')); // a stray "" ending an object
});
