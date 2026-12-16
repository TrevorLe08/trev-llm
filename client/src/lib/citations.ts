import type { NotebookView } from '@/types.ts';

export type NotebookSourceItem = NotebookView['sources'][number];

const CONFERENCE_RE = /\b(proc(?:eedings)?|conf(?:erence)?|symposium|workshop|icml|neurips|nips|iclr|cvpr|iccv|eccv|acl|emnlp|naacl|aaai|ijcai|kdd|www|chi|uist|sigcomm|sigmod|vldb|osdi|sosp|nsdi|icse|fse|ase|issta|pldi|popl|oopsla|isca|micro|hpca)\b/i;

const cleanTitle = (s: NotebookSourceItem) =>
  (s.citation?.title?.trim() || s.name.replace(/\.(md|pdf|docx?|pptx?|xlsx?|txt)$/i, '').trim() || 'Untitled');

const urlOf = (s: NotebookSourceItem) => s.citation?.url?.trim() || s.url?.trim() || '';

export function isAcademicSource(s: NotebookSourceItem): boolean {
  const c = s.citation;
  if (!c) return false;
  return !!(c.authors?.length || c.doi || c.arxiv || c.venue);
}

export function hasCitationMeta(s: NotebookSourceItem): boolean {
  return isAcademicSource(s) || !!urlOf(s);
}

const ascii = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, (m) => (m === 'đ' ? 'd' : 'D'));

function splitName(raw: string): { last: string; firsts: string[] } {
  const name = raw.trim().replace(/\s+/g, ' ');
  if (!name) return { last: '', firsts: [] };
  if (name.includes(',')) {
    const [last, rest = ''] = name.split(',', 2);
    return { last: last.trim(), firsts: rest.trim().split(/\s+/).filter(Boolean) };
  }
  const parts = name.split(' ');
  if (parts.length === 1) return { last: parts[0], firsts: [] };
  return { last: parts.at(-1)!, firsts: parts.slice(0, -1) };
}

function makeCiteKey(s: NotebookSourceItem, title: string, used?: Set<string>): string {
  const firstAuthor = s.citation?.authors?.[0];
  const last = firstAuthor ? splitName(firstAuthor).last : 'source';
  const lastSlug = ascii(last).toLowerCase().replace(/[^a-z0-9]/g, '') || 'source';
  const year = s.citation?.year ? String(s.citation.year) : '';
  const words = ascii(title).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(Boolean);
  const stop = new Set(['a', 'an', 'the', 'of', 'on', 'in', 'for', 'to', 'and', 'with', 'via']);
  const keyWord = words.find((w) => !stop.has(w)) ?? words[0] ?? 'work';
  const base = `${lastSlug}${year}${keyWord}`;
  if (!used) return base;
  let key = base;
  for (let i = 0; used.has(key); i++) {
    const suffix = i < 26 ? String.fromCharCode(97 + i) : `_${i - 25}`;
    key = `${base}${suffix}`;
  }
  used.add(key);
  return key;
}

const escapeBib = (v: string) =>
  v
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/([&%$#_])/g, '\\$1')
    .replace(/[\r\n]+/g, ' ')
    .trim();

export function formatBibtexEntry(s: NotebookSourceItem, usedKeys?: Set<string>): string {
  const c = s.citation ?? {};
  const title = cleanTitle(s);
  const url = urlOf(s);
  const venue = c.venue?.trim() ?? '';
  const isConf = !!(venue && CONFERENCE_RE.test(venue));
  const kind = isConf ? 'inproceedings' : venue || c.doi ? 'article' : 'misc';
  const key = makeCiteKey(s, title, usedKeys);
  const fields: [string, string][] = [];
  if (c.authors?.length) fields.push(['author', c.authors.map((a) => escapeBib(a)).join(' and ')]);
  fields.push(['title', `{${escapeBib(title)}}`]);
  if (venue) fields.push([isConf ? 'booktitle' : 'journal', escapeBib(venue)]);
  if (c.year != null) fields.push(['year', String(c.year)]);
  if (c.doi) fields.push(['doi', escapeBib(c.doi)]);
  if (c.arxiv) {
    fields.push(['eprint', escapeBib(c.arxiv)]);
    fields.push(['archivePrefix', 'arXiv']);
  }
  if (url) fields.push(['url', url]);
  return `@${kind}{${key},\n${fields.map(([k, v]) => `  ${k} = {${v}}`).join(',\n')}\n}`;
}

export function formatBibtexList(sources: NotebookSourceItem[]): string {
  const used = new Set<string>();
  return sources.map((s) => formatBibtexEntry(s, used)).join('\n\n');
}

function formatApaAuthor(raw: string): string {
  const { last, firsts } = splitName(raw);
  if (!last) return '';
  if (!firsts.length) return last;
  const initials = firsts.map((f) => `${f[0].toUpperCase()}.`).join(' ');
  return `${last}, ${initials}`;
}

function formatApaAuthors(authors: string[]): string {
  const list = authors.map(formatApaAuthor).filter(Boolean);
  if (!list.length) return '';
  if (list.length === 1) return list[0];
  if (list.length === 2) return `${list[0]}, & ${list[1]}`;
  if (list.length <= 20) return `${list.slice(0, -1).join(', ')}, & ${list.at(-1)}`;
  return `${list.slice(0, 19).join(', ')}, ... ${list.at(-1)}`;
}

export function formatApaEntry(s: NotebookSourceItem): string {
  const c = s.citation ?? {};
  const title = cleanTitle(s);
  const url = urlOf(s);
  const authors = c.authors?.length ? formatApaAuthors(c.authors) : '';
  const year = c.year != null ? `(${c.year}).` : '(n.d.).';
  const venue = c.venue?.trim() ? `${c.venue.trim()}.` : c.arxiv ? `arXiv preprint arXiv:${c.arxiv}.` : '';
  const locator = c.doi ? `https://doi.org/${c.doi.replace(/^https?:\/\/doi\.org\//i, '')}` : url;
  const parts = authors ? [authors, year, `${title}.`] : [`${title}.`, year];
  if (venue) parts.push(venue);
  if (locator) parts.push(locator);
  return parts.join(' ');
}

export function formatApaList(sources: NotebookSourceItem[]): string {
  return sources.map((s) => formatApaEntry(s)).join('\n\n');
}
