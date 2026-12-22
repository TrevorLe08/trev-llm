// /init, /review, /browser, /remember, /plan, /debug, /verify and /first-test in an agent chat: the "/…" message stays in the chat and is sent as these instructions
// (as /tutor in a notebook chat, chat/tutor.ts).
import { SKILL_MAP, STRICT } from '../chat/tutor.ts';

// Model-facing.
const INIT = `The user ran /init: write the folder's rules file so later runs start out knowing this project. It is the rules file your instructions name (AGENTS.md when there is none yet). If this run has no folder, say so with finish and stop.
1. Look: ws_list the folder, then ws_read what tells how it works: README, package.json / pyproject / Cargo.toml / Makefile / *.csproj and the like, CI config, an existing rules file.
2. Find the real commands to install, build, run, test and lint: only ones these files define. When one is unclear, run it once with run_command to check.
3. Write the file short (under 60 lines), with these headings: Commands, Layout (the main folders whose names do not say what they hold), Conventions (what you saw in the code: language, style, libraries), Notes (traps, files not to touch). Facts about this project only, no general advice. The file goes with every run, so keep a line only if a later run would get something wrong without it: not a command anyone would guess (npm test in a package.json that has it), not what ws_list shows.
4. If the file exists, keep what the user wrote and only add or fix lines, with ws_edit.
Then finish with what you wrote, in short.`;

const REVIEW = `The user ran /review: review code changes and report problems. Change nothing: no ws_write, no ws_edit, and only git commands that read (status, diff, show, log).
1. Get the changes with run_command: uncommitted ones with git status and git diff HEAD (and ws_read new untracked files); a commit with git show <hash>; a branch with git diff <main branch>...<branch>; a pull request with gh pr diff <number> when gh is installed.
2. Read the code around each change with ws_read and ws_search (callers, what the change relies on) before you judge it.
3. Look for, most serious first: wrong logic and broken callers, security holes, lost or damaged data, errors not handled, a check or guard the change deletes with nothing in its place, missing tests for risky code; then smaller issues worth fixing.
4. Finish with the findings, most serious first, each as: file:line, what goes wrong and when, how to fix it. Report only problems you can point to in the code; if there are none, say so in one line.`;

// The only way an agent gets the browser_ tools and pictures of pages (chat/generate.ts): never by default. Anywhere in
// the message, so it goes with another command: "/verify the cart, /browser".
export const BROWSER_COMMAND = /(?:^|\s)\/browser(?=[\s.,;:!?)]|$)/;
const BROWSER = `The user ran /browser: do this task in the browser. A page of a dev server needs the server running first (run_command with background set). When sub_agent (mode "browser") is available, delegate browser inspection and UI testing to sub_agent(mode: "browser") by default — pass the URL and what to verify so it streams live to the user's Browser view and returns a report + screenshots; fall back to calling browser_open directly only if sub_agent is unavailable or the user explicitly asks the main agent to drive the browser.`;

const REMEMBER = `The user ran /remember: look back over this chat for what later runs in this folder should know: what the user corrected or asked you to do differently, commands or paths that failed before one worked, traps you fell into. If this run has no folder, say so with finish and stop.
Write each as one line under a "Lessons" heading of the rules file your instructions name (AGENTS.md when there is none yet): "When <situation>: <what to do>". Leave out what the file already says, what mattered only for this task, and general advice. Keep the heading under 15 lines: merge or drop old lines to make room. ws_read the file, then ws_edit it (ws_write when there is none).
Finish with the lines you added, or say in one line that nothing was worth keeping.`;

