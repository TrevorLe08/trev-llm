// An MCP server's command as one line ("uvx arxiv-mcp-server", "npx -y pkg "C:\My Files""), as people paste it from a
// server's page, split into the program and its arguments. Quotes ("…" or '…') hold spaces; a backslash is kept as it
// is, since Windows paths are full of them.
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let has = false; // "" is an argument too
  for (const ch of line.trim()) {
    if (quote) {
      if (ch === quote) quote = null;
      else cur += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
      has = true;
    } else if (/\s/.test(ch)) {
      if (cur || has) out.push(cur);
      cur = '';
      has = false;
    } else cur += ch;
  }
  if (cur || has) out.push(cur);
  return out;
}

// ...and back: an argument with a space or a quote in it is quoted, so splitCommand gives it back unchanged.
// shortcut: an argument holding both ' and " does not survive the round trip; none of the catalog's does.
export function joinCommand(parts: string[]): string {
  return parts.map((p) => (p && !/[\s"']/.test(p) ? p : p.includes('"') ? `'${p}'` : `"${p}"`)).join(' ');
}

// A name for a server the user did not name: its package ("@modelcontextprotocol/server-filesystem@1.2" ->
// "server-filesystem"), or the host of its URL ("mcp.example.com").
export function nameFrom(parts: string[], url = ''): string {
  if (url) {
    try {
      return new URL(url).hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }
  const pkg = [...parts.slice(1)].reverse().find((p) => p && !p.startsWith('-') && !/[\/:]/.test(p.replace(/^@[^/]+\//, '')));
  return (pkg ?? parts[0] ?? '').replace(/^@[^/]+\//, '').replace(/@[^@]*$/, '').slice(0, 60);
}
