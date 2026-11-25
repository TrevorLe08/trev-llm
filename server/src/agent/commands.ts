// /init, /review, /browser, /learn and /plan in an agent chat: the "/…" message stays in the chat and is sent as these instructions
// (as /tutor in a notebook chat, chat/tutor.ts).

// Model-facing.
const INIT = `The user ran /init: write the folder's rules file so later runs start out knowing this project. It is the rules file your instructions name (AGENTS.md when there is none yet). If this run has no folder, say so with finish and stop.
1. Look: ws_list the folder, then ws_read what tells how it works: README, package.json / pyproject / Cargo.toml / Makefile / *.csproj and the like, CI config, an existing rules file.
2. Find the real commands to install, build, run, test and lint: only ones these files define. When one is unclear, run it once with run_command to check.
3. Write the file short (under 60 lines), with these headings: Commands, Layout (the main folders and what each holds), Conventions (what you saw in the code: language, style, libraries), Notes (traps, files not to touch). Facts about this project only, no general advice.
4. If the file exists, keep what the user wrote and only add or fix lines, with ws_edit.
Then finish with what you wrote, in short.`;

const REVIEW = `The user ran /review: review code changes and report problems. Change nothing: no ws_write, no ws_edit, and only git commands that read (status, diff, show, log).
1. Get the changes with run_command: uncommitted ones with git status and git diff HEAD (and ws_read new untracked files); a commit with git show <hash>; a branch with git diff <main branch>...<branch>; a pull request with gh pr diff <number> when gh is installed.
2. Read the code around each change with ws_read and ws_search (callers, what the change relies on) before you judge it.
3. Look for, most serious first: wrong logic and broken callers, security holes, lost or damaged data, errors not handled, missing tests for risky code; then smaller issues worth fixing.
4. Finish with the findings, most serious first, each as: file:line, what goes wrong and when, how to fix it. Report only problems you can point to in the code; if there are none, say so in one line.`;

// The word "browser" also turns the browser_ tools on for the run (chat/generate.ts BROWSER_ASKED).
const BROWSER = `The user ran /browser: do this task in the browser with the browser_ tools. A page of a dev server needs the server running first (run_command with background set). Open it with browser_open, use it as a person would (click, type, scroll), check what you were asked to check, and say what you saw, with what went wrong on the page.`;

const LEARN = `The user ran /learn: look back over this chat for what later runs in this folder should know: what the user corrected or asked you to do differently, commands or paths that failed before one worked, traps you fell into. If this run has no folder, say so with finish and stop.
Write each as one line under a "Lessons" heading of the rules file your instructions name (AGENTS.md when there is none yet): "When <situation>: <what to do>". Leave out what the file already says, what mattered only for this task, and general advice. Keep the heading under 15 lines: merge or drop old lines to make room. ws_read the file, then ws_edit it (ws_write when there is none).
Finish with the lines you added, or say in one line that nothing was worth keeping.`;

const PLAN = `The user ran /plan: plan before you change anything.
1. Look at what the task touches with ws_list, ws_search and ws_read.
2. When something the plan depends on is unclear (what is in scope, how it should behave, a trade-off), ask it in one ask_user call: up to 4 short questions, each with options. Skip this when the task is clear.
3. Write the steps with todo_write, then call ask_user with the plan in short and wait for the OK. Change no file and run nothing that changes one before the user agrees.
Once they agree, carry out the plan and tick the steps with todo_write as you go.`;

export function expandAgentCommand(text: string): string | null {
  const m = /^\/(init|review|browser|learn|plan)(?=\s|$)\s*/.exec(text);
  if (!m) return null;
  const rest = text.slice(m[0].length).trim();
  const adds = (lead: string) => (rest ? `${lead}\n\nThe user adds: ${rest}` : lead);
  switch (m[1]) {
    case 'init':
      return adds(INIT);
    case 'review':
      return `${REVIEW}\n\nWhat to review: ${rest || 'the uncommitted changes'}`;
    case 'browser':
      return `${BROWSER}\n\n${rest ? `The task: ${rest}` : '(No task given: ask what to open and check.)'}`;
    case 'learn':
      return adds(LEARN);
    default:
      return `${PLAN}\n\n${rest ? `The task: ${rest}` : '(No task given: ask what to plan.)'}`;
  }
}