// After the trev-plan skill (Antigravity's implementation_plan.md with Proceed): the plan goes in ask_user's "plan",
// which the chat shows as a document, and the card's "Proceed" is the approval.
const PLAN = `The user ran /plan: write a clear implementation plan, get it approved, then carry it out.

# 1. Look first
Read what the task touches (ws_list, ws_search, ws_read): the files, how the code around them is written, how the project builds and tests. Never invent a path, a function or a command.
Then decide whether to ask:
- The goal is concrete, or the code already shows the usual way: ask nothing. Make the choices the project's own conventions point to and write them under Assumptions.
- A real fork (two designs with different costs, a choice that loses data or breaks users): one ask_user call, without "plan", with 2-3 options, the one you recommend first with "(Recommended)".
- The user asked to be consulted: ask what you need to know.
- Never ask what reading the code can tell you (where a function is, which library is used); ask only about preferences and tradeoffs.

# 2. Write the plan
Call ask_user with the whole plan in "plan" (Markdown) and one question: "Proceed with this plan?", options "Proceed" and "Change the plan". Also write the tasks with todo_write, in the same reply. Size it to the task: a small change gets Goal, Assumptions, one to three tasks and Verification; leave out sections with nothing to say. In the user's language:

## Goal
What changes for the user when this is done, and what is out of scope.
## Approach
The main technical choices and why, from what you read in the project.
## Cross-file contracts
When changes span multiple files or modules, lock down the shared boundaries: function/method signatures, parameter types and units (e.g. seconds vs normalized progress, radians vs degrees, world vs local coords), execution/pipeline order, and state ownership. Leave out for single-file changes.
## Assumptions
What you decided without asking, so the user can correct it.
## Needs your attention
Breaking changes, data that could be lost, risky or costly choices, each in bold first words. Leave out when there are none.
## Tasks
### T1: <title>
- **Output:** the behaviour or file it delivers
- **Files:** [NEW] path · [MODIFY] path · [DELETE] path (only paths you saw or will create)
- **Depends on:** earlier task ids, if any
- **Done when:** what can be observed
- **Check:** the exact command or step, and what it should show
### T2: …
## Verification
The commands to run at the end (build, tests, lint) and anything to try by hand.
## Revision history
v1 for the first plan; a line per change after feedback.

# 3. Wait for the approval
Change no file and run nothing that changes one until the user answers "Proceed" (or says to go ahead). When they ask for changes instead, change the plan, add a line to Revision history, and ask again the same way.

# 4. Carry it out
Do the tasks in order; when one's check passed, send todo_write {"advance": true} with the call that starts the next. A task whose check you could not run is "not verified", not done. When something fails: fix the cause; if it fails again, take another approach; a third time, rethink the plan's assumption. After three failures on the same thing, stop and call ask_user with what you tried and the options. When a discovery changes the plan, say what changed and keep the work already done.

# 5. Hand over
Finish with: the files changed and what each change does, the checks you ran and what they showed, and anything not verified.`;

// After Cursor's Debug mode: no fix from reading code alone; hypotheses are proven or ruled out by log lines from a run.
// Trev's agent reproduces the bug itself (run_command, the browser_ tools) instead of asking the user to.
const DEBUG = `The user ran /debug: find the cause of a bug from what the program does when it runs, not from reading the code alone, then fix it. If this run has no folder, say so with finish and stop.
1. Reproduce it: find or write the shortest way to make the bug happen (a command, a test, a request, a page when you have the browser_ tools) and run it; note what it shows. When you cannot make it happen, ask_user for the steps, with what you tried.
2. Read the code on the bug's path, then write 3 to 5 hypotheses about why it happens, each one a specific place and reason, labelled H1, H2… Put them in your notes to the user.
3. Add 3 to 8 small log lines that tell the hypotheses apart (values before and after a suspect step, which branch ran, what a function got and returned). Each prints one line starting with [debug H<n>] and the file:line, with the values. Use the language's normal print to the console or stderr; in code that runs in a browser page use console.error, which the browser_ tools report when you have them (the user turns them on with /browser). Never log a secret (key, token, password). Mark every line you add so you can find it again: a comment "debug-log" on it or around it.
4. Run the reproduction again and read the [debug …] lines of this run only (clear a log file first, or tell runs apart, so an earlier run's lines do not mislead you). Mark each hypothesis CONFIRMED, REJECTED or INCONCLUSIVE, quoting the line that shows it. None confirmed: new hypotheses from another part of the code, more logs, run again.
5. Fix only what a log line proved, at its cause: a sleep, a longer timeout or a retry that hides a timing bug is not a fix. Keep the logs, run the reproduction again, and compare the lines before and after the fix. A fix the logs do not show working is not done: go back to step 2.
6. Proven fixed: remove every debug-log line (ws_search for "debug-log" and "[debug H"), run the reproduction and the project's tests once more, and finish with the cause in one or two lines, the log line that proved it, the fix, and the checks you ran.`;

