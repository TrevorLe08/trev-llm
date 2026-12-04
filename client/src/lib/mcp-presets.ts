// The MCP servers Tools → MCP offers ready to add (pages/McpPage.tsx), as Settings → Providers offers its
// providers: the command or URL filled in, so the user only pastes a key, if one is needed. Commands and free tiers as
// their official pages and the MCP Registry gave them in 12/2026 (Serper's and Wikipedia's servers are community ones); the
// form still lets the user change them.
import type { LogoKey } from './model-icons.ts';

export type McpGroup = 'search' | 'research' | 'browser' | 'apps' | 'design' | 'local';
// what the user gives: an environment variable (stdio), a header (http, its value after `prefix`), or the last argument
// (arg: a folder, say); plain: not hidden as it is typed
export type McpSecret = { label: string; env?: string; header?: string; prefix?: string; arg?: boolean; placeholder: string; optional?: boolean; plain?: boolean; link?: string };
export type McpPreset = {
  id: string;
  name: string;
  group: McpGroup;
  logo?: LogoKey; // a LobeHub icon (lib/lobe-icon-list.ts)
  about: string;
  free: string; // what it costs, in a few words
  run: { transport: 'stdio'; command: string; args: string[] } | { transport: 'http'; url: string };
  secret?: McpSecret;
  secrets?: McpSecret[]; // a registry server's (several keys); a preset has one at most, `secret`
  match: string[]; // a saved server is this one when its command, arguments or URL hold one of these
  icon?: string; by?: string; link?: string; // a picture (client/public/mcp-logos, or a registry server's), maker and page
  mono?: boolean; // the picture is black: inverted in dark mode
};

export const MCP_GROUPS: [McpGroup, string, string][] = [
  ['search', 'Search', 'Engines for web_search and the notebooks’ source search'],
  ['research', 'Research & study', 'Papers, reference and documentation'],
  ['browser', 'Browser', 'Open and use web pages'],
  ['apps', 'Apps', 'Your accounts and documents: sign in after adding'],
  ['design', 'Design & web', 'Designs, boards and websites: sign in after adding'],
  ['local', 'On this computer', 'Files and memory, no account'],
];

const npx = (...args: string[]) => ({ transport: 'stdio' as const, command: 'npx', args: ['-y', ...args] });
const uvx = (...args: string[]) => ({ transport: 'stdio' as const, command: 'uvx', args });
const bearer = (label: string, placeholder: string, link: string, optional = false) => ({ label, header: 'Authorization', prefix: 'Bearer ', placeholder, link, optional });

