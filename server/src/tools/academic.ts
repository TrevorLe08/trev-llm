import { WEB_MS } from '../agent/web.ts';

// Academic search (plan N6): the engines of the "academic" kind that are built in, each a small adapter that answers in
// one shape (Paper); results of several are merged (merge); a paper with no open PDF can still have one found by DOI
// (openPdf, Unpaywall). Nothing here reads a page of a site that shares papers without their publisher's leave (pirate).
export type Paper = {
  title: string;
  authors: string[];
  year: number | null;
  venue: string;
  doi: string | null;
  arxiv: string | null; // its arXiv id without the version
  url: string; // its page
  pdfUrl: string | null; // an open PDF of it
  abstract: string;
  citations: number | null;
};

export const ACADEMIC = ['semanticscholar', 'arxiv', 'openalex', 'crossref', 'pubmed'] as const;
export type AcademicId = (typeof ACADEMIC)[number];
export const ACADEMIC_NAME: Record<AcademicId, string> = { semanticscholar: 'Semantic Scholar', arxiv: 'arXiv', openalex: 'OpenAlex', crossref: 'Crossref', pubmed: 'PubMed' };
// what one needs before it is called: OpenAlex a key (since 02/2026), Crossref the person's email (its polite pool)
export const NEEDS: Record<AcademicId, 'key' | 'email' | null> = { semanticscholar: null, arxiv: null, openalex: 'key', crossref: 'email', pubmed: null };
// on in a new list: the two that need nothing; PubMed is for medicine and biology, turned on by those who want it
export const ON_FIRST: Record<AcademicId, boolean> = { semanticscholar: true, arxiv: true, openalex: false, crossref: false, pubmed: false };

// tests point these at a server of their own
const URLS = {
  s2: process.env.S2_URL ?? 'https://api.semanticscholar.org/graph/v1',
  arxiv: process.env.ARXIV_URL ?? 'https://export.arxiv.org/api/query',
  openalex: process.env.OPENALEX_URL ?? 'https://api.openalex.org',
  crossref: process.env.CROSSREF_URL ?? 'https://api.crossref.org',
  pubmed: process.env.PUBMED_URL ?? 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils',
  unpaywall: process.env.UNPAYWALL_URL ?? 'https://api.unpaywall.org/v2',
};
const MAX = 10; // results asked of one engine
const UA = { 'User-Agent': 'Trev-LLM notebook research' }; // a program's own name: these APIs ask for one, not a browser's

// A failure with the HTTP status, read by the search router (tools/search.ts mark): 429 waits, 401/403 a refused key.
export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
    public retryAfter?: number,
  ) {
    super(message);
  }
}
async function get(url: string, signal: AbortSignal, headers: Record<string, string> = {}) {
  const res = await fetch(url, { headers: { ...UA, ...headers }, signal: AbortSignal.any([signal, AbortSignal.timeout(WEB_MS)]) });
  const text = await res.text();
  // a 429 without Retry-After is these APIs' calls-a-second limit (Semantic Scholar's shared one without a key): a minute, not a day
  const wait = Number(res.headers.get('retry-after')) || (res.status === 429 ? 60 : undefined);
  if (!res.ok) throw new ApiError(`${new URL(url).hostname} answered ${res.status}${text ? `: ${text.replace(/\s+/g, ' ').slice(0, 160)}` : ''}`, res.status, wait);
  return text;
}
const json = async (url: string, signal: AbortSignal, headers?: Record<string, string>) => JSON.parse(await get(url, signal, headers)) as Record<string, unknown>;
const q = encodeURIComponent;

