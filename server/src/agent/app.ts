import { all, type NotebookRow, type ProjectRow } from '../core/db.ts';
import { PLAN_KEY, type Entry } from '../tools/index.ts';
import { fn } from '../chat/projects.ts';
import { listServers, status } from '../tools/mcp.ts';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { SKILLS_DIR } from '../core/db.ts';
import { checkSkill, installFiles, scanSkills, skillMd, writeSkillFile } from '../tools/skills.ts';
import { approvalOf, type ApprovalSrc } from './tools.ts';
// The Help page's own text, so the agent explains the app as the user reads it there (the server and the client ship together).
import { GUIDES } from '../../../client/src/components/help/guides.ts';

// An agent run's way around the app itself: what the user has in it (Trevs, notebooks, MCP servers, skills) and the Help
// guides, when the task is about the app (or the run has no folder); skill_create when it is about skills. Their defs go
// with every round of a run, so a coding task does not carry them (chat/generate.ts APP_ASKED, SKILL_ASKED).

const MAX_OUT = 12_000;
const MCP_WAIT = 8_000; // ms a server gets to answer for the overview

// Model-facing: the lines of the agent prompt about the app, for the tools the run has.
// What every mode's model is told about where it runs, first in its system message (the same text each time, so cached).
export type AppMode = 'chat' | 'trev' | 'notebook' | 'generation' | 'agent';
const HERE: Record<AppMode, string> = {
  chat: 'This is a plain chat.',
  trev: 'This chat is in a Trev.',
  notebook: 'This chat is in a notebook.',
  generation: 'This chat is in a generation.',
  agent: 'This is an Agent run.',
};
export const appLine = (mode: AppMode) =>
  "You run inside Trev LLM, an app on the user's computer with five places: Chat (plain chats), Trevs (projects: files and instructions the AI reads in each of their chats), " +
  'Notebooks (study and research over sources, with a Studio that makes podcasts, videos, slides, quizzes, mind maps and more), Generation (boards of pictures and clips) and Agent (runs that work in folders: code, commands, a browser). ' +
  `Pictures, videos and voices come from the models set under Manage → Roles. ${HERE[mode]} ` +
  'When the user says "the app" or "this app" about code they work on, they mean their own project, not Trev LLM, unless they name Trev LLM.';

export const appPrompt = (o: { app: boolean; skill: boolean }) =>
  [
    appLine('agent'),
    o.app && 'app_overview lists what the user has in Trev LLM: Trevs (projects), notebooks, MCP servers and skills.',
    o.app && "app_help reads Trev LLM's Help guides: read the matching one before you explain how Trev LLM works or where to click in it, and say what it says rather than guess. Both are about Trev LLM only, never about the user's own project.",
    o.skill && 'skill_create makes a skill (SKILL.md with optional scripts/ and references/) in Manage → Skills. Make one when the user asks, or offer it for a task they will repeat. Then test its scripts with skill_run and fix them until they work. To change a skill, read it with skill_read and save each file you change with skill_write; its other files stay.',
  ]
    .filter(Boolean)
    .join('\n');

const SKILL_NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;

const cap = (s: string) => (s.length > MAX_OUT ? `${s.slice(0, MAX_OUT)}\n…[cut]` : s);
const trevs = () => all<ProjectRow>('SELECT * FROM projects ORDER BY updated_at DESC');
const notebooks = () => all<NotebookRow>('SELECT * FROM notebooks ORDER BY updated_at DESC');
const icon = (s: string) => s || '(default icon)';

async function mcpLine(r: ReturnType<typeof listServers>[number]) {
  const s = await Promise.race([status(r), new Promise<null>((ok) => setTimeout(ok, MCP_WAIT, null).unref())]);
  const state = !s ? 'did not answer in time' : s.state === 'off' ? 'off' : s.state === 'needs_auth' ? 'needs sign-in (the user clicks Sign in on the MCP page)' : s.state === 'error' ? `error: ${s.error}` : `on, tools: ${s.tools.filter((t) => t.enabled).map((t) => t.name).join(', ') || 'none'}${s.tools.some((t) => !t.enabled) ? ` (${s.tools.filter((t) => !t.enabled).length} switched off by the user)` : ''}`;
  return `- ${r.name} (${r.transport}) · ${state}`;
}