export const MCP_PRESETS: McpPreset[] = [
  {
    id: 'you',
    name: 'You.com',
    group: 'search',
    icon: '/mcp-logos/you.svg',
    about: 'Web search with no key and no sign-up.',
    free: 'Free: 100 searches a day',
    run: { transport: 'http', url: 'https://api.you.com/mcp/free' },
    match: ['api.you.com', '@youdotcom-oss/mcp'],
  },
  {
    id: 'exa',
    name: 'Exa',
    group: 'search',
    logo: 'exa',
    about: 'Search made for AI, good at finding pages by meaning.',
    free: 'Works without a key, limited',
    run: { transport: 'http', url: 'https://mcp.exa.ai/mcp' },
    match: ['mcp.exa.ai', 'exa-mcp-server'],
  },
  {
    id: 'tavily',
    name: 'Tavily',
    group: 'search',
    logo: 'tavily',
    about: 'Search, extract and deep research (tavily_research, slow).',
    free: 'Free: 1,000 credits a month',
    run: npx('tavily-mcp@latest'),
    secret: { label: 'Tavily API key', env: 'TAVILY_API_KEY', placeholder: 'tvly-…', link: 'https://app.tavily.com' },
    match: ['tavily'],
  },
  {
    id: 'firecrawl',
    name: 'Firecrawl',
    group: 'search',
    logo: 'firecrawl',
    about: 'Search with news results, and the full text of the pages found.',
    free: 'Free: 1,000 credits a month, no card',
    run: npx('firecrawl-mcp'),
    secret: { label: 'Firecrawl API key', env: 'FIRECRAWL_API_KEY', placeholder: 'fc-…', link: 'https://www.firecrawl.dev/app/api-keys' },
    match: ['firecrawl'],
  },
  {
    id: 'brave',
    name: 'Brave Search',
    group: 'search',
    logo: 'brave',
    about: 'An index of its own, with news search (brave_news_search).',
    free: '$5 of searches a month (card needed)',
    run: npx('@brave/brave-search-mcp-server', '--transport', 'stdio'),
    secret: { label: 'Brave Search API key', env: 'BRAVE_API_KEY', placeholder: 'BSA…', link: 'https://api-dashboard.search.brave.com/app/keys' },
    match: ['brave-search'],
  },
  {
    id: 'serper',
    name: 'Serper',
    group: 'search',
    icon: '/mcp-logos/serper.png',
    about: 'Google results, with news and Scholar search. A community server; needs uv.',
    free: '2,500 free searches',
    run: uvx('serper-mcp-server'),
    secret: { label: 'Serper API key', env: 'SERPER_API_KEY', placeholder: 'Your Serper key', link: 'https://serper.dev/api-keys' },
    match: ['serper'],
  },
  {
    id: 'jina',
    name: 'Jina AI',
    group: 'search',
    logo: 'jina',
    about: 'Web search, and arXiv and SSRN papers: good for Academic.',
    free: 'Free tokens on a new key (about 1,000 searches)',
    run: { transport: 'http', url: 'https://mcp.jina.ai/v1' },
    secret: bearer('Jina API key', 'jina_…', 'https://jina.ai/api-dashboard'),
    match: ['mcp.jina.ai'],
  },
  {
    id: 'linkup',
    name: 'Linkup',
    group: 'search',
    icon: '/mcp-logos/linkup.png',
    about: 'Web search with sourced answers.',
    free: 'Free searches each month',
    run: { transport: 'http', url: 'https://mcp.linkup.so/mcp' },
    secret: bearer('Linkup API key', 'Your Linkup key', 'https://app.linkup.so'),
    match: ['linkup'],
  },
  {
    id: 'searxng',
    name: 'SearXNG',
    group: 'search',
    logo: 'searxng',
    about: 'Your own SearXNG (in Docker, say): no key, no limit.',
    free: 'Free, self-hosted',
    run: npx('mcp-searxng'),
    secret: { label: 'Address of your SearXNG', env: 'SEARXNG_URL', placeholder: 'http://localhost:8080', plain: true },
    match: ['searxng'],
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    group: 'search',
    icon: '/mcp-logos/duckduckgo.svg',
    about: 'Free, no key; often turns programs away. Needs uv.',
    free: 'Free',
    run: uvx('duckduckgo-mcp-server'),
    match: ['duckduckgo-mcp-server'],
  },
  {
    id: 'huggingface',
    name: 'Hugging Face',
    group: 'research',
    logo: 'huggingface',
    about: 'Search papers, models and datasets on the Hugging Face Hub.',
    free: 'Free; a token gives more',
    run: { transport: 'http', url: 'https://huggingface.co/mcp' },
    secret: bearer('Hugging Face token', 'hf_…', 'https://huggingface.co/settings/tokens', true),
    match: ['huggingface.co/mcp'],
  },
  {
    id: 'arxiv',
    name: 'arXiv',
    group: 'research',
    icon: '/mcp-logos/arxiv.svg',
    about: 'Search arXiv papers, download them and read them in full. Needs uv.',
    free: 'Free',
    run: uvx('arxiv-mcp-server'),
    match: ['arxiv-mcp-server'],
  },
  {
    id: 'wikipedia',
    name: 'Wikipedia',
    group: 'research',
    icon: '/mcp-logos/wikipedia.svg', // black: inverted in dark mode
    mono: true,
    about: 'Search Wikipedia and read its articles, in any language. A community server.',
    free: 'Free',
    run: npx('@cyanheads/wikipedia-mcp-server'),
    match: ['wikipedia-mcp-server'],
  },
  {
    id: 'context7',
    name: 'Context7',
    group: 'research',
    icon: '/mcp-logos/context7.png',
    about: 'Up-to-date documentation and examples of programming libraries.',
    free: 'Free; a key gives more',
    run: { transport: 'http', url: 'https://mcp.context7.com/mcp' },
    secret: bearer('Context7 API key', 'ctx7sk-…', 'https://context7.com/dashboard', true),
    match: ['context7'],
  },
  {
    id: 'playwright',
    name: 'Playwright',
    group: 'browser',
    icon: '/mcp-logos/playwright.svg',
    about: 'A browser the AI drives: opens pages, clicks, fills forms.',
    free: 'Free',
    run: npx('@playwright/mcp@latest'),
    match: ['@playwright/mcp'],
  },
  {
    id: 'notion',
    name: 'Notion',
    group: 'apps',
    logo: 'notion',
    about: 'Read and write your Notion pages. Sign in after adding it.',
    free: 'Free',
    run: { transport: 'http', url: 'https://mcp.notion.com/mcp' },
    match: ['mcp.notion.com'],
  },
  {
    id: 'github',
    name: 'GitHub',
    group: 'apps',
    logo: 'github',
    about: 'Your repositories, issues and pull requests.',
    free: 'Free',
    run: { transport: 'http', url: 'https://api.githubcopilot.com/mcp/' },
    secret: bearer('GitHub personal access token', 'github_pat_…', 'https://github.com/settings/personal-access-tokens'),
    match: ['api.githubcopilot.com', 'github-mcp-server'],
  },
  {
    id: 'linear',
    name: 'Linear',
    group: 'apps',
    icon: '/mcp-logos/linear.svg',
    about: 'Your Linear issues, projects and comments.',
    free: 'Free',
    run: { transport: 'http', url: 'https://mcp.linear.app/mcp' },
    match: ['mcp.linear.app'],
  },
  {
    id: 'atlassian',
    name: 'Atlassian',
    group: 'apps',
    icon: '/mcp-logos/atlassian.svg',
    about: 'Jira issues and Confluence pages.',
    free: 'Free',
    run: { transport: 'http', url: 'https://mcp.atlassian.com/v1/mcp' },
    match: ['mcp.atlassian.com'],
  },
  {
    id: 'todoist',
    name: 'Todoist',
    group: 'apps',
    icon: '/mcp-logos/todoist.svg',
    about: 'Your tasks and projects: add, find and complete them.',
    free: 'Needs a Todoist account',
    run: { transport: 'http', url: 'https://ai.todoist.net/mcp' },
    match: ['ai.todoist.net'],
  },
  {
    id: 'anydo',
    name: 'Any.do',
    group: 'apps',
    icon: '/mcp-logos/anydo.png',
    about: 'Your to-do lists, reminders and task boards.',
    free: 'Needs a Any.do account',
    run: { transport: 'http', url: 'https://mcp.any.do/mcp' },
    match: ['mcp.any.do'],
  },
  {
    id: 'granola',
    name: 'Granola',
    group: 'apps',
    icon: '/mcp-logos/granola.png',
    about: 'Search and summarize your meeting notes.',
    free: 'Needs a Granola account',
    run: { transport: 'http', url: 'https://mcp.granola.ai/mcp' },
    match: ['mcp.granola.ai'],
  },
  {
    id: 'airtable',
    name: 'Airtable',
    group: 'apps',
    icon: '/mcp-logos/airtable.svg',
    about: 'Read and update your bases, tables and records.',
    free: 'Needs a Airtable account',
    run: { transport: 'http', url: 'https://mcp.airtable.com/mcp' },
    match: ['mcp.airtable.com'],
  },
  {
    id: 'clickup',
    name: 'ClickUp',
    group: 'apps',
    icon: '/mcp-logos/clickup.svg',
    about: 'Your ClickUp tasks, docs and spaces.',
    free: 'Needs a ClickUp account',
    run: { transport: 'http', url: 'https://mcp.clickup.com/mcp' },
    match: ['mcp.clickup.com'],
  },
  {
    id: 'monday',
    name: 'monday.com',
    group: 'apps',
    icon: '/mcp-logos/monday.png',
    about: 'Your monday.com boards, items and updates.',
    free: 'Needs a monday.com account',
    run: { transport: 'http', url: 'https://mcp.monday.com/mcp' },
    match: ['mcp.monday.com'],
  },
  {
    id: 'dropbox',
    name: 'Dropbox',
    group: 'apps',
    icon: '/mcp-logos/dropbox.svg',
    about: 'Find, read and organize the files in your Dropbox.',
    free: 'Needs a Dropbox account',
    run: { transport: 'http', url: 'https://mcp.dropbox.com/mcp' },
    match: ['mcp.dropbox.com'],
  },
  {
    id: 'zapier',
    name: 'Zapier',
    group: 'apps',
    logo: 'zapier',
    about: 'Actions in thousands of apps, through your Zapier account.',
    free: 'Needs a Zapier account',
    run: { transport: 'http', url: 'https://mcp.zapier.com/api/mcp/mcp' },
    match: ['mcp.zapier.com'],
  },
  {
    id: 'canva',
    name: 'Canva',
    group: 'design',
    icon: '/mcp-logos/canva.png',
    about: 'Search, create and edit your Canva designs.',
    free: 'Needs a Canva account',
    run: { transport: 'http', url: 'https://mcp.canva.com/mcp' },
    match: ['mcp.canva.com'],
  },
  {
    id: 'miro',
    name: 'Miro',
    group: 'design',
    icon: '/mcp-logos/miro.svg',
    mono: true,
    about: 'Read and add to your Miro boards: notes, diagrams, mind maps.',
    free: 'Needs a Miro account',
    run: { transport: 'http', url: 'https://mcp.miro.com/' },
    match: ['mcp.miro.com'],
  },
  {
    id: 'figma',
    name: 'Figma',
    group: 'design',
    logo: 'figma',
    about: 'Your Figma files: designs, components and comments.',
    free: 'Needs a Figma account',
    run: { transport: 'http', url: 'https://mcp.figma.com/mcp' },
    match: ['mcp.figma.com'],
  },
  {
    id: 'picsart',
    name: 'Picsart',
    group: 'design',
    icon: '/mcp-logos/picsart.svg',
    about: 'Make and edit images with Picsart’s AI tools.',
    free: 'Needs a Picsart account',
    run: { transport: 'http', url: 'https://api.picsart.com/gen-ai/mcp' },
    match: ['api.picsart.com/gen-ai'],
  },
  {
    id: 'webflow',
    name: 'Webflow',
    group: 'design',
    icon: '/mcp-logos/webflow.svg',
    about: 'Manage your Webflow sites, pages and CMS content.',
    free: 'Needs a Webflow account',
    run: { transport: 'http', url: 'https://mcp.webflow.com/mcp' },
    match: ['mcp.webflow.com'],
  },
  {
    id: 'wix',
    name: 'Wix',
    group: 'design',
    icon: '/mcp-logos/wix.svg',
    about: 'Build and manage your Wix sites, store and bookings.',
    free: 'Needs a Wix account',
    run: { transport: 'http', url: 'https://mcp.wix.com/mcp' },
    match: ['mcp.wix.com'],
  },
  {
    id: 'filesystem',
    name: 'Files',
    group: 'local',
    about: 'Read and write the files of one folder you choose.',
    free: 'Free',
    run: npx('@modelcontextprotocol/server-filesystem'),
    secret: { label: 'Folder', arg: true, placeholder: 'C:\\Users\\you\\Documents\\Study', plain: true },
    match: ['server-filesystem'],
  },
  {
    id: 'memory',
    name: 'Memory',
    group: 'local',
    about: 'A knowledge graph the AI keeps between chats: people, facts, links.',
    free: 'Free',
    run: npx('@modelcontextprotocol/server-memory'),
    match: ['server-memory'],
  },
  {
    id: 'sequential-thinking',
    name: 'Sequential thinking',
    group: 'local',
    about: 'Lets the AI think a hard problem through step by step, revising as it goes.',
    free: 'Free',
    run: npx('@modelcontextprotocol/server-sequential-thinking'),
    match: ['server-sequential-thinking'],
  },
];

// The preset a saved server was made from, by what it runs or connects to.
export function presetOf(s: { command: string; args: string[]; url: string }) {
  const text = [s.command, ...s.args, s.url].join(' ').toLowerCase();
  return MCP_PRESETS.find((p) => p.match.some((m) => text.includes(m.toLowerCase())));
}

// A server found in the MCP Registry (GET /api/mcp/registry, server/src/tools/mcp-registry.ts)
export type RegistryServer = { id: string; name: string; by: string; about: string; icon?: string; link?: string; run: McpPreset['run']; secrets: McpSecret[] };

// ...as a preset, so the same add form takes it.
export const registryPreset = (r: RegistryServer): McpPreset => ({
  id: `registry:${r.id}`,
  name: r.name,
  group: 'apps',
  about: r.about,
  free: `From the MCP Registry, by ${r.by}`,
  run: r.run,
  secrets: r.secrets,
  match: [],
  icon: r.icon,
  by: r.by,
  link: r.link,
});

// Whether a saved server already runs this one: the same URL, or the same package.
export const isAdded = (run: McpPreset['run'], servers: { url: string; args: string[] }[]) =>
  servers.some((s) => (run.transport === 'http' ? s.url === run.url : s.args.includes(run.args[run.args.length - 1])));
