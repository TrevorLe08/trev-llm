import { strFromU8, unzipSync } from 'fflate';
import { extractText, type getDocumentProxy } from 'unpdf';
import { HttpError } from './http.ts';

// The text stored for one upload is cut here: about 3,000 dense pages, the most a PDF may have (routes/uploads.ts).
export const MAX_TEXT = 12_000_000;

// The text layer of each page of a PDF, as extracted (empty for a page that is only a picture).
export async function pdfPages(data: Uint8Array | Awaited<ReturnType<typeof getDocumentProxy>>) {
  const input = Buffer.isBuffer(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : data;
  return (await extractText(input, { mergePages: false })).text;
}

export async function pdfText(data: Uint8Array) {
  return joinPages(await pdfPages(data));
}

// Normalizes a header/footer candidate line so varying page numbers collapse to one key while content headings
// ("Example 1", "Problem 2") never match each other.
const PURE_PAGE_NUM = /^(?:page|trang|p\.|slide)?\s*(?:\d+|[ivxlcdm]+)\s*(?:(?:of|\/|-)\s*\d+)?$/i;
const DECORATED_PAGE_NUM = /^[-–—·•|]\s*\d+\s*[-–—·•|]$/;
const EDGE_PAGE_NUM = /(?:^(?:(?:page|trang|p\.)\s*\d+(?:\s*(?:of|\/)\s*\d+)?|\d+)\s*[|\-–—·•/]\s*|\s*[|\-–—·•/]\s*(?:(?:page|trang|p\.)\s*)?\d+(?:\s*(?:of|\/)\s*\d+)?$|\s+(?:page|trang|p\.)\s*\d+(?:\s*(?:of|\/)\s*\d+)?$)/i;

function marginKey(line: string): string | null {
  const clean = line.trim().replace(/\s+/g, ' ');
  if (!clean || clean.length > 120) return null;
  if (PURE_PAGE_NUM.test(clean) || DECORATED_PAGE_NUM.test(clean)) return '__PAGE_NUM__';
  const stripped = clean.replace(EDGE_PAGE_NUM, '').trim().toLowerCase();
  if (stripped.length < 4) return null;
  return stripped;
}

// Removes lines repeated across most pages at the top or bottom (course titles, footers, page numbers).
// Requires at least 4 non-empty pages so short handouts and tests are left untouched.
export function stripRepeatedMargins(tidiedPages: string[]): string[] {
  const nonEmpty = tidiedPages.filter(Boolean).length;
  if (nonEmpty < 4) return tidiedPages;
  const threshold = Math.max(3, Math.ceil(nonEmpty * 0.6));
  const headerCounts = new Map<string, number>();
  const footerCounts = new Map<string, number>();

  for (const p of tidiedPages) {
    if (!p) continue;
    const lines = p.split('\n');
    const seenTop = new Set<string>();
    for (let i = 0; i < Math.min(2, lines.length); i++) {
      const k = marginKey(lines[i]);
      if (k && !seenTop.has(k)) {
        seenTop.add(k);
        headerCounts.set(k, (headerCounts.get(k) ?? 0) + 1);
      }
    }
    const seenBot = new Set<string>();
    for (let i = Math.max(0, lines.length - 2); i < lines.length; i++) {
      const k = marginKey(lines[i]);
      if (k && !seenBot.has(k)) {
        seenBot.add(k);
        footerCounts.set(k, (footerCounts.get(k) ?? 0) + 1);
      }
    }
  }

  const headerKeys = new Set([...headerCounts.entries()].filter(([, n]) => n >= threshold).map(([k]) => k));
  const footerKeys = new Set([...footerCounts.entries()].filter(([, n]) => n >= threshold).map(([k]) => k));
  if (!headerKeys.size && !footerKeys.size) return tidiedPages;

  return tidiedPages.map((p) => {
    if (!p) return '';
    const lines = p.split('\n');
    let topRemoved = 0;
    while (topRemoved < 2 && lines.length > 0) {
      const k = marginKey(lines[0]);
      if (k && headerKeys.has(k)) {
        lines.shift();
        topRemoved++;
      } else {
        break;
      }
    }
    let botRemoved = 0;
    while (botRemoved < 2 && lines.length > 0) {
      const k = marginKey(lines[lines.length - 1]);
      if (k && footerKeys.has(k)) {
        lines.pop();
        botRemoved++;
      } else {
        break;
      }
    }
    return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  });
}

// A PDF's text and where each page starts in it (page 1 at 0), so a passage can be traced back to its page. Each page
// is tidied the way unpdf's own merge does it (runs of spaces to one, no spaces around line breaks); pages are joined
// by a blank line.
export function joinPages(pages: string[]): { text: string; starts: number[] } {
  const tidied = pages.map((page) => page.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n').trim());
  const cleaned = stripRepeatedMargins(tidied);
  let text = '';
  const starts: number[] = [];
  for (const tidy of cleaned) {
    if (tidy && text) text += '\n\n';
    starts.push(text.length);
    text += tidy;
  }
  return { text, starts };
}

// A page whose text layer is unusable though it has one: fonts with no map to Unicode give private-use characters for
// letters and symbols. A few of them are only bullets (Wingdings), hence the share.
const UNMAPPED = /[-�]/g;
export function garbled(page: string) {
  const bad = page.match(UNMAPPED)?.length ?? 0;
  return bad >= 5 && bad / page.replace(/\s/g, '').length >= 0.05;
}

// The page (from 1) that the character at `offset` is on.
export function pageAt(starts: number[], offset: number) {
  let lo = 0;
  let hi = starts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (starts[mid] <= offset) lo = mid;
    else hi = mid - 1;
  }
  return lo + 1;
}

// Word, PowerPoint and Excel files (.docx .pptx .xlsx) are zips of XML; this pulls their text out so any model can read them.
// The old binary formats (.doc .xls .ppt) are not supported.
// shortcut: plain text only, no regard for styles, images, charts, comments or speaker notes; use a real parser if layout matters.
export const OFFICE_EXT = /\.(docx|pptx|xlsx)$/i;
// Text and code files read as they are (uploads) and the kinds of file the AI may create in a project.
export const TEXT_EXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|ipynb|xml|html?|css|scss|js|jsx|ts|tsx|mjs|cjs|py|java|kt|c|h|cpp|hpp|cs|go|rs|rb|php|swift|sh|ps1|bat|sql|ya?ml|toml|ini|cfg|conf|properties|env|log|tex|bib|rst|srt|vtt|lua|r|dart|scala|vue|svelte)$/i;
export const OFFICE_MIME: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

