import { all, run, type NotebookRow, type ProjectRow } from '../core/db.ts';
import type { Entry } from '../tools/index.ts';
import { fn } from '../chat/projects.ts';
import { listServers, status } from '../tools/mcp.ts';
import { checkSkill, scanSkills } from '../tools/skills.ts';
import { byName } from './notebooks.ts';
import type { AgentOptions } from './tools.ts';
// The Help page's own text, so the agent explains the app as the user reads it there (the server and the client ship together).
import { GUIDES } from '../../../client/src/components/help/guides.ts';

// An agent run's way around the app itself, in every run: what the user has in it (Trevs, notebooks, MCP servers,
// skills), the Help guides, and a Trev's or notebook's icon. Reading runs freely; an icon asks in the "ask" mode.

const MAX_OUT = 12_000;
const MCP_WAIT = 8_000; // ms a server gets to answer for the overview

// Model-facing: the lines of the agent prompt about the app.
export const APP_PROMPT = [
  'You run inside the app Trev LLM. app_overview lists what the user has in it: Trevs (projects), notebooks, MCP servers and skills.',
  "app_help reads the app's Help guides: read the matching one before you explain how the app works or where to click, and say what it says rather than guess.",
  "app_set_icon sets a Trev's or notebook's icon (an emoji).",
].join('\n');

const cap = (s: string) => (s.length > MAX_OUT ? `${s.slice(0, MAX_OUT)}\n…[cut]` : s);
const trevs = () => all<ProjectRow>('SELECT * FROM projects ORDER BY updated_at DESC');
const notebooks = () => all<NotebookRow>('SELECT * FROM notebooks ORDER BY updated_at DESC');
const icon = (s: string) => s || '(default icon)';
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}/u;

async function mcpLine(r: ReturnType<typeof listServers>[number]) {
  const s = await Promise.race([status(r), new Promise<null>((ok) => setTimeout(ok, MCP_WAIT, null).unref())]);
  const state = !s ? 'did not answer in time' : s.state === 'off' ? 'off' : s.state === 'error' ? `error: ${s.error}` : `on, tools: ${s.tools.map((t) => t.name).join(', ') || 'none'}`;
  return `- ${r.name} (${r.transport}) · ${state}`;
}

export function appAgentTools(o: { approval: AgentOptions['approval']; mustPlan: boolean }): [string, Entry][] {
  const writeKey = () => (o.approval === 'ask' && !o.mustPlan ? 'agent:app:write' : null);
  const ok = (text: string) => ({ ok: true, text: cap(text) });
  const guides = Object.keys(GUIDES);
  return [
    [
      'app_overview',
      {
        def: fn('app_overview', 'What the user has in the app: their Trevs (projects) and notebooks with their icons, the MCP servers with their state and tools, and the skills.', {}, []),
        approvalKey: () => null,
        run: async () => {
          const skills = scanSkills();
          const mcp = await Promise.all(listServers().map(mcpLine));
          return ok(
            [
              `Trevs (${trevs().length}): ${
                trevs()
                  .map((p) => `${p.name} ${icon(p.icon)}${p.description.trim() ? ` – ${p.description.trim().slice(0, 100)}` : ''}`)
                  .join('; ') || 'none'
              }`,
              `Notebooks (${notebooks().length}): ${
                notebooks()
                  .map((n) => `${n.name} ${icon(n.icon)}`)
                  .join('; ') || 'none'
              }`,
              `MCP servers (${mcp.length}; Manage → MCP):`,
              ...mcp,
              `Skills (${skills.length}; Manage → Skills, called in a chat with /name):`,
              ...skills.map((s) => {
                const issues = checkSkill(s)
                  .filter((i) => i.level !== 'info')
                  .map((i) => i.text);
                return `- ${s.name} (${s.enabled ? 'on' : 'off'}): ${s.description.slice(0, 200) || 'no description'}${issues.length ? ` · issues: ${issues.join('; ')}` : ''}`;
              }),
            ].join('\n'),
          );
        },
      },
    ],
    [
      'app_help',
      {
        def: fn(
          'app_help',
          `Read one of the app's Help guides (Markdown). Guides: ${guides.join(', ')} ("projects" is about Trevs).`,
          { guide: { type: 'string', enum: guides }, lang: { type: 'string', enum: ['en', 'vi'], description: 'Default en' } },
          ['guide'],
        ),
        approvalKey: () => null,
        run: async (a) => {
          const g = GUIDES[String(a.guide)];
          if (!g) return { ok: false, text: `No guide "${String(a.guide)}". Guides: ${guides.join(', ')}` };
          // a screenshot is ![alt](help:name): the model only needs its alt text
          return ok(g[a.lang === 'vi' ? 'vi' : 'en'].replace(/!\[([^\]]*)\]\(help:[^)]*\)/g, '[screenshot: $1]'));
        },
      },
    ],
    [
      'app_set_icon',
      {
        def: fn(
          'app_set_icon',
          "Set a Trev's or notebook's icon to an emoji, or back to the default with an empty icon.",
          {
            kind: { type: 'string', enum: ['trev', 'notebook'] },
            name: { type: 'string', description: 'Its name or id, as app_overview lists it' },
            icon: { type: 'string', description: 'One emoji, or "" for the default icon' },
          },
          ['kind', 'name', 'icon'],
        ),
        approvalKey: writeKey,
        run: async (a) => {
          if (o.mustPlan) throw new Error('Not yet: the user wants to see the plan first. Write it with todo_write, then call ask_user with it in short, and wait for the OK.');
          const emoji = String(a.icon ?? '').trim();
          if (emoji && (emoji.length > 16 || !EMOJI.test(emoji))) return { ok: false, text: `"${emoji}" is not an emoji: give one emoji, or "" for the default icon.` };
          const trev = a.kind === 'trev';
          const it = trev ? byName(trevs(), a.name, 'Trev') : byName(notebooks(), a.name, 'notebook');
          run(`UPDATE ${trev ? 'projects' : 'notebooks'} SET icon = ?, updated_at = ? WHERE id = ?`, emoji, Date.now(), it.id);
          return ok(`The ${trev ? 'Trev' : 'notebook'} "${it.name}" now has ${emoji ? `the icon ${emoji}` : 'the default icon'}.`);
        },
      },
    ],
  ];
}
