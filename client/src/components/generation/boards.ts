import { queryOptions } from '@tanstack/react-query';
import { api } from '@/api/client.ts';
import { queryClient } from '@/api/queries.ts';
import { argsOf } from '@/lib/tool-label.ts';
import type { ToolCall } from '@/types.ts';

// The Generation page's data (server chat/boards.ts).
export interface Board {
  id: string;
  name: string;
  updated_at: number;
  notes?: string; // NOTES.md; only with the board itself
  items?: number;
  cover?: string | null;
}
export interface BoardItem {
  id: string;
  root_id: string; // the versions of one picture share it
  kind: 'image' | 'video';
  prompt: string;
  options: { aspect?: string; size?: string; resolution?: string; seconds?: number };
  refs: string[];
  character: string | null;
  status: 'running' | 'done' | 'error';
  error: string | null;
  attachment_id: string | null;
  model: string; // '' for a picture the user added
  created_at: number;
  folder_id: string | null;
  started_at: number | null; // while running: when the model was asked, null while it waits its turn
}
export const MAX_NOTES = 20_000; // as the server's
export type BoardFolder = { id: string; name: string };
type Maker = { model: string; provider: string; providerId: string; local: boolean };
export type PictureThinking = 'minimal' | 'medium' | 'high';
export interface Makers {
  image: (Maker & { sizes: string[]; thinking: PictureThinking[]; thinkingLevel?: PictureThinking; wordsOnly: boolean; perPicture: Record<string, number> }) | null; // sizes, thinking: [] for a model that has none to choose; wordsOnly: it cannot use a picture; perPicture: USD by size, where known
  video: (Maker & { seconds: { min: number; max: number }; perSecond: Record<string, number | null>; refs: boolean }) | null; // refs: films who is in several pictures, not only on from one
  aspects: { image: string[]; video: string[] };
  resolutions: string[];
}
export type Options = { kind: 'image' | 'video'; aspect: string; size: string; resolution: string; seconds: number; count: number; agent: boolean }; // agent: the switch: a prompt goes to the agent, not to the model that draws
export interface BoardChat {
  id: string;
  title: string;
  updated_at: number;
}
export type Draft = { prompt: string; refs: string[]; edit?: string; character?: string };
export const EMPTY: Draft = { prompt: '', refs: [] };

export const boardsQuery = queryOptions({ queryKey: ['boards'], queryFn: () => api<Board[]>('/boards') });
export const makersQuery = queryOptions({ queryKey: ['board-makers'], queryFn: () => api<Makers>('/boards/makers'), staleTime: 0 });
export const boardQuery = (id: string) =>
  queryOptions({
    queryKey: ['board', id],
    queryFn: () => api<{ board: Board; items: BoardItem[]; folders: BoardFolder[]; chats: BoardChat[] }>(`/boards/${id}`),
    refetchInterval: (q) => (q.state.data?.items.some((i) => i.status === 'running') ? 1500 : false),
  });
export const refreshBoard = (id: string) => Promise.all([queryClient.invalidateQueries({ queryKey: ['board', id] }), queryClient.invalidateQueries({ queryKey: ['boards'] })]);

export function sendMake(boardId: string, o: Options, d: Draft) {
  const options = o.kind === 'image' ? { aspect: o.aspect, size: o.size } : { aspect: o.aspect, resolution: o.resolution, seconds: o.seconds };
  const only = o.kind === 'image' ? { edit: d.edit, character: d.character } : {};
  return api<BoardItem[]>(`/boards/${boardId}/make`, 'POST', { kind: o.kind, prompt: d.prompt.trim(), options, count: d.character ? 1 : o.count, refs: d.refs, ...only });
}

// The user's own pictures, put on the board to start from.
export async function addPictures(boardId: string, pictures: File[]) {
  const form = new FormData();
  for (const f of pictures) form.append('files', f);
  const up = await api<{ id: string }[]>('/uploads', 'POST', form);
  const made = await api<BoardItem[]>(`/boards/${boardId}/pictures`, 'POST', { ids: up.map((u) => u.id) });
  await refreshBoard(boardId);
  return made;
}