// Sites that share papers without leave: never read, whichever tool names them.
const PIRATE = /(^|\.)(sci-hub|libgen|library\.lol|z-?lib|zlibrary|1lib|annas-archive|booksc|b-ok)(\.|$)/i;
export function pirate(url: string) {
  try {
    return PIRATE.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

const text = (v: unknown) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim() : '');
const https = (v: unknown) => (typeof v === 'string' && /^https?:\/\//i.test(v) && !pirate(v) ? v.replace(/^http:\/\/(arxiv\.org|export\.arxiv\.org)/i, 'https://$1') : null);
// One answer made tidy: no title or no page, not a paper; a DOI without its https://doi.org/
function paper(p: { title: unknown; authors?: unknown[]; year?: unknown; venue?: unknown; doi?: unknown; arxiv?: unknown; url: unknown; pdfUrl?: unknown; abstract?: unknown; citations?: unknown }): Paper[] {
  const title = text(p.title);
  const url = https(p.url);
  if (!title || !url) return [];
  const year = Number(p.year);
  const doi = text(p.doi).replace(/^https?:\/\/(dx\.)?doi\.org\//i, '');
  return [
    {
      title,
      authors: (p.authors ?? []).map(text).filter(Boolean),
      year: Number.isInteger(year) && year > 0 ? year : null,
      venue: text(p.venue),
      doi: doi || null,
      arxiv: text(p.arxiv).replace(/v\d+$/, '') || null,
      url,
      pdfUrl: https(p.pdfUrl),
      abstract: text(p.abstract),
      citations: typeof p.citations === 'number' ? p.citations : null,
    },
  ];
}

type S2 = { paperId: string; title?: string; authors?: { name?: string }[]; year?: number; venue?: string; externalIds?: { DOI?: string; ArXiv?: string }; url?: string; openAccessPdf?: { url?: string } | null; abstract?: string | null; citationCount?: number };
async function semanticScholar(query: string, signal: AbortSignal, key?: string) {
  const fields = 'title,authors,year,venue,externalIds,url,openAccessPdf,abstract,citationCount';
  const j = await json(`${URLS.s2}/paper/search?query=${q(query)}&limit=${MAX}&fields=${fields}`, signal, key ? { 'x-api-key': key } : {});
  return ((j.data ?? []) as S2[]).flatMap((p) =>
    paper({ title: p.title, authors: p.authors?.map((a) => a.name), year: p.year, venue: p.venue, doi: p.externalIds?.DOI, arxiv: p.externalIds?.ArXiv, url: p.url ?? `https://www.semanticscholar.org/paper/${p.paperId}`, pdfUrl: p.openAccessPdf?.url, abstract: p.abstract, citations: p.citationCount }),
  );
}

// Calls of this process to one site, one at a time and at least `gap` ms apart, each waiting its turn.
export function spacer(gap: number) {
  let at = 0;
  let turn: Promise<unknown> = Promise.resolve();
  return <T,>(fn: () => Promise<T>) => {
    const run = turn
      .then(async () => {
        const wait = at + gap - Date.now();
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
        at = Date.now();
      })
      .then(fn);
    turn = run.catch(() => {});
    return run;
  };
}
// arXiv asks for at most one call every 3 seconds
const spaced = spacer(Number(process.env.ARXIV_GAP_MS ?? 3000));
const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&(amp|lt|gt|quot|apos|#(\d+));/g, (_, e: string, n?: string) => (n ? String.fromCodePoint(+n) : ENTITY[e]));
const tag = (xml: string, name: string) => unxml(new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`).exec(xml)?.[1] ?? '');
// every word in the paper, not any one of them (arXiv's own reading of words side by side)
const words = (query: string) => q(query.split(/\s+/).filter(Boolean).map((w) => `all:${w.replace(/[():"]/g, '')}`).join(' AND '));
async function arxiv(query: string, signal: AbortSignal) {
  const xml = await spaced(() => get(`${URLS.arxiv}?search_query=${words(query)}&start=0&max_results=${MAX}`, signal));
  return xml
    .split(/<entry\b[^>]*>/)
    .slice(1)
    .flatMap((e) => {
      const id = tag(e, 'id').trim().replace(/^.*\/abs\//, '');
      const pdf = [...e.matchAll(/<link\b[^>]*>/g)].map((m) => m[0]).find((l) => /title="pdf"/.test(l));
      return paper({
        title: tag(e, 'title'),
        authors: [...e.matchAll(/<author>\s*<name>([\s\S]*?)<\/name>/g)].map((m) => unxml(m[1])),
        year: tag(e, 'published').slice(0, 4),
        venue: tag(e, 'arxiv:journal_ref') || 'arXiv',
        doi: tag(e, 'arxiv:doi'),
        arxiv: id,
        url: id && `https://arxiv.org/abs/${id.replace(/v\d+$/, '')}`,
        pdfUrl: (pdf && /href="([^"]+)"/.exec(pdf)?.[1]) || (id && `https://arxiv.org/pdf/${id}`),
        abstract: tag(e, 'summary'),
      });
    });
}

// OpenAlex keeps an abstract as each word's places: written out again in order.
function uninvert(index: Record<string, number[]> | null | undefined) {
  if (!index) return '';
  const words: string[] = [];
  for (const [w, at] of Object.entries(index)) for (const i of at) words[i] = w;
  return words.filter(Boolean).join(' ');
}
type Work = { id: string; doi?: string | null; title?: string | null; display_name?: string; publication_year?: number; authorships?: { author?: { display_name?: string } }[]; primary_location?: { source?: { display_name?: string } | null; landing_page_url?: string | null; pdf_url?: string | null } | null; best_oa_location?: { pdf_url?: string | null } | null; abstract_inverted_index?: Record<string, number[]> | null; cited_by_count?: number };
async function openAlex(query: string, signal: AbortSignal, key?: string) {
  const j = await json(`${URLS.openalex}/works?search=${q(query)}&per-page=${MAX}&api_key=${q(key ?? '')}`, signal);
  return ((j.results ?? []) as Work[]).flatMap((w) =>
    paper({
      title: w.title ?? w.display_name,
      authors: w.authorships?.map((a) => a.author?.display_name),
      year: w.publication_year,
      venue: w.primary_location?.source?.display_name,
      doi: w.doi,
      url: w.doi ?? w.primary_location?.landing_page_url ?? w.id,
      pdfUrl: w.best_oa_location?.pdf_url ?? w.primary_location?.pdf_url,
      abstract: uninvert(w.abstract_inverted_index),
      citations: w.cited_by_count,
    }),
  );
}
// What OpenAlex says is left of today's allowance, for the settings page: the first number named "remaining".
export async function openAlexLeft(key: string, signal: AbortSignal) {
  const find = (v: unknown): string | undefined => {
    if (!v || typeof v !== 'object') return undefined;
    for (const [k, x] of Object.entries(v)) {
      if (/remaining/i.test(k) && (typeof x === 'number' || typeof x === 'string')) return String(x);
      const deeper = find(x);
      if (deeper) return deeper;
    }
  };
  return find(await json(`${URLS.openalex}/rate-limit?api_key=${q(key)}`, signal));
}

type CrossrefItem = { DOI: string; title?: string[]; author?: { given?: string; family?: string; name?: string }[]; 'container-title'?: string[]; issued?: { 'date-parts'?: number[][] }; URL?: string; abstract?: string; 'is-referenced-by-count'?: number; link?: { URL?: string; 'content-type'?: string }[] };
async function crossref(query: string, signal: AbortSignal, email?: string) {
  const j = await json(`${URLS.crossref}/works?query=${q(query)}&rows=${MAX}&mailto=${q(email ?? '')}`, signal);
  return (((j.message as { items?: CrossrefItem[] })?.items ?? []) as CrossrefItem[]).flatMap((i) =>
    paper({
      title: i.title?.[0],
      authors: i.author?.map((a) => a.name ?? [a.given, a.family].filter(Boolean).join(' ')),
      year: i.issued?.['date-parts']?.[0]?.[0],
      venue: i['container-title']?.[0],
      doi: i.DOI,
      url: i.URL ?? `https://doi.org/${i.DOI}`,
      pdfUrl: i.link?.find((l) => l['content-type'] === 'application/pdf')?.URL,
      abstract: (i.abstract ?? '').replace(/<[^>]+>/g, ' '), // JATS tags
      citations: i['is-referenced-by-count'],
    }),
  );
}

type Summary = { uid: string; title?: string; authors?: { name?: string }[]; pubdate?: string; fulljournalname?: string; source?: string; articleids?: { idtype: string; value: string }[] };
async function pubmed(query: string, signal: AbortSignal) {
  const s = await json(`${URLS.pubmed}/esearch.fcgi?db=pubmed&retmode=json&retmax=${MAX}&term=${q(query)}`, signal);
  const ids = ((s.esearchresult as { idlist?: string[] })?.idlist ?? []).filter((x) => /^\d+$/.test(x));
  if (!ids.length) return [];
  const r = (await json(`${URLS.pubmed}/esummary.fcgi?db=pubmed&retmode=json&id=${ids.join(',')}`, signal)).result as Record<string, Summary> | undefined;
  // no abstract here (it is in the page): a paper is read from its PubMed page when no open PDF is found
  return ids.flatMap((id) => {
    const x = r?.[id];
    return x ? paper({ title: x.title, authors: x.authors?.map((a) => a.name), year: x.pubdate?.slice(0, 4), venue: x.fulljournalname ?? x.source, doi: x.articleids?.find((a) => a.idtype === 'doi')?.value, url: `https://pubmed.ncbi.nlm.nih.gov/${id}/` }) : [];
  });
}

export const ADAPTERS: Record<AcademicId, (query: string, signal: AbortSignal, secret?: string) => Promise<Paper[]>> = { semanticscholar: semanticScholar, arxiv, openalex: openAlex, crossref, pubmed };

// An open PDF of a paper by its DOI (Unpaywall), asked only with the email the person gave; none: null.
export async function openPdf(doi: string, email: string, signal: AbortSignal) {
  try {
    const j = await json(`${URLS.unpaywall}/${encodeURI(doi)}?email=${q(email)}`, signal);
    return https((j.best_oa_location as { url_for_pdf?: string } | null)?.url_for_pdf);
  } catch (err) {
    if (signal.aborted) throw err;
    return null;
  }
}

// The papers of several engines as one list: the same paper (by DOI, then arXiv id, then title) once, in the order first
// found, with what another engine knew and it did not (an open PDF above all).
const folded = (t: string) => t.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '');
const keysOf = (p: Paper) => [p.doi && `doi:${p.doi.toLowerCase()}`, p.arxiv && `arxiv:${p.arxiv.toLowerCase()}`, `title:${folded(p.title)}`].filter((k): k is string => !!k);
export function merge(lists: Paper[][]) {
  const out: Paper[] = [];
  const at = new Map<string, number>();
  for (const p of lists.flat()) {
    const i = keysOf(p).map((k) => at.get(k)).find((x) => x !== undefined);
    if (i === undefined) out.push({ ...p });
    else {
      const was = out[i];
      out[i] = { ...was, pdfUrl: was.pdfUrl ?? p.pdfUrl, abstract: was.abstract || p.abstract, doi: was.doi ?? p.doi, arxiv: was.arxiv ?? p.arxiv, citations: was.citations ?? p.citations, year: was.year ?? p.year, venue: was.venue || p.venue };
    }
    for (const k of keysOf(out[i ?? out.length - 1])) at.set(k, i ?? out.length - 1);
  }
  return out;
}

// One line about a paper under its title: authors, year, venue
export const byline = (p: Paper) => [p.authors.length > 3 ? `${p.authors.slice(0, 3).join(', ')} et al.` : p.authors.join(', '), p.year, p.venue].filter(Boolean).join(' · ');

// The source a paper becomes when no full text is found openly: its abstract, saying so at the top.
export const abstractOnly = (p: Paper) =>
  [`# ${p.title}`, byline(p), p.doi ? `DOI: ${p.doi}` : '', `> Abstract only: the full text was not found openly (${p.url}).`, '## Abstract', p.abstract].filter(Boolean).join('\n\n');