// Zip bomb guard: a small upload can unpack to gigabytes, so a part (or total archive) that is too big is refused unread.
const MAX_PART = 50 * 1024 * 1024;
const MAX_TOTAL_FACTOR = 3;
const MAX_XLSX_COL = 16_384; // Excel's XFD limit; avoids dense-array OOM on sparse refs like ZZZZZZ1

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e: string) => {
    if (e[0] !== '#') return ENTITY[e.toLowerCase()];
    const code = e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1);
    return Number.isFinite(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
  });

const attr = (tag: string, name: string) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1];
const numberOf = (name: string) => +(/(\d+)\.xml$/.exec(name)?.[1] ?? 0);

// Paragraphs of a Word (`w`) or PowerPoint (`a`) part: the text runs of each, tabs and line breaks kept.
// Tables come out one cell per line.
function paragraphs(xml: string, ns: 'w' | 'a') {
  const token = new RegExp(`<${ns}:t(?:\\s[^>]*)?>([^<]*)</${ns}:t>|<${ns}:(tab|br)\\b[^>]*/>`, 'g');
  return xml
    .split(`</${ns}:p>`)
    .map((p) => [...p.matchAll(token)].map((m) => (m[2] ? (m[2] === 'tab' ? '\t' : '\n') : unxml(m[1]))).join(''))
    .filter((p) => p.trim());
}

