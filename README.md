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

> **Built with AI assistance:** This project is designed and maintained with heavy coding assistance from **Claude** and **Gemini**.

> AI can be wrong. Use the citations to check what it says, especially before an exam.

### Why it started

Trev LLM started from a simple personal need: having a local-first **Chat & Notebooks** workspace where I could upload textbooks, slides, and scanned PDFs, get verifiable page-cited answers, and study with custom revision tools without relying strictly on external web apps. As I used it daily for coursework and side projects, **Trevs** (structured project spaces with Office/slide exports) and **Agent** (multi-step folder and notebook automation) grew organically around that core.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

## Features

| | |
|---|---|
| 📚 **Notebooks** | Gemini Notebook-style study spaces: up to 300 sources (PDF, Word, PowerPoint, Excel, text, pictures), answers with page citations that are checked against the passages, search by keyword and by meaning, summaries of whole books, new sources found on the web or in academic databases |
| 🔎 **Scanned books & slides** | Scanned PDFs are read locally with native Tesseract OCR at zero token cost, with an optional **Vision OCR** role for hard pages/handwriting and `source_clip` rendering for vector slides & flowcharts |
| 🧠 **Studio** | Study guide (with summary, key points, FAQ and tables), flashcards, quiz (with an Extend mode that writes new problems), mind map, infographic (11 styles, Concise to Detailed), slides (10 looks, Presenter or Detailed, full-screen Present, revise one slide), podcast, and a compare table and research report across sources |
| 🎬 **Videos** | Narrated explainer videos as MP4: slides in 10 looks with drawn pictures, one narrator, from Brief (~1 min) to Long (~9 min), each slide fading into the next; encoded on your computer by ffmpeg in seconds |
| 🎧 **Podcasts** | Six formats (deep dive, brief, critique, debate, talk show, lesson) by 1 to 4 voices, short to long, read aloud with free Edge voices or Gemini and OpenAI voices, with a waveform player and the script beside it |
| 🤖 **Agent** | Multi-step work in local multi-folder projects (read, atomically multi-edit, delete, move files; run commands and dev servers in the background with persistent `bg<N>` IDs; use a built-in interactive terminal tab; smoke-test desktop apps; read and browse the web; review diffs and undo a run, a step or one file; commit, push or open a PR from either a git worktree or a normal git repo; run `.trev/hooks.json` project hooks with SHA-256 trust), on your notebooks or inside the app, with 2-phase **Plan → Execute** (`Agent · Plan`), approval levels, SQLite-persisted subagent follow-ups, and **Ultracode** with parallel workers |
| 🗂️ **Trevs** | Projects with their own instructions and source files, where the AI creates Word, Excel, PowerPoint, PDF, HTML slides and small web apps that keep versions, open beside the chat and are edited in place (rich text, cells, slides) or with the AI |
| 🧩 **Interactive answers** | Charts, calculators, checklists, timelines, comparisons, forms and level-based flashcard and quiz sets drawn right in the chat |
| 🖼️ **Pictures** | The AI draws and edits pictures in chats, Trevs and agent runs |
| 🔌 **Any model** | OpenAI-compatible, Anthropic-compatible (Messages API with prompt caching) and Google SDK (Gemini) providers; llama.cpp run by the app; Auto picks a model per message |
| 📝 **Notes** | A rich note editor in notebooks: slash menu, Markdown shortcuts, a selection toolbar, citation pills that open the passage, a Markdown source view and autosave |
| 🔒 **Privacy** | Every provider is labelled Local, Cloud or Paid, **Local only mode** refuses the cloud, local chats keep helper calls (`Title`, `Decision`, commit drafting, rerank) off cloud models, plus an optional app lock and a line under the chat box that says where each message goes |
| 💸 **Usage and guardrails** | Every model call with its tokens, prompt-cache hit rate, estimated savings and cost, charted over time and split by model, provider, use or chat mode; a live cache warmth indicator on runs and subagents; prices you type right in the Models table; paid API keys get a daily token limit, agent limits, a large-prompt check and a loop guard |
| 🎨 **Look** | A calm graphite theme with one accent colour and the Geist font, light and dark, frosted side panels; your own palette, font and background picture or looping video; an optional animated banana cat mascot pet on the chat bar; **Lite mode** for slower computers |
| 🌐 **Two languages** | A built-in Help of 17 illustrated guides in Vietnamese and English |

## What's new in 1.8.0

