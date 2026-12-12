<a id="readme-top"></a>

<div align="center">
<img src="assets/logo.png" alt="Trev LLM" width="96" height="96">

<h1>Trev LLM</h1>

<p><strong>An AI study companion that runs on your own computer.</strong><br>
Ask your textbooks questions with citations, turn them into flashcards, quizzes, mind maps and spoken lessons,<br>
and hand multi-step study work to an agent, with local models or the cloud models you choose.</p>

<p>
<a href="#getting-started">Getting started</a> ·
<a href="#features">Features</a> ·
<a href="#usage">Usage</a> ·
<a href="README.vi.md">Tiếng Việt</a>
</p>

<p>
<img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-green">
<img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=nodedotjs&logoColor=white">
<img alt="React 19" src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black">
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white">
<img alt="pnpm" src="https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white">
<img alt="Tested on Windows 11" src="https://img.shields.io/badge/tested%20on-Windows%2011-0078D4">
</p>

</div>

<details>
<summary><strong>Table of contents</strong></summary>

- [About](#about)
- [Features](#features)
- [Built with](#built-with)
- [Getting started](#getting-started)
- [Usage](#usage)
  - [Connecting models](#connecting-models)
  - [Local models with llama.cpp](#local-models-with-llamacpp)
  - [Notebooks](#notebooks)
  - [Agent](#agent)
  - [Trevs (projects)](#trevs-projects)
  - [Pictures and voices](#pictures-and-voices)
  - [MCP, skills and /compact](#mcp-skills-and-compact)
- [Privacy](#privacy)
- [Project structure](#project-structure)
- [Roadmap](#roadmap)
- [Contributing](#contributing)
- [License](#license)
- [Acknowledgments](#acknowledgments)

</details>

## About

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/chat-dark.png">
  <img alt="A chat in Trev LLM" src="client/public/help-img/chat-light.png">
</picture>

**Trev LLM is a project that uses AI to help people study.** You bring the material: textbooks, lecture slides, course outlines, exercise sheets, scanned books. Trev LLM reads them and helps you learn from them:

- It answers questions **from your documents, with citations** to the page, so you can open the source and check.
- It makes **revision material** from them: study guides, flashcards, quizzes, mind maps, slides, infographics, **podcasts** read aloud as a lesson or a conversation, and **narrated videos**.
- It helps you **plan your study and follow the plan**, keeps a note of your mistakes, and can work through exercises with you.
- It can run **entirely on your computer** with local models, so your documents and questions never leave it.

It is a web app served from your own computer (a Node.js server and a React page), opened in its own window. It comes with no model of its own: you connect the models you want, from llama.cpp on your GPU to OpenAI, Gemini, Claude, OpenRouter or a gateway such as 9router.

> AI can be wrong. Use the citations to check what it says, especially before an exam.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Features

| | |
|---|---|
| 📚 **Notebooks** | NotebookLM-style study spaces: up to 300 sources (PDF, Word, PowerPoint, Excel, text, pictures), answers with page citations that are checked against the passages, search by keyword and by meaning, summaries of whole books, new sources found on the web or in academic databases |
| 🔎 **Scanned books** | Scanned PDFs are read with OCR on your computer (Tesseract), several pages at a time, at no token cost |
| 🧠 **Studio** | Study guide (with summary, key points, FAQ and tables), flashcards, quiz (with an Extend mode that writes new problems), mind map, infographic (11 styles, Concise to Detailed), slides (10 looks, Presenter or Detailed, full-screen Present, revise one slide), podcast, and a compare table and research report across sources |
| 🎬 **Videos** | Narrated explainer videos as MP4: slides in 10 looks with drawn pictures, one narrator, from Brief (~1 min) to Long (~9 min), each slide fading into the next; encoded on your computer by ffmpeg in seconds |
| 🎧 **Podcasts** | Six formats (deep dive, brief, critique, debate, talk show, lesson) by 1 to 4 voices, short to long, read aloud with free Edge voices or Gemini and OpenAI voices, with a waveform player and the script beside it |
| 🤖 **Agent** | Multi-step work in local multi-folder projects (read and edit files, run commands and dev servers in the background, read and browse the web, review every change as a diff, undo a run, a step or one file, work in a git worktree and commit, push or open a PR), on your notebooks (notes, study plans, Studio items) or inside the app, with approval levels, a live browser view, notebook citations you can click, subagents on the run's model or one you name, and **Ultracode** with parallel worker subagents |
| 🗂️ **Trevs** | Projects with their own instructions and source files, where the AI creates Word, Excel, PowerPoint, PDF, HTML slides and small web apps that keep versions, open beside the chat and are edited in place (rich text, cells, slides) or with the AI |
| 🧩 **Interactive answers** | Charts, calculators, checklists, timelines, comparisons, forms and level-based flashcard and quiz sets drawn right in the chat |
| 🖼️ **Pictures** | The AI draws and edits pictures in chats, Trevs and agent runs |
| 🔌 **Any model** | OpenAI-compatible, Anthropic-compatible (Messages API with prompt caching) and Google SDK (Gemini) providers; llama.cpp run by the app; Auto picks a model per message |
| 📝 **Notes** | A rich note editor in notebooks: slash menu, Markdown shortcuts, a selection toolbar, citation pills that open the passage, a Markdown source view and autosave |
| 🔒 **Privacy** | Every provider is labelled Local, Cloud or Paid, Local only mode refuses the cloud, an optional app lock, and a line under the chat box that says where each message goes |
| 💸 **Usage and guardrails** | Every model call with its tokens and cost, charted over time and split by model, provider, use or chat mode; prices you type right in the Models table; paid API keys get a daily token limit, agent limits, a large-prompt check and a loop guard |
| 🎨 **Look** | A calm graphite theme with one accent colour and the Geist font, light and dark, frosted side panels; your own palette, font and background picture or looping video; an optional animated banana cat mascot pet on the chat bar; **Lite mode** for slower computers |
| 🌐 **Two languages** | A built-in Help of 17 illustrated guides in Vietnamese and English |

## What's new in 1.6.2

- **Background subagents:** subagents now work in the background while the agent continues other work, and their reports arrive as messages before its next step. When nothing else is left, the agent waits cleanly (**Waiting for subagents…**) until one reports — or wakes right away if you send a message with **Ctrl + Enter**. **Stop this subagent** shows **Stopping…**, aborts pending approvals immediately, and lets the run keep going; background updates stay on their original round.
- **Mascot pet on the chat bar:** Trev the banana cat sits animated (8 fps) on top of the chat box with six states (idle, blink, thinking, working, happy, sleepy), reacting as you type, as the AI thinks, works or finishes, when idle, or when clicked; pauses in **Lite mode** and reduced motion, and toggles on or off from the **`+` menu** or **Settings → Appearance**.

## What's new in 1.6.1

- **Type while the agent works:** **Enter** queues a message (up to 5) that goes out once the run ends, with → to send it now, ✏ to edit and 🗑 to remove; **Ctrl + Enter** tells the agent at once, and your message shows right away until it reads it before its next step.
- **Several subagent models:** set more than one under **Models → Agent → Subagents** (**Add as another one**) and the agent picks one per job, a cheaper one for reading, a stronger one for hard changes.
- **Subagents you can follow:** the agent can give a subagent that reported a follow-up (it keeps all it read), close the ones it no longer needs, and you can stop one subagent without stopping the run. Each shows its own tokens, cost and how full its context is; long jobs fold.
- **Honest costs, live:** a run's cost prices each request at its own model (subagents at the subagent's, not the run model's), and the **Cost** tab and the Info panel count up while it works. Studio counts its pictures and videos too.
- **Notifications:** a system notification and a short tone when an agent run finishes, asks you something or waits for your OK while you are elsewhere, in the browser and the desktop app; turn either off in **Settings → Appearance**.
- **Fewer stops:** a daily token limit raised mid-run is honored at once; after "carry on" the subagents keep their tools; Gemini voices wait out a per-minute rate limit and retry.
- **Tidier screens:** the steps line says "Asked 3 subagents" instead of "Searched once", the strip over the chat box keeps two subagent tabs and puts the rest under **+N**, both side panels match over a background video, text in artifacts no longer gets a shadow, and Skills and MCP sit on a card.
- Fixes across chat, notebooks, Studio, the agent's browser, document search and Trevs.

## What's new in 1.6.0

- **Ten slide looks:** Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint and Chalk, in Studio slides, videos, the downloaded .pptx and the AI's PowerPoint files. Decks made with an old look open in the one closest to it.
- **New slide layouts:** besides cards, steps, quotes, big numbers, columns and tables, a slide can be an agenda, timeline, roadmap, cycle, stack, hub, tree, 2×2 matrix, bar chart, parts of a whole, bento, icon grid, before/after, Venn, quiz, one big figure, a full-bleed picture or a row of pictures. Code can have notes beside it that mark its lines; table cells show ✓ and ✗ marks. The AI picks the layout that fits each slide.
- **A real .pptx:** the downloaded deck draws the same looks and layouts with PowerPoint shapes you can edit (lines, arrows, rounded cards), with the slides' pictures.
- **Infographics in the same ten looks**, picked in Studio or by the AI and changed afterwards from the toolbar; older posters open in the closest one.
- **Smoother videos:** no click at the end of each spoken part, subtitles that follow the voice, and pictures that fill their place.
- **Subagents only when you ask:** an agent run uses subagents when your message asks for them (or names the **Subagent model**, "let DeepSeek code the client"), and any run with subagents may give one files to change, with the same locks and approval cards as Ultracode. **Models → Agent** has a picker each for **Planning** and **Subagents**.
- **A wider Trev artifact:** it takes 60% of the window and can be dragged wider or narrower; double-click puts it back.
- The chat box no longer shows the paid-API protection and daily quota banners.

## What's new in 1.5.1

- **Videos:** a new **Video** role (**Models → Video**) makes short clips with Gemini Omni (Google key) or a 9Router/xAI video model, 3 to 15 seconds, 360p to 4K, landscape or portrait, also from a picture. Ask in a chat, a Trev or an agent run; clips play under the answer, in the Trev's **Files** or in the folder. **⋯ → Test** makes a short one that is not kept.
- **Picture sizes:** Google pictures can be 1K, 2K, 4K or 8K (1K unless you ask), from the Test dropdown or in the chat.
- **Prices for pictures and videos:** a picture's own tokens are counted and priced apart (Nano Banana: about $30 per 1M); videos are priced per second for each resolution, with Google's Omni rates built in. **Usage** lists them under **Pictures** and **Videos**.
- **Cheaper agent runs:** every subagent runs on the **Subagent model** of **Models → Agent**, in Ultracode too, and changes files only when the agent asks it to, in a folder of its own. So a paid model can plan and check while a free one does the reading and the edits. A subagent's page shows the run's model as **Parent**, with its logo.
- **Every chat knows the app:** chats, Trevs and notebooks are told, like agent runs, that they run in Trev LLM and what its places are, and read its Help when you ask about Trev LLM by name. While you code, "this app" stays your own project.
- **Chat model list:** Nano Banana, Gemini Omni and Genie no longer show among chat models.
- **`pnpm dev`** keeps its own data in `server/data` unless **DATA_DIR** is set, so it does not open the installed app's data and its paid keys.

## What's new in 1.5.0

- **Trev files that keep versions:** a file the AI wrote gets a new version when it changes (up to 50), instead of a copy. It opens beside the chat (full screen with Ctrl + Shift + \\), where you go back through versions, restore one, **Undo** the last change and **Download** it as Word, PDF or Markdown.
- **Edit in place:** documents open in the rich note editor (tables you can sort, checklists, **/Image** pictures that go into Word and PDF), spreadsheets as cells with formulas computed, slides as slides to reorder, copy or remove. Saving keeps what you did not touch as it was written.
- **Edit with AI:** select part of a file and say what to change; the AI rewrites only that section (or one exact piece of HTML or code), and you watch its draft grow as it writes.
- **Templates:** **Add** in a Trev starts a document, Markdown slides, rich HTML slides, a spreadsheet or a dashboard.
- **Rich HTML slides (.deck.html):** click any element to select it, drag or nudge it with the arrow keys, and set its position, size, font, alignment, colours and opacity in a properties panel. **Present** (F) and speaker notes (N).
- **Pages as small apps:** an .html (or .jsx / .tsx) file runs in a sandbox with no network, with Chart.js, D3, Tailwind and React served by the app. A page can keep its own data, ask the AI (after asking you), and read an MCP tool, so a dashboard shows live numbers. **Fix with AI** sends a page's script errors to the chat.
- **Agent in a git worktree:** **Run settings → Worktree** runs each task on a branch of its own, in a worktree beside your checkout, which stays as it is. A **Git** tab shows the changes and lets you commit (with a drafted message), push, open a pull request, or squash into the base branch.
- **Agent browser on the web:** the agent can open and use pages of the web, each site asked for first (also under **Ask only for commands**). Pages are read as an outline with every clickable thing numbered where it is, `browser_find` finds words on a page, and a sign-in popup becomes a tab the agent goes on in. Local only mode keeps it on this computer.
- **The app's own Chromium:** slides, videos, screenshots and the agent's browser run in a Chromium kept in the data folder, never your installed Edge or Chrome. It is downloaded (about 200 MB) only when you agree, the first time a feature needs it, or from **Settings → Storage**.
- **Agent, also:**
  - It must pass the project's own checks (tests, build, typecheck, lint) before it says it is done, or its answer ends with **Not checked: …**.
  - **Go back to here** on a step puts the folder back as that step left it; the Files tab can undo one run alone, and its filter searches inside files.
  - **Task templates** in the message box's **+** menu, and **Export report (Markdown)** in the Cost tab.
  - **/verify** runs what changed the way it really runs and ends with PASS, FAIL or BLOCKED.
  - The **Plan first** switch is gone: **/plan** holds every change until you have seen the plan. The agent no longer asks "shall I start?".
  - Text you type with **Deny** reaches the model as the call's answer; `browser_inspect` reads a page's console and failed requests.
  - Commands and skill scripts no longer see environment variables named like keys, tokens or passwords.
- **MCP:** servers connect when the app starts, so the first chat no longer waits for them; a big server's tools are sent as names first, with their arguments read only when used.
- **Interactive answers** are drawn more often again, with practice problems after something you study.
- **Search** of chats and usage matches letters with or without accents.
- **Your own shortcuts:** in **Help → Keyboard shortcuts**, click the keys of a **Getting around** shortcut (search, new chat, Chat, Agent, sidebar) and press new ones; ↺ puts back the default.
- **`pnpm dev`** opens the page once the API listens, so a page left open no longer fills the console with proxy errors at start.

## What's new in 1.4.0

- **Check citations:** a button under a notebook answer has the model in the top bar read each sentence that cites **[n]** with the passages it cites, and lists the sentences they do not back, with why. The answer itself is left as it is.
- **Review the slides first:** slides and videos can stop once their text is written. Read and change the slides (and a video's narration) in Studio, then **Make it** draws the pictures and records the voice only for what you kept.
- **/guide** in a notebook chat: work through one exercise or question yourself, step by step, with hints from the sources.
- **Note history:** a note's older texts, kept before the agent changes it, are listed under **History** and can be restored.
- **Agent:**
  - **/debug** finds a bug from what the program does: a few guesses, log lines that test them, a run, and a fix only the logs prove, then the log lines removed.
  - A command still running after 2 minutes goes on in the background instead of being stopped, and the agent reads its output later.
  - Read-only Git commands (`git status`, `diff`, `log`, `show`, `blame`…) no longer ask for approval, unless the repository's config could run a program.
  - The risky-command check counts uncommitted changes and Git history as data, and knows a project's tests, builds and dev servers are normal work.
  - `browser_snapshot` reads a long page past its first 4,000 characters (`from`).
  - The agent finds sources for a notebook and adds web pages without a working folder.
  - Its prompt was tuned in a test with a real model: a question gets an answer and a fix only when asked, your uncommitted work and running programs are left alone, and a run counts as checked only after a build, run or test that passed.
- **Settings** and the **Manage** menu show the app's version.
- **OCR** reads pages in grey, so coloured text is no longer dropped.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/cite-check-dark.png">
  <img alt="Check citations under a notebook answer" src="client/public/help-img/cite-check-light.png" width="340">
</picture>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/outline-review-dark.png">
  <img alt="Reviewing the slides before the pictures are made" src="client/public/help-img/outline-review-light.png" width="460">
</picture>
</p>

## What's new in 1.3.0

1.3.0 also carries everything planned for 1.2.4, which was not released on its own (listed after the new items).

- **Find sources on the web:** a search box at the top of a notebook's **Sources** looks for **Web**, **News** or **Academic** sources. **Search** finds about ten in under a minute; **Deep research** plans, reads the pages and writes a report. Both run in the background, then **Discover sources** lets you tick what to import (a PDF as a file, a page as its text). **Add sources** suggests searches from your sources' names, and a notebook chat can find sources when you ask ("find more sources on…").
- **Academic search:** Semantic Scholar, arXiv, OpenAlex, Crossref and PubMed, merged so each paper shows once, with open PDFs found through Unpaywall. Papers are only read from their publisher or an open archive.
- **Web search engines:** **Manage → Tools → Web search** sets the engines that the Agent's `web_search` and a notebook's search try, for Web, News and Academic. They go in your order, the next one taking over when one is out of credit, refused, failing or at its daily limit. Add the search tool of an MCP server (Tavily, Exa, Brave…) as an engine.
- **Compare table** (Studio): one row per source, one column per question, every answer resting on a checked passage. A column's answers can be sorted into agree / may conflict / different conditions / only one source. Export to CSV or Markdown, or save as a note.
- **Research report** (Studio): an outline suggested from the sources for you to edit, then each section written from its passages with checked quotes. It is laid out as a document with contents, tables and figures, at **Standard**, **Detailed** or **Interactive** depth (charts, plus a mind map, quiz or flashcards where they help), and saved as a note.
- **Studio:** tiles grouped as Study, Present and Analyse; a type filter on what was made; Studio cards in chats and reports fold away.
- **MCP:** a curated catalog of over a hundred servers in groups (Search, Research & study, Browser, Apps, Design & web, On this computer…), with a logo each. A multi-choice group filter, a search of the official **MCP Registry**, and an add form that takes the command as one line.
- **Skills:** a grid split into On and Off, a **Create** menu (with the Agent, a form you fill in, a .zip or a folder) and a **⋯** menu per skill: Use now, Edit with the Agent, Edit manually, Download, Replace with a .zip, Available in, Turn off, Delete. The Agent edits one file of a skill at a time (`skill_write`).
- **Built-in skills:** **trev-search-lite** comes installed; **trev-brainstorming**, **trev-perspective** and **trev-prompt** wait under **Suggested** with a **+**.
- **Agent:** the browser view has an in-page Stop and shows the pointer; notebook tools add a source by its URL and no longer overwrite a note unless asked.

### Also in 1.3.0 (planned for 1.2.4)

- **Providers:** **Settings → Providers** is now a catalog in three groups (Cloud, Local, API Key Providers) with **All / Cloud / Local / Paid** tabs; click a card to connect it, or add any **OpenAI**, **Anthropic** or **Google Compatible** server. Each provider has its own page with **Connection**, **Models** and **Guardrails** tabs, and **Test All** checks every connection at once.
- **Guardrails for paid API keys:** a provider marked **Paid** is never picked by **Auto** or used for titles and summaries (**Manual pick only**), stops at a **daily token limit** (500,000 by default, with **Allow once**), gives agent runs their own step and token limits, asks before a prompt over 80,000 tokens, and halts a loop of fast requests or repeated errors. **Unrestricted** turns them off; **Reset defaults** brings them back.
- **Tools page:** **Manage → Tools** holds **Skills** and **MCP** in one place (`/tools/skills`, `/tools/mcp`).
- **Skills:** each skill has an **Availability** (Chat & Agent, Chat only or Agent only) and a **Manual only** switch that keeps it out of the prompt until you type `/name`; both can be set in the skill's page or in its front matter (`scope`, `manual`).
- **Context panel:** the breakdown is grouped into **System & built-in**, **Custom & extensions** (with **Memory files**, skills and each MCP server) and **Conversation**; rows open to show each tool, skill and file with its tokens. The bar marks the auto-compact point (90%), and notebook chats show what Studio spent while the chat was open.
- **Notes:** a rich editor with a slash menu, Markdown shortcuts, a selection toolbar, citation pills, a Source/Draft toggle and autosave.
- **Studio:** each item shows what it cost, and its **⋮** menu can stop it while it is being made.
- **Look:** frosted side panels, and **Lite mode** (Settings → Appearance) that turns off blur and animations on slower computers.
- **Fixes:** a security and reliability audit of the server and the client (chat streaming, the SSE reader, quizzes, memory leaks), and a test suite that runs isolated with honest assertions.

## What's new in 1.2.3

- **Agent page:** laid out like a new chat, with the message box at the bottom. A **Where it works** card lists your latest projects and **Conversation (No project)**, with **New project**, **Notebooks**, a Trev to read and **Settings** at its foot; a **Study** card holds the study jobs. **Run settings** gathers Plan first, Limits and the new **Progress notes**; Approval is picked in the message box and the project on the strip above it.
- **Subagents:** they run on the run's own model (one effort level lower for readers, the same for workers) unless you name another in your task, from any provider you may use.
- **Citations:** agent answers about notebooks cite passages with **[n]** that open the source. What the AI reads itself is cited per PDF page, or per part of other sources. A citation that barely matches the passage it points to shows as an amber **[n]?**, with a closer passage suggested.
- **Models:** two views, **Chat models** and **Roles** (a card per job: Embedding, Reranker, Image, Voice, Title, Decision, Agent Plan and Subagent). Every role uses the same table as chat models with a **⋯** menu, prices are typed in a popover from the **Price** column (per picture for image models), and the context column shows the model's whole limit.
- **Usage:** compact totals with sparklines, a stacked area chart split by token type, model, provider or use, tokens / requests / cost for every chart, chat replies grouped by mode (Agent, Notebook, Trev, Ordinary), and models grouped across providers.
- **Skills:** drop a `.zip` or a skill folder onto the Skills page to install it; notebooks take dropped folders too.
- **MCP:** HTTP servers that need a sign-in, such as Notion's `https://mcp.notion.com/mcp`, show **Sign in** on their card and the app keeps the sign-in. Each server's tools can be switched on or off one by one (or **All on** / **All off**); tools that are off are not sent to the AI, so a big server no longer fills the context.
- **Desktop:** the bundled server shows as `trev-llm-server.exe` in Task Manager, and the app's icon is on its file pickers.

## What's new in 1.2.2

- **Decision model:** a new **Models → Decision** tab for a System One model such as Jev, from 9Router, TypeSafe, OpenRouter, Ollama, Vercel or Google's own decision API. With one, **Auto** picks the model and, with **Auto** effort, the reasoning level for each message; notebooks search again when the passages found miss the question; the agent asks once more before a command it rates risky; and the chat box asks before a key or password goes to a cloud model.
- **Agent:** **command_wait** lets a run wait for a long command (a build, a test run) and go on by itself when it ends; screenshots can zoom into a part; helpers keep what they read.
- **Look:** a looping video as the background; text, fields and Ultracode stay readable over a bright picture; changing the picture or video takes effect at once, and big pictures fit. Side panel tabs that do not fit go into its menu.

## What's new in 1.2.1

- **Trevs:** a redesigned Trev page (Local only, sources and Instructions as pills at the top, chats and one file tree side by side, **Run as agent**) and a side panel in Trev chats laid out like the agent's, with Files that open right in the panel, Info and Instructions edited in place; the bar above Trev chats is gone.
- **Leaner context:** chats list each skill by the start of its description under a short prompt (agent runs still get them whole), and the context meter shows the tools' share in a **Tools** row.
- **Progress:** while the model writes a long tool call, the chat shows which file it is writing and how far it has got, instead of looking stuck.
- **Fewer agent tools on every step:** `app_overview` and `app_help` come only when a task is about the app (or the run has no folder), `skill_create` only when it mentions skills; `nb_read` now also reads a chat, a long source's map and a Studio item (in place of `nb_chat`, `nb_outline` and `nb_studio_read`); `browser_open` resizes the open page (in place of `browser_resize`) and `browser_batch` scrolls (in place of `browser_scroll`); picture tools are left out for models that cannot see; `app_set_icon` and `old_result` are gone.

## What's new in 1.2.0

- **Studio:** narrated videos (MP4), 5 more slide looks and 4 more poster styles, the style changed after making, Presenter or Detailed slides, full-screen Present, Revise one slide with Undo, Brief videos, slides fading into each other, infographic detail levels, and Quizzes with multi-select, fill-in-the-blank (cloze), matching and retry of wrong/skipped questions.
- **Notebooks:** **/tutor**, a Socratic tutor on your sources; notebook chats never use MCP or skills you did not call.
- **Agent:** multi-folder local Agent Projects (create and edit via dialog), a redesigned run panel, a live browser view you can use, effort up to Max and **Ultracode** with scoped parallel **worker subagents** (file edits & commands under approval gating), global Plan/Subagent model config under **Models → Agent**, skill chips and `skill_create`.
- **Models UI:** unified searchable model dropdown (with icons, starred models first, and custom entry) across both Chat and all Models tabs.

## Built with

- **Client:** [React 19](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS v4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) (Radix), [TanStack Query](https://tanstack.com/query), [zustand](https://zustand.docs.pmnd.rs), the [Geist](https://vercel.com/font) font
- **Server:** [Node.js 24](https://nodejs.org) with its built-in SQLite (`node:sqlite`, FTS5 for search), [Express 5](https://expressjs.com), [zod](https://zod.dev)
- **Models:** the [OpenAI SDK](https://github.com/openai/openai-node), the [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript), the [Google Gen AI SDK](https://github.com/googleapis/js-genai), [llama.cpp](https://github.com/ggml-org/llama.cpp), the [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- **Documents:** [unpdf](https://github.com/unjs/unpdf) (PDF.js), [Tesseract.js](https://tesseract.projectnaptha.com), [docx](https://docx.js.org), [PptxGenJS](https://gitbrent.github.io/PptxGenJS), [PDFKit](https://pdfkit.org)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Getting started

### Prerequisites

- **Node.js 24** or later (the server uses the built-in `node:sqlite`)
- **pnpm** (`npm install -g pnpm`, or `corepack enable`)
- At least one model:
  - an API key from OpenAI, Google (AI Studio), Anthropic or OpenRouter, or
  - 9router running on port 20128, or
  - llama.cpp and a `.gguf` model for local use (see [below](#local-models-with-llamacpp))

### Install and run

```bash
pnpm install
pnpm dev
```

Open http://localhost:7331. The API listens on `127.0.0.1:7332` (change it with `API_PORT`).

### Everyday use

Double-click **`Trev LLM.bat`**, or run `pnpm app`. It rebuilds the page when its code changed (about 10 seconds), starts the server on the same address http://localhost:7331 (so the browser keeps your settings and profile), and opens the app in its own Edge window. If the app is already running it only opens the window. Closing the console window stops the app. Do not run it at the same time as `pnpm dev`, as they use the same port. When another program holds 7331, it moves to a free port and keeps it (`appPort` in `%APPDATA%\trev-llm\config.json`); the desktop app does the same from 7333.

For a Desktop icon: right-click `Trev LLM.bat` → Send to → Desktop (create shortcut).

### Desktop app (installer)

`pnpm desktop` builds a Windows installer (Tauri, NSIS) in `desktop/src-tauri/target/release/bundle/nsis/`. It needs Rust (`rustup`) besides Node. The installer carries Node, the server and the built page, and installs for the current user without admin rights. On its first start the app asks where to keep your data and llama.cpp, then runs on http://localhost:7333, so it can run beside `pnpm dev` and `pnpm app`. To run models on the computer, put a llama.cpp build in the llama folder's `bin\<any name>\`. Making videos needs ffmpeg on PATH, as in the other ways of running the app.

### First steps

1. **Settings → Providers**, click a provider's card (or **Add OpenAI / Anthropic / Google Compatible** for any other server), paste the API key, then **Test connection**. Mark a key you pay for as **Paid** to get its [guardrails](#connecting-models).
2. Pick the provider in the strip above the chat box and the model at the bottom of the chat box, or leave **Auto** on.
3. Open **Notebooks**, create one, and drop in your course material.

The in-app **Help** (sidebar, `/help`) walks through everything with screenshots, in Vietnamese and English.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Usage

### Connecting models

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/providers-dark.png">
  <img alt="The provider catalog" src="client/public/help-img/providers-light.png" width="640">
</picture>

**Settings → Providers** is a catalog in three groups: **Cloud Providers**, **Local Providers** and **API Key Providers**, with **All / Cloud / Local / Paid** tabs. Click a card such as **OpenAI**, **Google Gemini**, **Anthropic Claude** or **OpenRouter** to fill in the address and type, then paste the API key (a link to get one is right under the box). **Add OpenAI / Anthropic / Google Compatible** connects any other server. Each provider opens on its own page with **Connection**, **Models** and **Guardrails** tabs; **Test All** checks every connection at once.

Every provider has a **Category**: **Local** (on this computer), **Cloud** or **Paid** (a key billed per token).

The **Type** is the API the provider speaks:

| Type | For | Notes |
|---|---|---|
| **OpenAI-compatible** | OpenAI, OpenRouter, 9router, Ollama, most servers | `max_tokens` is sent as `max_completion_tokens` to OpenAI |
| **Anthropic-compatible** | Claude, and services speaking the Messages API | Prompt caching, visible thinking and effort levels; no `temperature`/`top_p` (newer Claude models refuse them) |
| **Google SDK (Gemini)** | Gemini with a Google AI Studio key | Google's own API through `@google/genai`: chat with tools (thought signatures kept), embeddings, pictures (Gemini and Imagen) and voices |

- Model lists leave out what cannot chat (embeddings, speech, pictures, video).
- The **Context** box in a chat shows tokens used against the model's limit (OpenAI does not publish its limits, so there it shows tokens used only), split into **System & built-in**, **Custom & extensions** (memory files, skills, each MCP server) and **Conversation**; rows open to show each tool or file. Past 90% the chat compacts itself.
- **Prices:** click the **Price** cell of a model on the Models page and type USD per 1M tokens (input, cached, output), or a price per picture for image models. With a price, every answer shows what it cost, and the Usage page adds it up.
- Keys are stored on this computer (`server/data/app.db`, not encrypted) and never sent back to the browser.

**Guardrails for Paid keys** (the provider's **Guardrails** tab, on by default):

| Guardrail | Default | What it does |
|---|---|---|
| **Manual pick only** | on | **Auto** never picks the key; chat titles, source summaries and search rewrites don't run on it |
| **Daily token limit** | 500,000 | Uncached input + output per day; warns at 80%, stops at 100% with **Allow once** |
| **Default Agent limits** | 25 steps, 300,000 tokens | Applied when an agent run starts on the key |
| **Large prompt confirmation** | 80,000 tokens | Asks before sending a bigger prompt |
| **Loop & burst guard** | 12 requests/min, 4 errors | Stops runaway loops |

**Unrestricted mode** turns them all off for one key; **Reset defaults** brings them back.

The **Models** page has two views. **Chat models** lists one provider's chat models (star, context, price, test, and a **⋯** menu to chat, test, tune, hide or remove). **Roles** shows a card for each other job and the model set for it: **Embedding** and **Reranker** (search by meaning in notebooks), **Image** (drawing), **Voice** (podcasts and videos), **Title** (naming chats), **Decision** (a System One model for Auto, notebook retries, risky commands and secret checks) and **Agent** (**Plan** defaults to the run's model; **Subagent** is flexible). Each role opens on the same table as chat models and can use a **sub provider** (**Add a sub provider…**): an address, a key and an API type (OpenAI-compatible or Google SDK) of their own. Anthropic has no embedding, picture or voice API.

### Local models with llama.cpp

1. Install llama.cpp: `winget install ggml.llamacpp` (the app finds `llama-server` by itself).
2. **Models** → provider **llama.cpp** → **Add folder…** to pick the folder of your `.gguf` files in Explorer, choose the GPU, save.
3. The app starts `llama-server` in router mode when needed (listening on 127.0.0.1 only, with a random API key) and stops it with the app. A model loads when you chat or press **Load**, with a progress percentage.
4. Each model's **Load settings** (context, GPU offload, batch, Flash Attention, KV cache, mmap/mlock, thinking budget) are saved in `server/data/llama/models.ini`.
5. **NVIDIA GPU:** the CUDA build reads prompts noticeably faster than Vulkan or CPU. Download `llama-<version>-bin-win-cuda-13.4-x64.zip` and `cudart-llama-bin-win-cuda-13.4-x64.zip` from the [llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases), unzip both into one folder, then pick its `llama-server.exe` with **Browse…** and choose GPU `CUDA0`. Only a recent NVIDIA driver is needed, not the CUDA Toolkit.

### Notebooks

A notebook holds **sources** (up to 300, notes included) and the chats about them, apart from Trevs.

- **Retrieval:** each question sends only the passages that match it (BM25 without accents, plus embeddings when on, with page numbers), far fewer tokens than whole documents. The AI searches further with `source_search` and reads with `source_read`. With **Search first** on, no passages are sent and the AI searches by itself.
- **Citations:** every point from a source carries **[n]**, which opens the passage (and the PDF at its page). Numbers that match no passage are struck through; an amber **[n]?** marks a citation that barely matches its passage, with a closer one suggested. **Check citations** under an answer has a model read each cited sentence with its passages and lists the ones they do not back.
- **Scanned PDFs** are read with OCR on your computer, up to 8 pages at once: about 0.4 to 0.5 s a page on a 16-thread CPU.
- **Notes:** **Create note** opens a rich editor: `/` for blocks, Markdown shortcuts (`#`, `-`, `>`), a toolbar on selected text, **[n]** citations as pills that open the passage, **Source** for the raw Markdown, and autosave. Chats read a ticked note like a source. **History** lists a note's older texts (kept before the agent changes it) to restore.
- **Prepare summaries** summarises each large source once, for the **Overview** mode and for Studio.
- **/tutor** at the start of a notebook chat teaches a topic from the sources one question at a time: a short diagnostic, a live skill map and a final test. **/guide** helps you work through one exercise yourself, step by step, with hints.
- **Studio** makes study guides, flashcards, quizzes, mind maps, infographics, slides, videos and podcasts. Ask in the chat ("make 20 flashcards on chapter 2") and the AI starts it with `studio_create`; it shows in the chat and in the Studio column. Each item shows what it cost, and its **⋮** menu stops one being made.
- **Slides:** 10 looks (Classic, Whiteboard, Neon, Editorial, Pop, Chalkboard, Blueprint, Notebook, Minimal, Glass), a **Format** (Presenter: few words, the explanation in the notes; Detailed: full sentences to read alone), pictures drawn by the **Image** model. Change the look afterwards at no token cost, **Present** full screen (F), or **Revise slide** to rewrite only the slide on screen, with **Undo**. Download PDF, PNG pictures or a .zip of them. **Review the slides first** (slides and video) stops once the text is written, for you to change it before the pictures and voice are made.
- **Infographic:** one long poster of numbers, charts and ideas, drawn by the app (its text is always spelled right, maths as plain text), in 11 styles and three detail levels; quotes that could not be checked carry an amber **!**. Download SVG or PNG with the font inside.
- **Video:** the slides with one narrator reading each slide's notes, from Brief (~1 min, 4 to 5 slides) to Long (8 to 9 min); each slide fades into the next and it ends on the logo scene. The MP4 is made by ffmpeg on your computer.
- **Podcast:** six formats (deep dive, brief, critique, debate, talk show, lesson) by 1 to 4 voices, short, medium or long. The script is written first, then each line is read with the **Voice** model. The player has a waveform, speed, volume, and the script with the current line lit up. The audio is kept in `server/data/studio-audio/`.
- **Find sources:** the box at the top of **Sources** searches the web, news or academic databases (**Search**, about ten sources in under a minute, or **Deep research** with a report); tick what to import in **Discover sources**.
- **Compare table** and **Research report** (Studio, **Analyse**): one row per source and one column per question, or a report written section by section from an outline you edit, each answer resting on a checked passage.
- Deleting a source or a notebook never deletes a file that a Trev, a chat or another notebook still uses.

### Agent

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/agent-dark.png">
  <img alt="The Agent page in Trev LLM" src="client/public/help-img/agent-light.png" width="640">
</picture>

The **Agent** in the sidebar takes a multi-step task:

- in a **local project** (one or more local folders on your computer, made with **New project** on the **Where it works** card): read and edit files, run commands, and undo the whole run;
- on your **notebooks** (the **Notebooks** switch lets it change them): read sources, write notes and study plans, tick sources, make Studio items including podcasts with all their options, citing passages with **[n]**;
- or **inside the app** (**Conversation (No project)**).

The page looks like a new chat: the message box at the bottom (with **Approval** in it and the project on the strip above), the **Where it works** card and a **Study** card with three study jobs. **Settings** on the card opens **Run settings**: Limits, Progress notes and Worktree.

**Approval** asks before every change, only before commands and Studio items, or never; read-only Git commands (`git status`, `diff`, `log`…) never ask. **/plan**, **/review**, **/debug**, **/browser**, **/init** and **/learn** in the message box start common jobs. **Limits** on steps, tokens and money are off unless you set them. The **Plan** model (step 1 and recovery after a failed call) is set under **Models → Roles → Agent**; subagents run on the **Subagent** model(s) of **Models → Agent** (the agent picks one per job when you set several), else on the run's model, one effort level lower for readers, or on a model you name in the task, from any provider you may use. **Effort** goes from Low to **Max** for agent runs; **Ultracode** gives the model its highest thinking, twice your step and token limits, spawns scoped parallel **worker subagents** (`mode: "write"`) with per-file locks under the same approval gating, and tells it to verify everything.

- **Messages while it works:** **Enter** queues a message for after the run (up to 5); **Ctrl + Enter** tells the agent now, and it reads it before its next step.
- **Notifications:** when a run finishes, asks you or waits for your OK while you are elsewhere (**Settings → Appearance** turns them off).
- **Background commands:** a dev server or a watcher starts with `background: true`, and any command still running after 2 minutes moves to the background; the agent reads its new output (`command_output`), screenshots the page, and stops it (`command_stop`). Up to 5 per folder; they stop with **Stop** or when the app closes.
- **Clicking through a page:** `browser_open` opens a local page (a dev server, or an .html file of the folder) in a headless browser and returns its text with a number on every button, link and field; `browser_click`, `browser_type`, `browser_press` (keys, held or combined), `browser_drag` (the mouse) and `browser_batch` (several steps, scrolling included, in one call) act on it, and `browser_open` with a device or size and no address tries the open page at another window size, so models without vision can use it; `browser_snapshot` with `look` shows the page as a picture to one that can see. A browser view beside the chat shows the page live, with the agent's pointer moving, scrolling and typing on it. Clicks and typing ask first, except under **Never ask**. Pages of the web open too, each site asked for first; a link to a site not asked for is stopped, and Local only mode keeps the browser on this computer.
- **Worktree and Git:** with **Worktree** on in Run settings, a run in a Git repository works on a branch of its own in a worktree under the app's data, so your checkout is untouched. The **Git** tab commits, pushes, opens a pull request (`gh`, or GitHub's page) or squashes into the base branch; the agent itself always asks before a push, `gh pr` or a history-changing command.
- **Web:** `web_search` (the engines of **Manage → Tools → Web search** in your order: DuckDuckGo with no key, MCP search tools such as Tavily or Exa, academic databases) and `web_fetch` (HTML, text, JSON, PDF). Each search and each new domain asks first, except under **Never ask**; Local only mode removes both tools.
- **Documents:** `ws_read` reads the text of PDF, Word, PowerPoint and Excel files in the folder; `ws_search` can return lines around each hit.
- **Review and Undo:** before each run the folder is snapshotted with Git in the app's own repository (your `.git` is untouched). The run's **Files** tab lists every file changed since a run (U/M/D, lines added and removed), opens a diff of each, shows the folder tree, and undoes a run or a single file. Deleting a message can put the folder back as it was before it; files you edited yourself are kept.
- **AGENTS.md** (or `AGENT.md`, `CLAUDE.md`) at the folder's root holds its rules, and the agent adds to it when you say "remember…".

### Trevs (projects)

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="client/public/help-img/project-dark.png">
  <img alt="A Trev with its sources" src="client/public/help-img/project-light.png" width="640">
</picture>

A **Trev** (a project) has **instructions** and **sources**: single files or whole folders (PDF, Word, Excel, PowerPoint, text, Markdown, CSV, code, LaTeX, pictures; up to 1000 files and 200 MB).

- Files that fit half the model's context (up to about 100k tokens) are sent whole; otherwise the model sees the list and opens files with `project_search`, `project_read` and `project_list`.
- The AI writes text, code, **Word, Excel, PowerPoint and PDF** files, HTML slides and pages. For Office files it only writes Markdown and the app builds the file, so Vietnamese text always keeps its accents. It never changes your files: an edit is a corrected copy beside the original. A file it wrote gets a new version instead (up to 50), and can be edited in place, section by section, or by selecting a part and using **Edit with AI**.
- **Add** starts a file from a template (document, Markdown slides, HTML slides, spreadsheet, dashboard). Pages run in a sandbox with no network; they can keep data, ask the AI after asking you, and read an MCP tool.
- Downloads are always attachments, and downloading a script the AI wrote asks first. Read such code before you run it.

### Pictures and voices

- **Pictures:** in ordinary chats, Trevs and agent runs, the AI draws or edits pictures with `image_create`, using the **Image** model (Models → Roles; 9router `/v1/images/generations`, Gemini, Imagen, OpenAI). Notebooks have no picture tool.
- **Voices:** only notebooks speak, for podcasts. 9router's **edge-tts** is free and has Vietnamese voices (Hoài My, Nam Minh); Gemini's TTS models have 30 voices.

### MCP, skills and /compact

All three live under **Manage → Tools** (`/tools/skills`, `/tools/mcp`, `/tools/search`).

- **MCP:** a catalog of servers in groups (add one with its key, or sign in), a search of the official MCP Registry, or your own: stdio servers (a command such as `npx -y @modelcontextprotocol/server-filesystem <folder>`) or HTTP servers (URL and headers, or OAuth **Sign in** for servers such as Notion). A Claude Desktop `mcpServers` JSON can be pasted in.
- **Skills:** folders with a `SKILL.md` (front matter `name`, `description`) and optional `scripts/`, `references/`, `assets/`, added as a `.zip` or a folder (picked, or dropped onto the Skills tab). Type `/skill-name` anywhere in a message to use one. Each skill's **Availability** is Chat & Agent, Chat only or Agent only (front matter `scope`; skills with `scripts/` default to Agent only), and **Manual only** (`manual: true`) keeps it out of the prompt until you call it. Only the Agent runs skill scripts. **Create** makes one with the Agent or a form; each skill's **⋯** menu edits, downloads, replaces or deletes it. The Agent can make a skill for you (`skill_create`), writing `SKILL.md` and any scripts and testing them with `skill_run`, and edit one file at a time (`skill_write`). **trev-search-lite** comes installed; three more built-in skills wait under **Suggested**.
- **Web search:** the engines `web_search` tries, per kind (Web, News, Academic), in order, each with a daily limit; MCP search tools are added here as engines.
- Every MCP tool call and script run asks first (Allow / Always allow / Deny).
- **/compact** summarises a long chat so the next messages send far fewer tokens.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Privacy

- Every provider is labelled **Local** (runs on this computer, data stays here), **Cloud** (sent over the internet) or **Paid** (cloud, billed per token, with guardrails). 9router counts as cloud, since it forwards to online models.
- A line under the chat box always says where the message goes. Sending files to a cloud model asks first.
- **Local only**, for one Trev or the whole app, makes the server refuse every cloud provider.
- Your name and bio go to local models only, unless you allow them for cloud models too.
- **App lock** (optional): a password before the app and its API open. Forgot it? Run `pnpm --dir server reset-lock`. The lock does not encrypt data on disk; use BitLocker or Device encryption for that.
- Deleted chats, messages and Trevs take their unused files with them, and SQLite overwrites the freed space (`secure_delete`).

## Project structure

```text
.
├── client/                 React page (Vite); imports use @/… for client/src/
│   └── src/
│       ├── api/            calls to the server, TanStack queries
│       ├── components/     chat, notebooks, agent, projects, models, help, ui-intelligent, ui (shadcn) …
│       ├── pages/          one page per route (router.tsx joins them)
│       ├── state/          zustand stores
│       └── lib/            pure functions, with tests
├── server/                 Express 5 + node:sqlite; data in server/data/
│   └── src/
│       ├── chat/           answers (generate, stream, history), notebooks, Studio, pictures, voices, Office and PDF files
│       ├── models/         providers, Auto, llama.cpp, Anthropic and Gemini adapters, custom endpoints
│       ├── rag/            passages and search (BM25, embeddings, rerank), OCR, pictures in documents
│       ├── agent/          agent tools for folders, notebooks and the app; snapshots for Undo
│       ├── tools/          MCP and skills
│       ├── routes/         Express routers
│       └── core/           database, HTTP errors, background jobs, network
├── desktop/                the Tauri desktop app: first-start setup page, Rust shell, staging for the installer
├── scripts/                pnpm dev and pnpm app launchers
└── Trev LLM.bat            everyday launcher
```

Tests live in `server/tests/` and `client/tests/`, mirroring `src/`.

| Command | What it does |
|---|---|
| `pnpm dev` | Runs the server and the page with hot reload |
| `pnpm app` | Builds if needed and opens the app in its own window |
| `pnpm desktop` | Builds the Windows installer (needs Rust) |
| `pnpm test` | Runs the server and client tests |
| `pnpm build` | Type-checks the server, builds the client |
| `pnpm --filter server rag-eval data/rag-eval/<set>.json [--show]` | Scores a notebook's passage search on a set of questions with known answers |

Kept off git: `server/data/` (the app's data, API keys included: never commit it), and local notes in `.agent/`, `.claude/` and `docs/`.

## Roadmap

- [x] Notebooks with citations, OCR, summaries and Studio
- [x] Podcasts with voices
- [x] Agent on folders, notebooks and the app
- [x] Native Claude and Gemini APIs
- [x] Narrated video lessons exported to MP4
- [ ] Re-reading hard OCR pages with a vision model
- [ ] Faster OCR (native Tesseract or GPU)
- [x] A desktop app with an installer (Tauri)

## Contributing

Contributions are welcome.

1. Fork the repository and create a branch (`git checkout -b feature/your-idea`).
2. Use **pnpm**, keep each file's line endings (the repository mixes CRLF and LF), and add a small test for new logic.
3. Make sure `pnpm test` and `pnpm build` pass.
4. Open a pull request that says what changed and how you checked it.

## License

Distributed under the MIT License. See [`LICENSE`](LICENSE).

Model logos come from [LobeHub Icons](https://github.com/lobehub/lobe-icons) (MIT); each logo is its company's trademark.

## Acknowledgments

- [llama.cpp](https://github.com/ggml-org/llama.cpp), for running models on a home GPU
- 9router, one address for many models
- [Google NotebookLM](https://notebooklm.google), the idea behind notebooks and Studio
- [Tesseract.js](https://tesseract.projectnaptha.com) and [PDF.js](https://mozilla.github.io/pdf.js)
- [shadcn/ui](https://ui.shadcn.com) and [LobeHub Icons](https://github.com/lobehub/lobe-icons)
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template), the layout of this README

<p align="right">(<a href="#readme-top">back to top</a>)</p>
