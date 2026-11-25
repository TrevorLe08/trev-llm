// /init and /review in an agent chat: the "/…" message stays in the chat and is sent as these instructions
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

export function expandAgentCommand(text: string): string | null {
  const m = /^\/(init|review)(?=\s|$)\s*/.exec(text);
  if (!m) return null;
  const rest = text.slice(m[0].length).trim();
  if (m[1] === 'init') return rest ? `${INIT}\n\nThe user adds: ${rest}` : INIT;
  return `${REVIEW}\n\nWhat to review: ${rest || 'the uncommitted changes'}`;
}
