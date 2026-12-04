// What the "add an engine" menu of Settings → Search offers (components/tools/SearchSettings.tsx): one line a MCP server,
// its search tool, rather than every tool it has (fetch, crawl, map… are no search engine). A server with no tool named
// for searching still lists each of its tools, so an odd one can be added; one already in the list is left out.
export type Candidate = { server: string; serverName: string; tool: string; description: string; param: string };

// tavily_search, web_search_exa, search, brave_web_search: 2; a "deep research" tool searches too, but slowly: 1.
// For papers (academic), a tool made for them comes first: tavily_research, a paper or scholar search.
const score = (tool: string, academic: boolean) => {
  const t = tool.toLowerCase();
  if (academic && /research|paper|scholar|academic/.test(t)) return 3;
  if (/(^|[_-])(web_)?search([_-]|$)/.test(t)) return 2;
  if (t.includes('search')) return 1;
  return 0;
};

export function searchPicks(candidates: Candidate[], used: Set<string>, academic = false) {
  const out: Candidate[] = [];
  for (const server of new Set(candidates.map((c) => c.server))) {
    const tools = candidates.filter((c) => c.server === server);
    if (tools.some((c) => used.has(`${c.server}:${c.tool}`))) continue;
    const best = tools.reduce((a, b) => (score(b.tool, academic) > score(a.tool, academic) ? b : a));
    if (score(best.tool, academic)) out.push(best);
    else out.push(...tools);
  }
  return out;
}