export type Show = 'all' | 'image' | 'character' | 'video';
// The board's cards, newest first: one for each picture with all its versions (oldest first), so an edit does not add a card.
export function stacks(items: BoardItem[], show: Show = 'all', find = '') {
  const byRoot = new Map<string, BoardItem[]>();
  for (const i of items) byRoot.set(i.root_id, [...(byRoot.get(i.root_id) ?? []), i]);
  const want = find.trim().toLowerCase();
  return [...byRoot.values()]
    .filter((v) => show === 'all' || (show === 'character' ? kindOf(v) === show : v[0].kind === show))
    .filter((v) => !want || v.some((i) => `${i.prompt}\n${i.character ?? ''}`.toLowerCase().includes(want)))
    .reverse();
}
export const SORTS = { newest: 'Newest first', oldest: 'Oldest first', changed: 'Last changed', name: 'Name, A to Z', kind: 'By type' };
export type Sort = keyof typeof SORTS;
export const KINDS = { character: 'Characters', image: 'Pictures', video: 'Videos' };
export const kindOf = (v: BoardItem[]): keyof typeof KINDS => (v.some((i) => i.character) ? 'character' : v[0].kind);
const nameOf = (v: BoardItem[]) => topOf(v).character ?? topOf(v).prompt;
// `cards` come newest first (stacks)
export function arrange(cards: BoardItem[][], sort: Sort) {
  if (sort === 'oldest') return cards.toReversed();
  if (sort === 'changed') return cards.toSorted((a, b) => b.at(-1)!.created_at - a.at(-1)!.created_at);
  if (sort === 'name') return cards.toSorted((a, b) => nameOf(a).localeCompare(nameOf(b), undefined, { numeric: true }));
  if (sort === 'kind') return Object.keys(KINDS).flatMap((k) => cards.filter((v) => kindOf(v) === k));
  return cards;
}

// A card dragged onto the box carries its item's id under this type.
export const ITEM_TYPE = 'application/x-trev-item';
// A clip's last frame as a picture: what a next clip, or a picture, can start from.
export async function lastFrame(src: string): Promise<File> {
  const v = document.createElement('video');
  const on = (event: string) => new Promise<void>((ok, no) => (v.addEventListener(event, () => ok(), { once: true }), v.addEventListener('error', () => no(new Error('The video could not be read')), { once: true })));
  v.muted = true;
  v.preload = 'auto';
  const loaded = on('loadeddata');
  v.src = src;
  await loaded;
  const there = on('seeked');
  v.currentTime = Math.max(0, v.duration - 0.05);
  await there;
  const c = Object.assign(document.createElement('canvas'), { width: v.videoWidth, height: v.videoHeight });
  c.getContext('2d')!.drawImage(v, 0, 0);
  const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/png'));
  if (!blob) throw new Error('The video could not be read');
  return new File([blob], 'last frame.png', { type: 'image/png' });
}

// The version a card shows: the one being made, else the newest that worked.
export const topOf = (versions: BoardItem[]) => {
  const last = versions.at(-1)!;
  return last.status === 'running' ? last : (versions.findLast((i) => i.status === 'done') ?? last);
};
export const charactersOf = (items: BoardItem[]) => stacks(items, 'character').map(topOf).filter((i) => i.status === 'done');

// How a message to the agent points at an item (server boards.ts shortId).
export const shortId = (i: Pick<BoardItem, 'id'>) => `#${i.id.slice(0, 8)}`;
export const namedIn = (text: string, items: BoardItem[]) => (text.includes('#') ? items.filter((i) => i.status === 'done' && text.includes(shortId(i))) : []);
// The pictures that went to the model with a picture or clip the agent made; while it is made, those it asked for.
export function sentAlong(c: Pick<ToolCall, 'args' | 'file'>, items: BoardItem[]) {
  const made = c.file && items.find((i) => i.attachment_id === c.file!.id);
  if (made) return items.filter((i) => made.refs.includes(i.id));
  const a = argsOf(c);
  const ids = [a.edit, a.from].flat().map((x) => String(x ?? '').trim().replace(/^#/, '').toLowerCase()).filter((x) => x.length >= 6);
  const prompt = String(a.prompt ?? '').toLowerCase();
  const named = charactersOf(items).filter((i) => prompt.includes(`@${i.character!.toLowerCase()}`));
  return items.filter((i) => ids.some((x) => i.id.startsWith(x)) || named.includes(i));
}
// The @name or #id being typed at the caret. A name may have spaces, so the word runs on until nothing starts with it.
export function mentionAt(text: string, caret: number, signs: string) {
  const m = new RegExp(`(?:^|\\s)([${signs}])([^@#\\n]{0,40})$`).exec(text.slice(0, caret));
  return m ? { start: caret - m[2].length - 1, sign: m[1], query: m[2].toLowerCase() } : null;
}

// The options as the picked model can take them: the ones saved may be from another model.
export const fitOptions = (o: Options, m?: Makers): Options => {
  if (!m) return o;
  const { min, max } = m.video?.seconds ?? { min: 1, max: 600 };
  return { ...o, aspect: fitAspect(o.aspect, m.aspects[o.kind]), size: m.image?.sizes.includes(o.size) ? o.size : '1K', seconds: Math.min(max, Math.max(min, Math.round(o.seconds) || 5)) };
};
// A shape both kinds take, when switching between pictures and clips.
export const fitAspect = (aspect: string, allowed: string[]) => (allowed.includes(aspect) ? aspect : (allowed.find((a) => a === '16:9') ?? allowed[0]));
// A board started from a prompt is named after it.
export const nameFrom = (prompt: string) => {
  const line = prompt.trim().split('\n')[0];
  return line.length > 48 ? `${line.slice(0, 48).replace(/\s+\S*$/, '')}…` : line;
};