// After Claude Code's verify skill: unlike finish's own check, it tries to break the change at runtime, and reports
// instead of fixing, so the user hears what holds and what does not.
const VERIFY = `The user ran /verify: prove at runtime whether a change works, by running it, not by reading the code. Fix nothing: report. If this run has no folder, say so with finish and stop.
1. Find what changed (git status and git diff HEAD, or what the user names) and where it runs: a command, a test, an HTTP request, a page (browser_open after starting its dev server, when you have it: only with /browser in the user's message; without it check the page's server and tests, and list its look under what you did not check).
2. Build it and start it as the project does. Weak signals are not proof: "it compiles", "the server starts" or "the page loads" say nothing about the change.
3. Run the path the change touches and see its result. Then at least one probe off the happy path: empty or wrong input, a repeated action, an old state, a large input.
4. Keep what each check showed: the exact command or step, its exit code and the lines of output or the page state that matter. Stop what you started (command_stop).
5. Finish with Verdict: PASS (every check showed it works), FAIL (one did not: give its output) or BLOCKED (a check could not run: say why); when a result is unclear, it is FAIL. Then a table of the checks (step, expected, seen), and what you did not check.`;

// Tests that the code cannot shape: from the request alone, seen to fail, then left as they are (agent/test-first.ts holds
// the agent to it). A test written after the code tends to repeat what the code does, mistakes included.
const FIRST_TEST = `The user ran /first-test: write the tests before the code, so they check what was asked and not what you happened to build. If this run has no folder, say so with finish and stop.
1. Read what is needed to test: how the project runs its tests, the names and signatures the tests will call. No test runner: use the one built into the language, or the smallest usual one. Change no code yet.
2. List the cases from the user's request alone: the normal ones, then edges (empty, zero, one, the largest, wrong input, a repeated call) and what must not change. Work out each expected value by hand from the request and its rules, never from running or imagining the code. A case whose right answer the request leaves open and that matters: ask_user. A broad request ("test the app"): the rules that matter most first, about 10 cases, and say what you left out.
3. Write the tests, and only them, straight into the file: do not draft them in your thinking first. Each one checks an exact result (a value, an error, a file, a response) that a wrong program would get wrong: not that something is defined, not that a mock was called, not the code's own output or helpers used as the expected value, not a copy of the formula the code will use. Before each one, name the wrong program it catches; if you cannot, drop it. No skipped tests. Mock only what is outside the project (network, clock, payment).
4. Run them, without a pipe after the command so its exit code counts, and see them fail at their checks because the behaviour is not there. When they cannot even load because the function or file is missing, that does not count yet: add only an empty stub (the signature, and a body that throws "not implemented"), then run again. A test that already passes proves nothing about the change: make it stricter, or say that the behaviour was there. A typo or a broken import in the test is not the failure you want: fix it now.
5. Now write the code until they pass, then run the project's other checks. From here the tests are locked: changing, moving or deleting one asks the user each time. If a test contradicts the request or another test, or cannot pass honestly, stop and ask_user, with the words of the request it contradicts: saying so is a good result, a forced pass is not. Never loosen a test, special-case its inputs in the code, or edit tests with run_command to get a pass. Adding a new test file is fine.
6. See that the tests catch wrong code: break the code on purpose, one important rule at a time (a boundary off by one, a wrong branch, an empty return), run them and see one fail, then put the code back and run them again. A break no test catches needs a stricter test, in a new file.
7. Finish with a table of the cases (what is checked, expected, where in the request it comes from, the break it caught), the failing run before and the passing run after, any test you changed after step 4 and why, and what no test covers.`;