// Reads the app's Help: every mode gets it when the user's message is about the app (chat/generate.ts APP_ASKED).
export function appHelpTool(): [string, Entry] {
  const guides = Object.keys(GUIDES);
  return [
    'app_help',
    {
      def: fn(
        'app_help',
        `Read one of Trev LLM's Help guides (Markdown). Only for questions about Trev LLM itself, the app you run in, never about an app the user builds or any other app. Read the matching one before you explain how Trev LLM works or where to click in it, and say what it says rather than guess. Guides: ${guides.join(', ')} ("projects" is about Trevs).`,
        { guide: { type: 'string', enum: guides }, lang: { type: 'string', enum: ['en', 'vi'], description: 'Default en' } },
        ['guide'],
      ),
      approvalKey: () => null,
      run: async (a) => {
        const g = GUIDES[String(a.guide)];
        if (!g) return { ok: false, text: `No guide "${String(a.guide)}". Guides: ${guides.join(', ')}` };
        // a screenshot is ![alt](help:name): the model only needs its alt text
        return { ok: true, text: cap(g[a.lang === 'vi' ? 'vi' : 'en'].replace(/!\[([^\]]*)\]\(help:[^)]*\)/g, '[screenshot: $1]')) };
      },
    },
  ];
}

export function appAgentTools(o: { approval: ApprovalSrc; mustPlan: boolean; app?: boolean; skill?: boolean }): [string, Entry][] {
  const writeKey = () => (o.mustPlan ? `${PLAN_KEY}agent:app:write` : approvalOf(o.approval) === 'ask' ? 'agent:app:write' : null);
  const ok = (text: string) => ({ ok: true, text: cap(text) });
  const list: [string, Entry][] = [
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
                const state = s.enabled ? (s.scope === 'both' ? 'on' : `on, ${s.scope} only`) : 'off';
                return `- ${s.name} (${state}${s.manual ? ', manual' : ''}): ${s.description.slice(0, 200) || 'no description'}${issues.length ? ` · issues: ${issues.join('; ')}` : ''}`;
              }),
            ].join('\n'),
          );
        },
      },
    ],
    appHelpTool(),
    [
      'skill_create',
      {
        def: fn(
          'skill_create',
          'Make a skill in the app (Manage → Skills): SKILL.md from name, description and instructions, plus any other files (scripts/…, references/…). It is on at once: run its scripts with skill_run.',
          {
            name: { type: 'string', description: 'lowercase-with-dashes, e.g. pdf-to-slides; also its folder and /name' },
            description: { type: 'string', description: 'One or two sentences: what it does and when to use it ("Use when the user asks for …"). The AI picks skills from this line alone.' },
            instructions: { type: 'string', description: 'The body of SKILL.md (Markdown): the steps in order, the rules, and how to run each script (e.g. `python scripts/convert.py <in> <out>`).' },
            files: {
              type: 'array',
              items: { type: 'object', properties: { path: { type: 'string', description: 'Relative path, e.g. scripts/convert.py' }, content: { type: 'string' } }, required: ['path', 'content'] },
              description: 'Other files of the skill. Scripts: .py .js .mjs .ts .ps1 .sh .bat .cmd',
            },
            scope: {
              type: 'string',
              enum: ['both', 'agent', 'chat'],
              description: 'Where the skill is available (default: "agent" if it has scripts/, else "both")',
            },
            manual: {
              type: 'boolean',
              description: 'true = only triggered when the user types /name (not auto-picked)',
            },
            replace: { type: 'boolean', description: 'true to rewrite a skill of this name that already exists (all its files)' },
          },
          ['name', 'description', 'instructions'],
        ),
        approvalKey: writeKey,
        run: async (a) => {
          const name = String(a.name ?? '').trim();
          if (!SKILL_NAME.test(name)) return { ok: false, text: `"${name}" is not a good skill name: use lowercase letters, digits and dashes, e.g. pdf-to-slides.` };
          if (existsSync(path.join(SKILLS_DIR, name)) && a.replace !== true) return { ok: false, text: `A skill named ${name} already exists. Pick another name, or pass replace: true to rewrite it.` };
          const extra = Array.isArray(a.files) ? (a.files as { path?: unknown; content?: unknown }[]) : [];
          const frontmatter: Record<string, unknown> = { name, description: String(a.description ?? '').trim() };
          if (a.scope === 'both' || a.scope === 'agent' || a.scope === 'chat') frontmatter.scope = a.scope;
          if (typeof a.manual === 'boolean') frontmatter.manual = a.manual;
          const files: Record<string, Uint8Array> = { 'SKILL.md': new TextEncoder().encode(skillMd(frontmatter, String(a.instructions ?? ''))) };
          for (const f of extra) {
            const rel = String(f.path ?? '').replaceAll('\\', '/').replace(/^\.?\//, '');
            if (!rel || rel === 'SKILL.md') continue;
            files[rel] = new TextEncoder().encode(String(f.content ?? ''));
          }
          installFiles(files, name); // refuses paths that leave the skill's folder
          const skill = scanSkills().find((s) => s.dir === path.join(SKILLS_DIR, name));
          const issues = skill ? checkSkill(skill).map((i) => `- ${i.level}: ${i.text}`) : [];
          return ok([`Made the skill ${skill?.name ?? name} with ${Object.keys(files).join(', ')}. It is on; the user calls it with /${skill?.name ?? name}.`, ...(issues.length ? ['Issues to fix:', ...issues] : [])].join('\n'));
        },
      },
    ],
    [
      'skill_write',
      {
        def: fn(
          'skill_write',
          "Change one file of a skill already in the app (Manage → Skills), or add one: the file's whole new text. The skill's other files stay as they are. Read the skill with skill_read first.",
          {
            name: { type: 'string', description: 'The skill, by the name the user calls it with (/name)' },
            path: { type: 'string', description: 'The file in the skill: SKILL.md (with its front matter between the --- lines kept), or e.g. references/style.md, scripts/convert.py' },
            content: { type: 'string', description: "The file's whole new text" },
          },
          ['name', 'path', 'content'],
        ),
        approvalKey: writeKey,
        run: async (a) => {
          const skill = scanSkills().find((s) => s.name === String(a.name ?? ''));
          if (!skill) return { ok: false, text: `No skill named "${String(a.name)}". app_overview lists the skills.` };
          const rel = String(a.path ?? '').replaceAll('\\', '/').replace(/^\.?\//, '');
          if (!rel) return { ok: false, text: 'Give the file path, e.g. SKILL.md' };
          if (rel === 'SKILL.md' && !/^---\r?\n[\s\S]*?\r?\n---/.test(String(a.content ?? ''))) return { ok: false, text: 'SKILL.md must start with its front matter (---, name:, description:, ---): keep it from the file you read.' };
          try {
            writeSkillFile(skill, rel, String(a.content ?? ''), true);
          } catch (e) {
            return { ok: false, text: (e as Error).message };
          }
          const now = scanSkills().find((s) => s.dir === skill.dir);
          const issues = now ? checkSkill(now).map((i) => `- ${i.level}: ${i.text}`) : [];
          return ok([`Saved ${rel} in the skill ${now?.name ?? skill.name}.`, ...(issues.length ? ['Issues to fix:', ...issues] : [])].join('\n'));
        },
      },
    ],
  ];
  return list.filter(([n]) => (n.startsWith('skill_') ? o.skill !== false : o.app !== false));
}
