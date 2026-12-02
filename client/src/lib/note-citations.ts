export interface NoteCitation {
  n: number;
  sourceId: string;
  name: string;
  page?: number;
  label: string;
}

export interface NoteSourceInfo {
  id: string;
  name: string;
  note?: boolean;
}

// the editor's Markdown escapes brackets ("- \[1\] file.pdf"), so a backslash is allowed before each
const LINE_RE = /^\s*(?:[-*+]|\d+\.)?\s*\\?\[(\d+)\\?\]\s*:?\s*(.+)$/;
const PAGE_RE = /(?:,|\s|\()+(?:pp?\.|pages?|trang)\s*(\d+)(?:\s*[-–—]\s*\d+)?\s*\)?\s*$/i;

function matchSource(raw: string, sources: NoteSourceInfo[]): NoteSourceInfo | undefined {
  const clean = raw
    .trim()
    .replace(/^`+|`+$/g, '')
    .replace(/^[*"']|[*"']$/g, '')
    .trim();
  if (!clean) return undefined;
  const lower = clean.toLowerCase();
  const candidates = sources.filter((s) => !s.note);

  const exact = candidates.find((s) => s.name.toLowerCase() === lower);
  if (exact) return exact;

  // Allow trailing metadata after the filename (e.g. "file.pdf — chapter 2" or "file.pdf, §3")
  const byLength = [...candidates].sort((a, b) => b.name.length - a.name.length);
  return byLength.find((s) => {
    const sLower = s.name.toLowerCase();
    return lower.startsWith(sLower) || lower.includes(sLower) || (lower.length >= 4 && sLower.includes(lower));
  });
}

// Parses reference list lines at the bottom of a note (e.g. "- [1] 2026-Session07.pdf, p. 1")
// and resolves them against the notebook's non-note sources.
export function parseNoteCitations(markdown: string, sources: NoteSourceInfo[]): Map<number, NoteCitation> {
  const out = new Map<number, NoteCitation>();
  if (!markdown || !sources.length) return out;

  for (const line of markdown.split(/\r?\n/)) {
    const m = LINE_RE.exec(line);
    if (!m) continue;
    const n = Number(m[1]);
    if (!Number.isInteger(n) || n <= 0) continue;
    let rest = m[2].trim();
    let page: number | undefined;
    const pm = PAGE_RE.exec(rest);
    if (pm) {
      page = Number(pm[1]);
      rest = rest.slice(0, pm.index).trim();
    }
    const matched = matchSource(rest, sources);
    if (!matched) continue;
    out.set(n, {
      n,
      sourceId: matched.id,
      name: matched.name,
      ...(page && Number.isFinite(page) ? { page } : {}),
      label: m[2].trim(),
    });
  }
  return out;
}