- **2-phase Plan → Execute & same-model bypass (Agent):** splits planning (`Agent · Plan`) from execution (`execute_plan` / `enter_plan_mode`) while running straight in one pass when **Agent · Plan** uses the same model as the chat, keeping tool definitions prefix-cached.
- **File operations, normal-repo Git tab & project hooks (Agent):** adds atomic multi-edit (`ws_edit.edits`), `ws_delete`, `ws_move`, the **Git** tab (`GitTab`) on normal git repositories (not only worktrees), and `.trev/hooks.json` (`PreToolUse`, `PostToolUse`, `PreFinish`) gated by SHA-256 workspace trust prompts.
- **SQLite state persistence & Storage cleanup:** persists subagent follow-up sessions (`subagent_sessions`), web research jobs (`web_research_jobs`), and monotonic `bg<N>` job IDs across restarts, with optional checkboxes in **Settings → Storage** to inspect sizes and clean them up anytime (never storing API keys in SQLite).
- **Local-chat helper privacy guard:** automatically skips cloud **Decision**, **Title**, Git commit drafting, search rerank, and `Agent · Plan` / `Subagents` cloud defaults whenever a conversation runs on a local model, keeping local project data on-device unless a local helper is picked.
- **Vision OCR, native Tesseract & slide `source_clip`:** adds the **Vision OCR** role in **Manage → Models** for poorly scanned PDFs/images, native Tesseract support without extra wrappers, and clean cropped slide/diagram rendering (`source_clip`) directly in chat.
- **Auto-compact control, search & gateway fixes:** adds a configurable auto-compact threshold (10%–90%), blocks agent search from wandering into `node_modules`, adds `providerCapabilities` and `tool_choice: "auto"` fallback for strict OpenAI gateways, and improves Studio cost estimates.

## Built with

- **Client:** [React 19](https://react.dev), [Vite](https://vite.dev), [Tailwind CSS v4](https://tailwindcss.com), [shadcn/ui](https://ui.shadcn.com) (Radix), [TanStack Query](https://tanstack.com/query), [zustand](https://zustand.docs.pmnd.rs), [TipTap](https://tiptap.dev), [xterm.js](https://xtermjs.org), [Shiki](https://shiki.style), [KaTeX](https://katex.org), [AntV Infographic](https://github.com/antvis/Infographic), the [Geist](https://vercel.com/font) font
- **Server:** [Node.js 24](https://nodejs.org) with its built-in SQLite (`node:sqlite`, FTS5 for search), [Express 5](https://expressjs.com), [zod](https://zod.dev), `@lydell/node-pty`, [Puppeteer](https://pptr.dev) (`puppeteer-core`), [Chart.js](https://www.chartjs.org), [D3](https://d3js.org)
- **Models:** the [OpenAI SDK](https://github.com/openai/openai-node), the [Anthropic SDK](https://github.com/anthropics/anthropic-sdk-typescript), the [Google Gen AI SDK](https://github.com/googleapis/js-genai), [llama.cpp](https://github.com/ggml-org/llama.cpp), the [Model Context Protocol SDK](https://github.com/modelcontextprotocol/typescript-sdk)
- **Documents & Media:** native [Tesseract OCR](https://github.com/tesseract-ocr/tesseract), [Tesseract.js](https://tesseract.projectnaptha.com), [unpdf](https://github.com/unjs/unpdf) (PDF.js), [docx](https://docx.js.org), [PptxGenJS](https://gitbrent.github.io/PptxGenJS), [PDFKit](https://pdfkit.org), and [FFmpeg](https://ffmpeg.org) (for MP4 video export)
- **Desktop:** [Tauri v2](https://v2.tauri.app) (Rust + NSIS installer & native webview)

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
- [x] Re-reading hard OCR pages with a vision model
- [x] Faster OCR (native Tesseract when installed, configured in Settings → Storage, with built-in WASM fallback)
- [x] Scanned PDF OCR extended to ordinary chats and Trevs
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

- **Claude Opus 5.5**, **Claude Fable 5.2**, and **Gemini 4 Neon**, for AI development assistance throughout the project
- [llama.cpp](https://github.com/ggml-org/llama.cpp), for running local `.gguf` models on a home GPU
- [9Router](https://github.com/decolua/9router), one gateway for multiple cloud models
- [Gemini Notebook](https://notebook.google/) (formerly NotebookLM), the inspiration behind Notebooks and Studio
- [Tauri](https://v2.tauri.app), for the Windows desktop installer and native webview
- [Model Context Protocol](https://modelcontextprotocol.io), for connecting external tools and servers
- [Tesseract OCR](https://github.com/tesseract-ocr/tesseract), [Tesseract.js](https://tesseract.projectnaptha.com), and [unpdf](https://github.com/unjs/unpdf) ([PDF.js](https://mozilla.github.io/pdf.js)) for local OCR and PDF reading
- [TipTap](https://tiptap.dev), [xterm.js](https://xtermjs.org), [Puppeteer](https://pptr.dev), [FFmpeg](https://ffmpeg.org), and [AntV Infographic](https://github.com/antvis/Infographic)
- [shadcn/ui](https://ui.shadcn.com), [Lucide](https://lucide.dev), [LobeHub Icons](https://github.com/lobehub/lobe-icons), and [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
- [Best-README-Template](https://github.com/othneildrew/Best-README-Template), the layout of this README

<p align="right">(<a href="#readme-top">back to top</a>)</p>
