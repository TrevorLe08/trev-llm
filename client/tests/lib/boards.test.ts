import '../browser-globals.ts';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mentionAt, namedIn, shortId, sentAlong, arrange, charactersOf, fitAspect, fitOptions, nameFrom, stacks, topOf, type BoardItem, type Makers, type Options } from '../../src/components/generation/boards.ts';

const item = (id: string, over: Partial<BoardItem> = {}): BoardItem => ({ id, root_id: id, kind: 'image', prompt: id, options: {}, refs: [], character: null, status: 'done', error: null, attachment_id: id, model: 'm', created_at: 1, started_at: null, folder_id: null, ...over });

test('a picture and its edits are one card showing the newest that worked', () => {
  const items = [item('fox'), item('clip', { kind: 'video' }), item('fox2', { root_id: 'fox', character: 'Red' }), item('fox3', { root_id: 'fox', status: 'error' })];
  assert.deepEqual(stacks(items).map((v) => v.map((i) => i.id)), [['clip'], ['fox', 'fox2', 'fox3']]);
  assert.equal(topOf(stacks(items)[1]).id, 'fox2');
  assert.equal(topOf([items[0], item('now', { status: 'running' })]).id, 'now');
  assert.deepEqual(stacks(items, 'video').map((v) => v[0].id), ['clip']);
  assert.deepEqual(stacks(items, 'all', 'RED').map((v) => v[0].id), ['fox']);
  assert.deepEqual(charactersOf(items).map((i) => i.id), ['fox2']);
});

test('which pictures went along: those the server sent, else those the agent asked for', () => {
  const items = [item('aaaaaaaa'), item('bbbbbbbb'), item('cccccccc', { character: 'Goku' }), item('dddddddd', { refs: ['bbbbbbbb'], attachment_id: 'file' })];
  const sent = (args: object, file?: { id: string; path: string }) => sentAlong({ args: JSON.stringify(args), file }, items).map((i) => i.id);
  assert.deepEqual(sent({ prompt: 'a cat', from: ['#aaaaaaaa', 'BBBBBBBB'] }), ['aaaaaaaa', 'bbbbbbbb']);
  assert.deepEqual(sent({ prompt: '@goku waves', edit: '#aaaaaaaa' }), ['aaaaaaaa', 'cccccccc']);
  assert.deepEqual(sent({ prompt: 'a cat', from: ['#aaaaaaaa'] }, { id: 'file', path: 'x.png' }), ['bbbbbbbb']);
  assert.deepEqual(sent({ prompt: 'a cat' }), []);
});

test('by type: characters, then pictures, then clips, each newest first', () => {
  const items = [item('clip', { kind: 'video' }), item('goku', { character: 'Goku' }), item('old'), item('new')];
  assert.deepEqual(arrange(stacks(items), 'kind').map((v) => v[0].id), ['goku', 'new', 'old', 'clip']);
});

test('cards are arranged by age, last change or name', () => {
  const items = [item('b', { created_at: 1 }), item('a10', { created_at: 2 }), item('a2', { created_at: 3 }), item('b2', { root_id: 'b', prompt: 'b', created_at: 4 })];
  const order = (s: Parameters<typeof arrange>[1]) => arrange(stacks(items), s).map((v) => v[0].id);
  assert.deepEqual(order('newest'), ['a2', 'a10', 'b']);
  assert.deepEqual(order('oldest'), ['b', 'a10', 'a2']);
  assert.deepEqual(order('changed'), ['b', 'a2', 'a10']);
  assert.deepEqual(order('name'), ['a2', 'a10', 'b']);
});

test('switching to video keeps the shape only where clips take it; a board is named after its prompt', () => {
  assert.equal(fitAspect('9:16', ['16:9', '9:16']), '9:16');
  assert.equal(fitAspect('4:3', ['16:9', '9:16']), '16:9');
  assert.equal(nameFrom('A fox\nin snow'), 'A fox');
  assert.equal(nameFrom('a red fox walking through the fresh snow at dusk in soft light'), 'a red fox walking through the fresh snow at…');
});

test('saved options are put within what the picked model takes', () => {
  const m = { image: { sizes: ['1K', '2K'] }, video: { seconds: { min: 3, max: 15 } }, aspects: { image: ['16:9', '4:3'], video: ['16:9'] } } as unknown as Makers;
  const o = { kind: 'video', aspect: '4:3', size: '2K', seconds: 45, count: 1 } as Options;
  assert.deepEqual({ ...fitOptions(o, m) }, { ...o, aspect: '16:9', seconds: 15 });
  assert.equal(fitOptions({ ...o, seconds: 1 }, m).seconds, 3);
  assert.equal(fitOptions(o, { ...m, video: null }).seconds, 45);
  assert.equal(fitOptions(o).seconds, 45);
  assert.equal(fitOptions({ ...o, kind: 'image', size: '8K' }, m).size, '1K');
});

test('a name or picture is suggested while it is typed, and a message points at pictures by id', () => {
  const at = (text: string, signs = '@') => mentionAt(text, text.length, signs);
  assert.deepEqual(at('vẽ @Lan A'), { start: 3, sign: '@', query: 'lan a' });
  assert.equal(at('me@mail'), null);
  assert.equal(at('#1a2b'), null); // only the agent's box points at pictures
  assert.deepEqual(at('sửa #1a2b', '@#'), { start: 4, sign: '#', query: '1a2b' });
  const items = [item('1a2b3c4d-0000'), item('9f8e7d6c-0000')];
  assert.deepEqual(namedIn(`${shortId(items[1])} thêm chó`, items), [items[1]]);
});