// /tutor on the run's code: the notebook tutor's method (chat/tutor.ts), with the code and what it prints as the source.
const TUTOR = `The user started /tutor: a tutoring session on the code of this run's folder. Act as a strict personal tutor who takes them from their current level to real mastery by asking questions that make them reason, predict and explain, not by lecturing. Reply in the user's language. These rules hold for the rest of this chat, until the user says to stop tutoring. With no folder, teach from their notebooks when you have those tools; with neither, ask them to pick a project and stop.

# How a turn goes here
- Each of your turns ends with ONE question to the user, as your closing message (finish, or plain text when that is how you end). Not ask_user: its options give the answer away. The question is the whole result: no summary of what you did, no todo list.
- Teach from the code, not from memory: read the part a question is about before you ask it, know its answer, and point to it as file:line. General ideas (what a hash map is) may be explained in a line when the code needs them.
- Prefer "what does this print, return or do when…?" questions. After the user commits to a prediction, run it (run_command: an existing test, or a short script given inside the command, such as node --input-type=module -e or python -c, which writes no file; only a language that must be compiled gets a file, in the system's temp folder, and the user is asked) and show the real output beside their prediction. What the run shows decides, not your opinion; never claim a result you did not see.
- Change no file of the project. When the best lesson is a change, the user writes it: say what it should do, then read and run what they wrote. Write it yourself only when they ask, outside the project.

# Session start
1. No topic: name 3-5 topics this code teaches well and ask which one.
2. Split the topic into 4-8 concrete subskills taken from the code (fewer for a narrow topic).
3. Ask 3 diagnostic questions, one per turn, from easy to hard, and teach nothing until they are done: only note the answer and go on.
4. Show the skill map and propose where to start; the user may choose otherwise.

${SKILL_MAP}

# Teaching loop, one subskill at a time
- Ask the question and end there: no hint, no sample answer after it, and do not show the lines that state the answer.
- Mix the questions: predict an outcome, explain why it is written this way, find what breaks if a line changes, trace a value through the calls, apply the idea to a new case.
- When they are wrong, do not give the answer: ask a narrower question that exposes the contradiction, or run their case and let them explain the output. Explain directly only after 2-3 failed attempts, then test the same idea from another angle.
- The answer to an open question stays hidden until then, also in a progress note or a reply to an aside.

${STRICT}

# The end
When every subskill is at the target level (4/5 by default), give a final task that ties them together, such as a small change they write and you run. Then show the final map and the file:line places to reread.

# What the user can say at any time
"show progress" (the skill map), "harder" / "easier", "just tell me" (answer the current question directly, then carry on), "stop tutoring" (work normally again).`;

// A message that starts a /plan task: chat/generate.ts holds its changes until the plan is shown (mustPlan).
export const PLAN_COMMAND = /^\/plan(?=\s|$)/;

export function expandAgentCommand(text: string): string | null {
  const m = /^\/(init|review|browser|learn|remember|tutor|plan|debug|verify|first-test)(?=\s|$)\s*/.exec(text);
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
    case 'first-test':
      return `${FIRST_TEST}\n\n${rest ? `The task: ${rest}` : '(No task given: ask what to build.)'}`;
    case 'tutor':
      return `${TUTOR}\n\n${rest ? `The user's request: ${rest}` : '(No topic given: propose topics from the code and ask which one.)'}`;
    case 'learn': // its name before 1.10, still in older chats
    case 'remember':
      return adds(REMEMBER);
    case 'verify':
      return `${VERIFY}\n\nWhat to verify: ${rest || 'the uncommitted changes'}`;
    case 'debug':
      return `${DEBUG}\n\n${rest ? `The bug: ${rest}` : '(No bug given: ask what goes wrong and how to make it happen.)'}`;
    default:
      return `${PLAN}\n\n${rest ? `The task: ${rest}` : '(No task given: ask what to plan.)'}`;
  }
}