// The text of one shared string / inline string: all its runs, without the phonetic guide.
const runsOf = (si: string) => unxml([...si.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(''));

const column = (ref: string) => [...(/^[A-Z]+/i.exec(ref)?.[0] ?? 'A').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

function sheets(parts: Record<string, Uint8Array>) {
  const read = (name: string) => (parts[name] ? strFromU8(parts[name]) : '');
  const shared = [...read('xl/sharedStrings.xml').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)].map((m) => runsOf(m[1]));
  const targets = new Map(
    [...read('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), (attr(m[0], 'Target') ?? '').replace(/^\/?(xl\/)?/, 'xl/')]),
  );
  const named = [...read('xl/workbook.xml').matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: unxml(attr(m[0], 'name') ?? ''), file: targets.get(attr(m[0], 'r:id')) ?? '' }));
  return named
    .filter((s) => parts[s.file])
    .map(({ name, file }) => {
      const rows = [...read(file).matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)].map((row) => {
        const cells: string[] = [];
        for (const c of row[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const type = attr(c[1], 't');
          const v = /<v>([^<]*)<\/v>/.exec(c[2] ?? '')?.[1] ?? '';
          const value = type === 'inlineStr' ? runsOf(c[2] ?? '') : type === 's' ? (shared[+v] ?? '') : type === 'b' ? (v === '1' ? 'TRUE' : 'FALSE') : unxml(v);
          if (value) {
            const col = column(attr(c[1], 'r') ?? '');
            if (col < 0 || col >= MAX_XLSX_COL) throw new HttpError(400, 'Spreadsheet has too many columns');
            cells[col] = value.replace(/\s+/g, ' ');
          }
        }
        return Array.from(cells, (v) => v ?? '').join('\t');
      });
      return `## Sheet: ${name}\n${rows.filter((r) => r.trim()).join('\n')}`;
    })
    .join('\n\n');
}

function boundedUnzip(data: Uint8Array, name: string, wanted: (entry: string) => boolean, maxPart: number): Record<string, Uint8Array> {
  const maxTotal = maxPart * MAX_TOTAL_FACTOR;
  let seenHeaderBytes = 0;
  const parts = unzipSync(data, {
    filter: (f) => {
      if (!wanted(f.name)) return false;
      seenHeaderBytes += f.originalSize;
      if (f.originalSize > maxPart || seenHeaderBytes > maxTotal) throw new HttpError(400, `${name} is too large once unpacked`);
      return true;
    },
  });
  let totalBytes = 0;
  for (const buf of Object.values(parts)) {
    totalBytes += buf.byteLength;
    if (buf.byteLength > maxPart || totalBytes > maxTotal) throw new HttpError(400, `${name} is too large once unpacked`);
  }
  return parts;
}

// The pictures of a .docx or .pptx, in the order they appear. slide: where one is in a .pptx; at: where its paragraph
// starts in officeText, for a .docx.
export function officeImages(data: Uint8Array, name: string) {
  const pptx = /\.pptx$/i.test(name);
  const dir = pptx ? 'ppt' : 'word';
  const main = pptx ? /^ppt\/slides\/slide\d+\.xml$/ : /^word\/document\.xml$/;
  const relsOf = (doc: string) => doc.replace(/([^/]+)$/, '_rels/$1.rels');
  let parts: Record<string, Uint8Array>;
  try {
    parts = boundedUnzip(data, name, (n) => main.test(n) || (n.startsWith(`${dir}/`) && n.endsWith('.rels')) || n.startsWith(`${dir}/media/`), MAX_PART);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    return [];
  }
  const out: { slide: number; at: number; mime: string; bytes: Uint8Array }[] = [];
  for (const doc of Object.keys(parts).filter((n) => main.test(n)).sort((a, b) => numberOf(a) - numberOf(b))) {
    if (!parts[relsOf(doc)]) continue;
    const targets = new Map([...strFromU8(parts[relsOf(doc)]).matchAll(/<Relationship\b[^>]*>/g)].map((m) => [attr(m[0], 'Id'), attr(m[0], 'Target') ?? '']));
    const seen = new Set<string>();
    let at = 0;
    for (const paragraph of pptx ? [strFromU8(parts[doc])] : strFromU8(parts[doc]).split('</w:p>')) {
      for (const m of paragraph.matchAll(/<a:blip\b[^>]*r:embed="([^"]+)"/g)) {
        const p = `${dir}/media/${targets.get(m[1])?.split('/').pop()}`;
        if (!parts[p] || seen.has(p) || !/\.(png|jpe?g|gif|webp)$/i.test(p)) continue;
        seen.add(p);
        out.push({ slide: pptx ? numberOf(doc) : 0, at, mime: `image/${p.split('.').pop()!.toLowerCase().replace('jpg', 'jpeg')}`, bytes: parts[p] });
      }
      if (!pptx) at += paragraphs(paragraph, 'w').reduce((n, t) => n + t.length + 1, 0); // as officeText joins them
    }
  }
  return out;
}

// The text of an Office file; `maxPart` is only lowered by tests.
export function officeText(data: Uint8Array, name: string, maxPart = MAX_PART): string {
  const kind = /\.(docx|pptx|xlsx)$/i.exec(name)?.[1].toLowerCase();
  const wanted = (n: string) =>
    kind === 'docx' ? n === 'word/document.xml' : kind === 'pptx' ? /^ppt\/slides\/slide\d+\.xml$/.test(n) : /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(n);
  let parts: Record<string, Uint8Array>;
  try {
    parts = boundedUnzip(data, name, wanted, maxPart);
  } catch (err) {
    if (err instanceof HttpError) throw err;
    throw new HttpError(400, `${name} is not a valid ${kind} file`);
  }
  if (kind === 'docx') return paragraphs(strFromU8(parts['word/document.xml'] ?? new Uint8Array()), 'w').join('\n');
  if (kind === 'pptx')
    return Object.keys(parts)
      .sort((a, b) => numberOf(a) - numberOf(b))
      .map((n) => `## Slide ${numberOf(n)}\n${paragraphs(strFromU8(parts[n]), 'a').join('\n')}`)
      .join('\n\n');
  return sheets(parts);
}
