import assert from 'node:assert/strict';
import { test } from 'node:test';
import { searchPicks, type Candidate } from '../../src/lib/search-picks.ts';

const c = (server: string, tool: string): Candidate => ({ server, serverName: server.toUpperCase(), tool, description: '', param: 'query' });
const all = [
  ...['fetch_content', 'expand_link', 'search'].map((t) => c('ddg', t)),
  ...['web_fetch_exa', 'web_search_exa'].map((t) => c('exa', t)),
  ...['tavily_research', 'tavily_extract', 'tavily_search', 'tavily_crawl', 'tavily_map'].map((t) => c('tavily', t)),
  ...['get_weather', 'get_forecast'].map((t) => c('odd', t)),
];

test('one line a server, its search tool; a server without one lists its tools; one already added is left out', () => {
  const picks = (used: string[]) => searchPicks(all, new Set(used)).map((p) => `${p.server}:${p.tool}`);
  assert.deepEqual(picks([]), ['ddg:search', 'exa:web_search_exa', 'tavily:tavily_search', 'odd:get_weather', 'odd:get_forecast']);
  assert.deepEqual(picks(['tavily:tavily_research', 'exa:web_search_exa']), ['ddg:search', 'odd:get_weather', 'odd:get_forecast']);
  assert.deepEqual(searchPicks([c('r', 'deep_research')], new Set()).map((p) => p.tool), ['deep_research']); // searches too, if it is all there is
  // for papers, a research or paper tool first; a server without one still gives its search
  assert.deepEqual(searchPicks(all, new Set(), true).map((p) => p.tool), ['search', 'web_search_exa', 'tavily_research', 'get_weather', 'get_forecast']);
});
