// The Help guides in English (guides.ts puts them with the Vietnamese ones). Same sections, links and screenshots in the
// same order as guides-vi.ts. ![alt](help:name) is a screenshot: HelpSectionPage picks its light or dark copy.
export const EN: Record<string, string> = {
  'quick-start': `**Trev LLM is a study app that uses AI.** Put in your textbooks, slides and course outlines, then:

- **Ask questions with citations** from the documents themselves, with page numbers to check ([Notebooks](/help/notebooks)).
- **Make study material:** study guides, flashcards, quizzes, mind maps, slides, infographics, podcasts and narrated videos.
- **Give the Agent multi-step jobs:** solve exercises from a book, write and run code, plan your study ([Agent](/help/agent)).
- **Run entirely on your computer** with local models, so documents never leave it ([Privacy](/help/privacy)).

AI can be wrong. Use the citations to check, especially before an exam.

## 1. Add a provider

The app brings no model of its own. You connect it to a **provider** (where models run):

- **A company's API key:** OpenAI, Google Gemini, Anthropic Claude, OpenRouter. Quickest; pay for what you use.
- **Models on your computer:** llama.cpp for chat and stable-diffusion.cpp for pictures and videos (the app starts them when needed), or a running server like Ollama. Works offline.
- **A gateway** like 9Router: one address for many models.

Go to **Settings → Providers**. The page is a catalog in three groups (the **All / Cloud / Local / Paid** tabs filter them):

![The Providers page](help:providers)

- **Cloud Providers:** gateways, tunnels and Colab (9Router…).
- **Local Providers:** runs on this computer (llama.cpp and stable-diffusion.cpp built in, Ollama, LM Studio).
- **API Key Providers** (*Paid*): commercial keys (OpenAI, Gemini, Claude, OpenRouter, DeepSeek, Groq, xAI, Mistral, NVIDIA NIM).

Click a company's card (one marked *No connections*) and the app fills in the name, API type and address; you only paste the key. A server not in the list: **Add OpenAI Compatible**, **Add Anthropic Compatible** or **Add Google Compatible** at the top.

![Adding Anthropic Claude](help:provider-add)

| Field | What goes in |
|---|---|
| **Name** | The display name. Click the icon on its left to change the icon |
| **Type** | **OpenAI-compatible** (OpenAI, OpenRouter, 9Router, Ollama…), **Anthropic-compatible** (Claude, with prompt caching), **Google SDK (Gemini)** (Google's own API) |
| **Base URL** | The API address; filled in for a company from the catalog |
| **Category** | **Local** (prompts never leave the computer), **Cloud** (a gateway, Colab or remote server) or **Paid** (a commercial key: gets the spending [guardrails](/help/context)). This decides privacy |
| **API key** | **Get an API key** links to the company's key page. The key is stored on this computer only |

Click **Add**. A connected card opens the provider's page: **Connection** (edit, **Test**), **Models** (its list, hide, add a model by id) and, for Paid keys, **Guardrails**. **Test All** tests a whole group.

> Ollama: its card is under Local Providers (address \`http://localhost:11434/v1\`). For \`.gguf\` files you need no new provider: use the built-in **llama.cpp**, see [Models and icons](/help/models).

## 2. Pick a model

In the chat box: the **provider** is in the strip above it (with **reload** beside it), the **model** under the text, the **effort** on the right beside Send.

![The model list in the chat box](help:model-picker)

- **Auto** picks a model for each message: starred ⭐ models first; strong models first for hard work, cheaper ones for everyday work.
- The green **Online** dot: the computer is connected. Offline, cloud providers are locked.
- The model's menu has a search box: type part of a name ("flash").
- A model's test and its own settings (system prompt, parameters) are in its provider's **Models** tab (**Settings → Providers**).
- The button at the right of the strip shows or hides the **right panel**.

> A chat always uses one provider. A lock in the provider box means this chat is tied to it; start a new chat to switch.

## 3. Chat

![A chat](help:chat)

Type in the box at the bottom, **Enter** to send, **Shift + Enter** for a new line. The small line under the box says where your message goes (Local or Cloud, to which provider).

## The sidebar

![The sidebar](help:sidebar)

- Top row: the logo, the **Chat / Code (Agent)** mode switch (**Alt + 1** / **Alt + 2**; shows an animation when the other mode is at work, and a yellow dot on **Code** when a run is waiting for you), and the **collapse** button (shrinks to a strip of icons; in Agent mode it hides completely and reopens from the strip over the chat box or **Ctrl + B**).
- **New chat** opens a new chat (or **New task** in Code). **Search** (or **Ctrl + K**) finds chats, agent runs, Trevs, notebooks, generations, Help guides and pages. **Generation** opens your boards of pictures and clips.
- **Trevs**, **Notebooks** and **Chats**: Trevs and Notebooks each show their 5 newest chats; click the arrow or icon to fold or unfold, and the button beside the heading makes a new one. Folded sections (and collapsed icons) show an animation while the AI is replying inside them. Each ordinary chat's **…** menu has **Rename**, **Move to Trev**, **Delete**.
- At the bottom: **Help** (the Help home page also has a **Changelog** button beside the \`Tiếng Việt | English\` toggle to inspect release history from \`v1.2.3\` with New / Improved / Fixed filters), **Manage** (Models, Usage, Tools, Settings, Theme) and your profile. **Tools** holds **Skills** and **MCP** as two tabs.
- **Narrow windows** (1024 px or less): the sidebar slides over the page. Click outside, press **Esc** or open a chat to close it. The right panel does the same.

## Next

- Study from your documents: [Notebooks](/help/notebooks).
- Chat better: [Chatting well](/help/chat).
- Spend fewer tokens: [Tokens and context](/help/context).
- Long work on the same documents: [Trevs](/help/projects).
`,

  chat: `What you use every day around the message box.

![The message box](help:composer)

## Sending and attaching

- **Enter** sends, **Shift + Enter** adds a line. Hover the box for the key hints.
- **The paperclip**, drag and drop, or paste (Ctrl + V) attaches pictures and documents (PDF, Word, Excel, PowerPoint, txt, md, csv), up to 20 MB each.
- Pictures are only read by **vision** models; with another model the app says so when you send.
- Code or whole folders go in a **Trev** ([Trevs](/help/projects)).
- Sending files to a **cloud** model asks first.

## Buttons around the box

| Button | What it does |
|---|---|
| **`+` menu** *(bottom-left)* | Holds **Attach files**, the **Tools** switch (lets the model use MCP and skills; each command or MCP call asks **Allow / Always allow / Deny**; the model must support tool calling; notebook chats never use MCP and only load skills explicitly called with \`/skill-name\`), the **Profile** switch (sends your name and bio; cloud models only get them when allowed in Settings → Privacy), the **Mascot pet** switch (shows or hides Trev the banana cat on top of the chat bar), and **Overview** / **Search first** in notebooks |
| **Model picker** *(beside `+`)* | Opens the searchable list of models from this provider, with **Auto** and starred models at the top |
| **Approval** *(Agent runs)* | Changes the approval mode (**Ask / Auto edits / Never ask**) right inside the chat box |
| **⚡ Effort + level** | How much the model thinks (beside Send): click it and drag the slider. Chats, Trevs and notebooks: **Low / Medium / High**. Agent runs also go to **Extra high**, **Max** and **Ultracode** (the model's highest thinking, twice the step and token limits you set, spawns parallel subagents that read, and, when the agent asks them to change files, edit files and run commands in a folder of their own under the same approval mode, and is told to verify everything); when a separate **Agent · Plan** model is active, the popover also offers an independent **Planning effort** selector. Only the levels this model takes are shown; a level picked earlier that it doesn't take is used as its highest one, and the slider says so (a level refused by a provider is retried lower and remembered for that model). Only shown for models that think |

Keep thinking low for simple jobs (translation, spelling) to be quick and cheap; use Medium or High for maths and hard code. Thinking counts as tokens too: the levels above High use up a plan's limits faster.

## Type / for commands and skills

Type \`/\` at the start of the box for commands and skills (or after a space for skills); **Tab** or **Enter** picks. The pick shows as a chip above the text; its **×**, or **Backspace** at the start of the box, takes it off.

![The list of commands and skills after typing /](help:slash)

- **/compact** summarises the chat to free context, optionally with a request: \`/compact keep the code decisions\`. See [Tokens and context](/help/context).
- **/tutor** *(notebook chats and agent runs)* teaches a topic from the notebook's sources, or from the project's code, one question at a time, with a diagnostic, a live skill map and a final test: \`/tutor chapter 2 cache\`. See [Notebooks](/help/notebooks) and [Agent](/help/agent).
- **/guide** *(notebook chats only)* walks you through solving one exercise or question yourself, step by step, with hints from the sources: \`/guide exercise 2.3\`.
- **/init**, **/review**, **/plan**, **/debug**, **/verify**, **/first-test**, **/browser**, **/remember** *(agent runs only)*: write AGENTS.md, review changes, plan before changing anything, find a bug with log lines, prove a change works by running it, write the tests before the code, do a task in the browser, keep what the chat taught. See [Agent](/help/agent).
- **/skill-name** calls a skill, see [Skills](/help/skills).

## Edit, branch, regenerate, delete

- **Editing a message** makes a new **branch** rather than overwriting. The **‹ ›** arrows under it switch branches.
- **Regenerate** asks for a new answer, also as a new branch.
- **Stop** ends the answer; what was written stays.
- **Delete** removes that message and every later one. In an agent run with a folder, the app asks whether to put the folder back too, see [Agent](/help/agent).

## Search

Click **Search** in the sidebar or press **Ctrl + K** anywhere.

![The search box](help:search)

- Before typing: **Recents** and **Actions** (New chat, New agent task, New Trev, New notebook).
- While typing: chat and agent run titles **and contents**, Trev and notebook names, the text of every Help guide (both languages) and the pages.
- The **All / Chats / Trevs / Notebooks / Help / Pages** tabs filter by kind. **Tab** switches tabs, **↑ ↓** move, **Enter** opens, **Esc** closes.

## Reading an answer

- **Thinking…** shows what the model is thinking about; when done it folds into **Thought for …**, click to open.
- Scrolling up while an answer streams stops auto-scrolling at once (also inside the **Thinking** box); a button appears to jump back to the end, showing the thinking dots while the AI is still working.
- Tool steps sit under one summary line, like "Read 2 files, changed a file, ran a command **+20 −3**" (green: lines added, red: removed). Click to open the steps, click a step to see its arguments and result. A successful plan handoff (\`exit_plan_mode\`) renders cleanly as a single \`Exited plan mode\` line (expanding only if it errored). Screenshot thumbnails float a larger preview over the page on hover.
- Your own messages longer than about 12 lines are folded: **Show more** / **Show less**.
- Hover an answer for copy, edit, regenerate, delete, and its tokens, time and cost.
- Files the AI makes appear under the answer ([AI-made files](/help/files)); charts, quizzes and checklists work in place ([Interactive answers](/help/interactive)).

## The right panel

The top-right button shows or hides it: **Context** (tokens used), **Skills used**, **Tools used** and **Files sent** (**Sources** in a Trev chat). See [Tokens and context](/help/context).

## Making pictures and videos

1. Pick a drawing model under **Roles → Image** (9Router, Google Gemini, or [stable-diffusion.cpp on your computer](/help/models)) and click **Use** on its row. **⋯ → Test** draws a test picture that is not kept; with Google you also pick its size there (1K, 2K, 4K, 8K).
2. Ask in the chat: "draw a fox in the snow". The AI calls \`image_create\`; the first time the app asks, as each picture may cost money.
3. To edit, say which picture and what to change ("make the background of fox.png blue"). Only models that take a picture as input edit the same picture; text-only models draw a new one.

Pictures appear under the answer (ordinary chats), in the Trev's **Files** (Trevs), or in the folder (agent runs; Undo removes them). **Notebooks don't draw.** See the cost on **Usage**, under **Pictures**. Google pictures are 1K unless you ask ("a 4K poster of…"); bigger ones cost more, and a model that takes no size draws its own.

![The Image role: the model in use, its price and a test picture](help:image-tab)

**Videos** work the same way under **Roles → Video**: Gemini Omni with a Google key, or a 9Router video model you type the name of (e.g. \`xai/grok-imagine-video\`). Ask "make a 5-second video of a fox running in the snow": the AI calls \`video_create\`, 5 seconds, 720p, landscape unless you say otherwise (3 to 15 seconds with Gemini Omni, other models have their own limits; 360p, 480p, 720p, 1080p or 4K; 16:9, 9:16 or 1:1), or from a picture ("turn fox.png into a video"). A clip takes from a few seconds to a few minutes and plays where pictures appear. Videos are priced per second: Google's Omni rates are built in (720p: about $0.07 a second), for other models type a price per second on the model's **Price**; **Usage** lists them under **Videos**.

![The Video role: a test clip at 360p, 3 seconds](help:video-tab)

![A clip the AI made in a Trev chat, kept in the Trev's files](help:trev-video)

### The Generation page

**Generation** in the sidebar makes pictures and clips straight from a description, or through an **Agent** you chat with. It uses the same **Image** and **Video** models, so a local picture server works too (one picture at a time). Everything is kept in **generations**; **New generation** starts one: give it a name. **Search** (Ctrl+K) finds them too.

![A generation: pictures and a clip on the board, with the agent that made them](help:generation)

- One button beside **Make** says how it will be made: model, shape, how many. Click it to change them: picture or video, shape, the model, size or resolution, how long it thinks first, a clip's length in seconds and up to 4 at once, with the rough cost at the bottom. Only what the picked model takes is shown, so Google's Nano Banana models list more shapes and sizes than others. How long it thinks is one setting, also used by the agent and in chats (click the picture model's name to change it there); it adds a little to the cost shown.
- While something is made, light drifts over its card with the time so far, or *Waiting its turn*; then the picture spreads out from the middle. Chats show the same.
- Point at a card for its buttons: reuse the prompt, download, delete, **Make video**. Click it to open it large: type what to change and the result is a new version (V2, V3…) at the side. **Use as reference** (up to 4) is at the top.
- **Agent** (the switch with the spark in the box) opens a chat beside the board. Say what you want in any language: it thinks the picture through, writes a detailed English prompt, which most picture models follow much better, and makes it on the board. It can also suggest ideas, change a picture, make a character or a clip. It uses the chat model you pick there and thinks at **High** (a level of its own, on models that have one); a stronger model writes better prompts. It looks at finished pictures only if that model can see images. As in chats, it asks before making a picture or a clip until you choose **Always allow**, and makes at most 12 in one reply. While it works it says what it is doing, and under each picture its steps show which of your pictures were **Sent along** (or that none was). It can search the web for a real place, clothes or a style; it asks first, and **Local only mode** turns this off.
- **Info, Chats and Notes** open over the agent's chat (the ⓘ and clock buttons). **Info** shows what fills the context, with **Compact**. **Chats** lists this generation's chats to open, rename or delete; they are not in the sidebar. **Notes** is a Markdown file for a bigger project: style, characters, list of scenes. The agent reads it before every reply and adds to it as you decide things; you can edit it too.
- **@ and #:** type \`@\` to pick a character. When talking to the agent, type \`#\` to pick a picture or clip of the board, or drag its card onto the chat. The picture or clip you have open goes with every message by itself, until you close it or open another.
- **Drag a card** onto the box to start from it; a video gives its last frame. For a clip, one picture is its first frame. With **several pictures** or \`@name\`, Gemini Omni, Grok Imagine Video and MiniMax-H3 Ref2VA film those characters together; other models (Wan, FastWan…) start from one picture only, so press **Draw them together** first, then **Make video** on the result. The arrows button at the top sorts the cards: newest, oldest, last changed, by name or **By type** (characters, pictures, videos). Click a group's heading to fold it.
- **Folders:** the folder button at the top makes one. Drag a card onto it, or use the card's folder button; all its versions move along. What you or the agent make while a folder is open goes in it. Ask the agent to sort for you ("put the pictures of the first scene in a folder"). A search or a filter on the board looks in every folder. Deleting a folder keeps its pictures.
- A picture that fails says why in red, in its own frame, in chats too. Models that only draw from words (Lucid Origin, Flux 1 Schnell, Imagen…) cannot edit a picture: the box says so and **Make** stays off.
- **Characters:** **+ → New character** draws someone from four sides. Write \`@name\` in a later prompt and that sheet is sent along, so they look the same. **Keep as a character** does it for any picture. The model must accept pictures as input.
- **Esc** closes an open picture. Making goes on when you leave the page. Deleting one that is being made stops it; the provider may still bill it.

![A picture open: its versions at the side, and the box to change it](help:generation-item)

## Tips

- One topic per chat: long, mixed chats make the model slower, costlier and more confused.
- Say the role, format and length in the first message. To always get them, use [Personalization](/help/personalization) or a Trev's Instructions.
- Not happy with an answer? Make the question more precise instead of sending many corrections.
`,

  context: `Every time you send a message, the model receives the **whole** chat again, plus system instructions, files and the tool list. The longer a chat gets, the costlier and slower each message is, until it hits the model's limit. The **Context** section of the right panel shows this.

![The Context panel](help:context)

## Reading Context

- Top line: the percentage used and **used / limit** (e.g. \`2k / 1M\`).
- The bar and list split it into three groups. Hover a row to light up its part of the bar:
  - **System & built-in:** **System instructions** and **Built-in tools**.
  - **Custom & extensions:** **Custom instructions**, **Memory files** (an agent folder's \`AGENTS.md\` / \`CLAUDE.md\`), **Skills**, **MCP tools** and **MCP server instructions**.
  - **Conversation:** **Messages**, **Summary (/compact)**, the Trev's or notebook's files, **Attachments**, **Images**, **Last reply** (or *This reply (live)* while it writes) and **Free**.
- A row with a small arrow opens to show what is in it: each tool, each skill, each MCP server, each rule file, with its tokens. That is how you find the one tool or skill that takes the most room.
- The mark on the bar is the **auto-compact** point (90% by default; use the **Auto-compact** slider right below to adjust from **10% to 90%** per model): past it, earlier messages are compacted before your next message. From 40% a yellow note suggests **Compact** (the button at the bottom shows how many tokens remain until auto-compact).
- In a notebook chat, **Studio made in this chat** shows what Studio spent while the chat was open. It is separate: Studio's calls are never sent into the chat, so they do not fill the window.
- **Prompt cache:** chat replies, the **Info** panel, and an agent run's **Cost** & **Subagents** tabs show cached input %, estimated money saved, and a live warmth badge (an exact 5:00 countdown on Anthropic; estimated *Warm / Cooling / Likely cold* on implicit cloud gateways such as OpenAI, Gemini and 9Router; hidden on llama.cpp).
- *Total from the provider; the breakdown is estimated*: the total is the provider's, the split is an estimate.

| Provider | The context limit comes from |
|---|---|
| Google Gemini | Google's model list |
| Anthropic Claude | \`max_input_tokens\` |
| OpenRouter | The provider's own figure |
| llama.cpp | The model's load settings |
| OpenAI | **Not published**, so only tokens used are shown |

## /compact for long chats

Type **/compact** (optionally with a request). The session's active chat model summarises the chat (even when \`Auto\`, Agent Plan, or Ultracode is active — compacting never calls the separate Agent Planner model); from the next message it only receives **the summary + new messages**. Both manual \`/compact\` and auto-compact follow this rule.

- The summary shows as a *Conversation compacted* strip; click to read it.
- **The earlier messages are deleted** (every branch). Files the AI made in them can still be downloaded under the strip.
- Agent runs compact differently (old messages only fade, they are not deleted), see [Agent](/help/agent).

## The Usage page

**Manage → Usage** lists every model call the app makes (chat, question rewrites for notebook search, /compact, Studio, source summaries, embedding, chat titles, pictures, voices) with the tokens the provider counted, over **Today / 24h / 7 days / 30 days / All**.

![The Usage page over 7 days](help:usage)

- **Totals** on top: requests, input, cached input (with its share of input as a bar), output and estimated cost, each with a small sparkline of the range. Big numbers are shortened (321K, 63.2M); hover for the whole number.
- **The chart over time:** **Split by** token type, model, provider or use; **Drawn as** stacked area, bars or lines; **Charts show** tokens, requests or cost, for every chart on the page. Hover for a crosshair and the total.
- **By provider**, **By use** and **Top models** as bar lists. Chat replies are split by where the chat was: **Agent mode**, **Notebook chats**, **Trev chats**, **Ordinary chats** (kept even after the chat is deleted).
- **By model** groups one model's ids across providers; expand a row, sort by any column. **Latest calls** has pages.
- Costs show only for models with a price (the **Price** column on the provider's Models tab, or listed by the provider like OpenRouter); a model priced per picture counts its calls. They are estimates, not the bill.
- Deleting a chat keeps its usage.
- **The search box** narrows to a model, provider or chat title. **Show filters** opens *What for*, *Provider* and *Model* tags: click once to include only it (blue), again to exclude it (red), once more to clear. Within a group it means "any of these"; across groups, "all of them".

![Filters: only Chat replies and Question rewrites](help:usage-filters)

## Saving tokens

1. **One topic per chat.** The most effective habit.
2. **Easy jobs on small or local models**; star ⭐ the models you trust so Auto prefers them.
3. **Low Thinking** for simple questions.
4. **Documents you reuse** go in a [Trev](/help/projects) rather than being attached again.
5. **Turn Tools off** when not needed: the MCP and skill lists take context too.
6. **Don't paste a whole large file** when a few paragraphs will do.
7. **Studio:** pick a cheap model before making something, see [Notebooks](/help/notebooks). The Studio column shows each item's model, tokens and cost, and the notebook's total above the list.
8. See where money goes on **Usage**, filtered by use or model.

## Guardrails for paid API keys

A provider in the **Paid** category (a commercial key you pay for) gets spending guardrails, checked on the server before **every** model call: chat, agent, Studio, summaries, embedding, voices, pictures. Open the provider (Settings → Providers) → **Guardrails**:

![The Guardrails tab of a Paid key](help:provider-guard)

| Setting | What it does (default) |
|---|---|
| **Today's remaining tokens** | A bar of what is left of the daily limit: amber from 80% used, red when spent |
| **Manual pick only** | Blocks **Auto** and silent background work on this key (chat titles, source summaries, search rewrites, subagents you did not ask for). On |
| **Daily token limit** | Uncached input + output per day (500,000). At 100% the next request asks **Allow once** or stops; 0 or the switch off = no limit |
| **Default Agent limits** | Steps (25) and tokens (300,000) an agent run on this key starts with; 0 turns a cap off |
| **Large prompt confirmation** | Asks before sending one prompt bigger than this (80,000 tokens) |
| **Loop & burst guard** | Stops a runaway loop after too many requests a minute (12) or tool errors in a row (4) |

**Unrestricted mode** (the red box) turns every guardrail off for that key, after a warning; a red badge then shows wherever the key is used. **Reset defaults** puts the values above back. Local and Cloud providers have no guardrails.
`,

  projects: `A **Trev** is for long work on the same documents and the same way of working: a course, a thesis, a codebase. It gathers **Instructions** (shared directions), **Sources** (files) and the related chats. Like ChatGPT's GPTs or Gemini's Gems.

![A Trev's page](help:project)

Make one with the button beside **Trevs** in the sidebar, or **New Trev** on the **Trevs** page (click the word Trevs). That page can search and sort; click a card's icon to pick an emoji.

## A Trev's page

- **At the top:** the Trev's name and description (the **…** menu edits them or deletes the Trev; click the icon to pick an emoji), **Run as agent** (an agent run that reads this Trev, see [Agent](/help/agent)), and three pills: **Cloud allowed / Local only** (a switch, see below), the number of **sources** with their tokens (click to go to the files; amber when they are too much to send whole) and **Instructions**.
- **Chats** (left): the Trev's chats. Hover one to rename or delete it, or tick several to delete them together.
- **Files** (right): one tree of your sources and the files the AI made (in bold). **Add** puts in **Files**, a **Folder** or a **New folder**.
- **The message box** at the bottom opens a new chat in the Trev.

Inside a Trev chat, the right panel has three tabs:

![A Trev chat's side panel](help:project-side)

| Tab | Content |
|---|---|
| **Files** | The Trev's files; click one to read it right in the panel (the panel widens to read, and narrows again). **Add or manage on the Trev page** leads back |
| **Info** | Context, skills and tools used, as in an ordinary chat |
| **Instructions** | The Trev's instructions, edited in place (**Edit**, **Save**) |

## Instructions

Click the **Instructions** pill (or **Add instructions**) on the Trev's page, or the **Instructions** tab in a Trev chat, to tell the AI how to work in **every chat of the Trev**: role, tone, language, what to avoid, how to cite.

> Example: "You are my thesis advisor. Answer in academic English, name the source file you use, and say so when the sources don't have the answer."

## Sources

Click **Add** above **Files** for files or whole **folders**, or drop them on the Files list.

- PDF, Word (.docx), Excel (.xlsx), PowerPoint (.pptx), text, Markdown, CSV, code, LaTeX and pictures. Scans are not read (they are in [Notebooks](/help/notebooks)); old .doc/.xls/.ppt are not supported.
- Up to 1000 files, 200 MB per Trev. Folders keep their structure. \`node_modules\`, \`.git\`, \`dist\`, \`build\`, \`.venv\`… are skipped.
- Hover a file or folder to rename it (type a path with a folder to move it). **Add → New folder** makes a folder.
- The sources pill at the top gives the number of files and tokens.

**How the model reads them:** sources that fit in **half the model's context** (about 100k tokens at most) are sent in full with each message. Beyond that the model only sees the file list and searches and opens files itself with \`project_search\`, \`project_read\`, \`project_list\` (needs tool calling; always on in Trev chats). Pictures: up to 10 with a vision model are sent along; more, and the model opens them when needed.

## Created by AI

In a Trev chat the AI can **save new files**: scripts, Markdown, CSV, Word, Excel, PowerPoint, PDF ([AI-made files](/help/files)).

- It never changes or deletes **your** files: asked to change one, it makes an edited copy beside it. A file **it wrote** gets a **new version** when changed (up to 50 per file); it can rewrite one section (a slide, a sheet, a part of a document) or replace one exact piece (HTML, code) without writing the whole file again.
- They show **in bold** in the Files tree. While the AI writes a document, the panel shows the draft growing.
- **Add** also starts a file from a template: **New document**, **New slides (Markdown)**, **New rich slides (HTML)**, **New spreadsheet** or **New dashboard**. They open in the same editors, and the AI can go on with them.
- Downloading an AI-written script (.bat, .ps1, .sh, .py, .js, .html…) asks first. **Read the code before running it.**

## Viewing and editing a file

Click a file: it opens beside the chat (**Full screen artifact**: Ctrl + Shift + \\\\). Its bar has:

- **Earlier / Later version** and **Version history**: go back through versions, and restore one as the latest. **Undo** puts back the version before the last change.
- **Edit**: a document (.md, .docx, .pdf) opens in the rich note editor right there, with tables (add and remove rows and columns, **Sort A→Z / Z→A**), checklists and **/Image**; a file with maths, HTML or footnotes opens as Markdown, which the editor would change. A spreadsheet opens as **cells** (formulas computed as Excel shows them); slides as **slides** you drag to reorder, copy or remove. **Saving makes a new version** (Ctrl + S), and only the blocks you changed differ.
- **Edit with AI**: select part of the preview and say what to change; the chat gets that part and its section. **Revise slide** does the same for the slide on screen.
- **Download** as Word, PDF or Markdown (a deck or a spreadsheet as its Markdown). **Present** (F) shows slides full screen, **N** the speaker notes.

**Rich slides (.deck.html):** click an element to select it (clicks pass straight through transparent flex/grid layout wrappers to the inner blocks; click **↑ Parent** in the side panel if you want to select the wrapper itself), drag any of the 8 resize handles (\`Shift\` locks corner aspect ratio, \`Alt\` temporarily bypasses snapping) with live center/edge/sibling alignment snap guides, a size/position HUD, and overflow-safe clamping that keeps text and cards from spilling out of their box. Drag the block or use the arrow keys to move it, **Delete** removes it, **Esc** lets go. The side panel sets its position, size, font size, bold, italic, alignment, colours and opacity, or puts it back where it was; editor overlays are stripped automatically before saving HTML.

**Pages (.html):** they run in a sandbox that loads nothing from the network (Chart.js, D3, Tailwind and React are served by the app). A page can keep its own data, ask the AI (it asks you first; 10 calls a minute), and read an MCP tool (a dashboard reads its numbers this way, asking you the first time). \`.jsx\` and \`.tsx\` files are compiled by the app. When a page's script fails, **Fix with AI** sends the error to the chat.

## Chats in a Trev

- A Trev chat has its own address \`/trevs/…/chat/…\` and sits under its Trev in the sidebar; **Add or manage on the Trev page** in its Files tab leads back.
- Trev chats take **no attachments**: dropping a file on the box adds it to Sources.
- An ordinary chat can move into a Trev (**…** → **Move to Trev**), but **not out again** or to another Trev.
- **Deleting a Trev deletes its chats.**

## Local only

With **Local only** on, the Trev's chats can only use local models, and an agent reading this Trev gets no web tools. Use it for private documents, see [Privacy](/help/privacy).

## Tips

- One Trev per subject; a new chat for each big question.
- Name files clearly (\`chapter-2-solar.md\` beats \`final2.md\`): the AI picks files by name.
`,

  notebooks: `A **notebook** is where you study from your own documents, like NotebookLM: add sources, ask questions with citations, and let **Studio** make flashcards, quizzes, slides, podcasts… from those sources. Notebooks are separate from Trevs.

Make one with the button beside **Notebooks** in the sidebar. The **Notebooks** page lists them as cards (the **⋮** menu renames or deletes; click the icon for an emoji).

## The notebook screen

Opening a notebook swaps the app's sidebar for three columns:

- **Left, Sources:** sources and notes. In a chat, the chat's Context, Skills used and Tools used sit below.
- **Middle:** the notebook's chat.
- **Right, Studio** (or the note editor when you open a note).

Drag a column's edge to resize it (double-click to reset); the top bar's buttons hide or show each column; the logo at the top left leads back to ordinary chats. In narrow windows Sources and Studio slide over the chat.

## Sources

- **Add sources**, or drop files on the column or the message box: PDF, Word, PowerPoint, Excel, text, Markdown, pictures… Up to 300 sources. Notebook chats take no attachments: a file dropped on the box becomes a source.
- **Tick** a source for the chat and Studio to read it; **Select all sources** ticks or unticks all. The number on the right is its tokens.
- **Size limits:** PDFs 500 MB and 3,000 pages, other files 50 MB. Files are read one at a time (the row shows *Reading*), so adding many large files at once is safe.
- **Pictures** as sources: text in them is read by OCR; pictures without text stay pictures. Vision models can open a PDF page, slide or picture to look at drawings and formulas.
- **Pictures inside documents** are pulled out in advance: clicking a citation shows that page's pictures, and the AI can put them in its answer. For vector/shape-drawn flowcharts or diagrams on PDF slides, the AI can also clip the region directly into its reply.
- **Scanned PDFs** and **PDFs with broken fonts** are read by OCR on this computer (faster when native Tesseract is installed, configured in **Settings → Storage**), for free. The row shows *Reading scan 12/300*; closing the app resumes later. **A yellow triangle** means some pages read poorly: open the source and click **Re-read with vision** to transcribe them with a vision model.
- **Create note** opens the note editor in the right column. A note is a source too: tick it for the chat to read it.
- Asked to "save this as a note", the AI makes an **unticked note** (so the chat doesn't read the AI's words back as a document), ending with a **Sources** list of its citations. Tick it once you've read it.

## Finding sources on the web

The box at the top of **Sources** (*Search the web for new sources*) finds pages and papers to add, using the engines of **Manage → Tools → Web search** (see [MCP](/help/mcp)):

- Pick what to search, **Web**, **News** or **Academic** (papers from Semantic Scholar, arXiv, OpenAlex, Crossref and PubMed, with an open PDF found when there is one; a paper with none comes as its abstract), and how: **Search** finds about ten sources in under a minute and works with **Auto**; **Deep research** plans, searches, reads the pages and writes a report, in a few minutes, with the model picked in the top bar.
- It runs in the background. When it ends, a card says **Search complete!**: **Import** adds what it found, or click the card for **Discover sources**, where you tick the ones to import (and the report of a deep research, as a note). The searches it sent are listed there.
- Pages that are only a menu or a sign-in, and pages with the same text as another or as a source you have, are left out. A PDF comes in as a file, a page as its text. When a page refuses to be read or has nearly no text, the text the engine (Tavily, Exa) gave of it is used, and the source says so at its top; without that, a page built by JavaScript is opened unseen in the app's Chromium and read there.
- **Add sources** has the same box, with **Suggest searches** (the model reads your sources' names and suggests what they leave out; it asks before a cloud send), plus files, website links and copied text.
- Or ask in the chat: "find more sources on cache coherence". The pages show under the reply to tick and import; nothing is added until you do.
- **Export citations (BibTeX / APA 7th):** imported academic and web sources keep structured metadata (\`authors\`, \`year\`, \`venue\`, \`doi\`, \`arxiv\`, \`title\`, \`url\`). Click the quote icon at the top of **Sources** to open **Export Citations** (**BibTeX \`.bib\`** or **APA 7th**, filter by Academic / Selected / All, Copy or Download), or use the quick BibTeX/APA copy buttons inside **SourceView**.
- In Local only mode the web is not searched.

## Notes

![A note open beside the chat](help:note)

The note editor writes like a document, and keeps the note as Markdown underneath. It saves as you type (*Saving… / Saved*; **Not saved · Retry** if the save failed).

- **Type \`/\`** at the start of a line or after a space for blocks: headings 1–3, bulleted or numbered list, quote, code block, divider. **↑ ↓** pick, **Enter** inserts, **Esc** closes.
- **Markdown shortcuts** turn into formatting as you type: \`#\` heading, \`**bold**\`, \`-\` list, \`>\` quote.
- **Select text** for a small toolbar: headings, bold, italic, strikethrough, inline code, link, lists, quote, clear formatting.
- **Citation pills:** a \`[n]\` in the text becomes a pill when the note's list at the bottom names a source (\`- [1] chapter-2.pdf, p. 14\`). Click it for the passage, with **Open PDF at page 14**. Notes the AI saves are written this way.
- **Source** (top right) shows the raw Markdown, with **Ctrl + B / I / K** and lists that continue on **Enter**; **Draft** goes back. The title is the box at the top; **Enter** in it jumps to the text. The bin deletes the note.

## Answers with citations

- Each question sends only **the matching passages** of ticked sources, far cheaper than whole documents. When needed, the AI searches (\`source_search\`) and reads (\`source_read\`) more itself.
- Passages are matched by **keywords**; turn on [Embedding](/help/embedding) to match by **meaning** too (a Vietnamese question finds an English book).
- The AI writes **[n]** after each point from a source. Click **[n]** for the passage, source name and page; PDFs open at that page. What the AI reads itself is cited finely too: one [n] per PDF page, or per part (about 2,000 characters, with its heading) of other sources.
- **Checking citations:** a number that matches no passage is struck through in red. An **amber [n]?** means the sentence barely matches the passage it cites; the passage box says so and names a closer passage when there is one. An answer citing no source gets a yellow note.
- **Check citations** under an answer: the model picked in the top bar reads each sentence that cites [n] together with the passages it cites, and lists the sentences they do not back, with why. It goes through that model (a cloud one asks first, Auto cannot be used), and the answer is left as it is; **Check again** reruns it.
- **Search first on:** no passages are sent; the AI must search first. Fewer tokens, one more step; exact names ("exercise 3.16", "Bayes' theorem") search best.
- Notebook chats answer strictly from their sources: they never use MCP servers, and only load a skill when you explicitly call it with \`/skill-name\` (**Tools on** lets that skill read its extra files).

![Check citations found one sentence its passage does not back](help:cite-check)

## /tutor: Socratic tutoring

Type **/tutor** (optionally with a topic, e.g. \`/tutor chapter 2 cache\`) at the start of a notebook chat to learn step by step instead of reading a lecture:

- The AI splits the topic into 4–10 subskills (levels 0–5), runs a 3–5 question diagnostic without spoiling answers, and draws a live **skill map**.
- It asks **one question at a time** strictly from the ticked sources, citing **[n]**. Wrong answers get narrower questions first; it explains directly only after 2–3 failed tries, mixes in spaced review, and finishes with a mixed final test.
- You can say anytime: \`show progress\`, \`harder\` / \`easier\`, \`just tell me\`, \`save state\` (saves a note you can later resume with \`resume from: …\`), or \`stop tutoring\`.

## /guide: solve one exercise step by step

When you need one exercise solved rather than a whole session, type **/guide** with the exercise or question (e.g. \`/guide exercise 2.3\`):

- An exercise with one answer: the AI gives the definition or rule that applies (cited **[n]**) and asks about the first step, without giving the answer away. A broad topic: a short overview and 2–3 ways in to choose from. A plain definition or formula: answered at once.
- It asks **one question** about the next step at a time. After 2–3 failed tries at the same step, or when you say you are stuck, it gives that step's answer with the reason.
- Once solved, it sums up the method and offers a similar exercise to try alone. Say \`just tell me\` for the full worked solution, \`stop guiding\` to go back to normal answers.

## Summaries and Overview

Questions about a whole book are hard to answer from a few passages. For large sources:

1. Pick a model in the chat box (not **Auto**) and click **Prepare summaries** under the sources. The app summarises each part **once** and keeps it (the row shows *Summarizing 3/12*).
2. Turn **Overview on** under the message box: answers come from the summaries. Turn it off for detailed questions.
3. The book button beside a source opens its summary. Editing the source marks the summary as old.

Studio and the Agent use these summaries too.

## Studio

Studio makes study material from the ticked sources, with the model picked in the chat box.

| Kind | What you get |
|---|---|
| **Study guide** | A lesson in parts: what to know, examples, common mix-ups, **Test yourself** questions. **Got it** marks a part learned, **Quiz me in the chat** asks for more questions. Can add a Summary, Key points, FAQ and Data table |
| **Flashcards** | Cards to flip, mark known or not, scored; edit, add, delete, shuffle |
| **Quiz** | One question at a time (single-choice, multi-select, fill-in-the-blank cloze, matching) with hints, explanations and keyboard shortcuts; **Explain** asks more in the chat, and you can retry wrong or skipped questions. Leave and come back to carry on. **Extend mode**: new questions grown from the sources |
| **Mind map** | Fold and unfold branches, drag, **Ctrl + scroll** to zoom; SVG/PNG; the **?** beside an idea asks about it |
| **Slides** | Page by page (\`←\`/\`→\`) with speaker notes and LaTeX; pick a **Visual style** (10 styles: Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint, Chalk — or Auto), **Format** (Standard; **Presenter**: few words, the explanation in the notes, for a talk; **Detailed**: full sentences, to read on its own) and **Pictures** (Default up to 6 / More up to 12): supports embedding real figures extracted from PDF/Word/PPTX sources, or a picture source itself, picked by their captions and shown whole, and vision-guided bounding-box auto-cropping for vector/shape PDF diagrams (falling back to **Vision OCR** when the active model lacks vision) even without an **Image** model; **Revise slide** rewrites only the slide on screen as you ask ("shorter", "a table comparing A and B", and can attach or swap real source visuals) with the deck's model, and **Undo** puts it back; change the style afterwards from the toolbar (pictures keep theirs); **Present** (or **F**) shows it full screen, Space or a click for the next slide, Esc to leave; download PDF, PNG or .zip. **Review the slides first** (under More options) stops once the text is written: the item says *waiting for your review*, **Review** opens the slides as Markdown (each \`##\` line a slide, \`Note:\` what the speaker says) to change, and **Make it** draws the pictures |
| **Infographic** | One long poster mixing custom layouts and AntV cards in the app's font (embedded in downloaded SVG/PNG), in the slides' 10 styles or Auto (Whiteboard, Warm, Fresh, Pastel, Earthy, Bold, Swiss, Neon, Blueprint, Chalk), changed afterwards from the toolbar; **Detail level** Concise / Standard / Detailed, plus **Aspect ratio** (**Portrait / Landscape (16:9) / Square (1:1)**) selectable both at creation and live on the toolbar; **Revise** right from the toolbar updates content while keeping style and citations, with single-step **Undo**. Hover an amber **!** mark to see an unverified quote |
| **Podcast** | 6 formats: **Deep Dive** (2–4 people), **Brief** (1 host), **Critique** (2–3), **Debate** (2–4), **Talk Show** (2–4), **Lesson** (1–2 teachers); pick **Voices** per speaker or Automatic; short ~3 min, medium ~6, long ~11. Waveform to seek, speed 0.5×–2×, script highlighting the line being read |
| **Video** | Narrated slides as an **MP4** ending on the logo scene, supporting both real source figures/vision auto-cropped PDF diagrams and drawn pictures. Pick a **Visual style** (10 styles or Auto), **Pictures** (Default / More), **Narrator** voice, and **Length** (Brief ~1 min, Short ~3–4 min, Standard ~5 min, Long ~8–9 min); each slide fades into the next. A slide selector below the player syncs to playback and offers **Revise slide** (rewriting and re-narrating only that slide's clip before rebuilding the MP4, with single-step **Undo** restoring both slide and previous audio). **Review the slides first** lets you change the slides and what the narrator reads before the pictures and the voice are made. Keys Space/K, ←/→ (±10 s), F, C (subtitles) |
| **Compare table** | One row per source (up to 20), one column per question (2–8, or **Suggest columns**). It reads 3 sources first so you can check the columns, then **Run all**. Click a cell for the passage its answer rests on. For a PDF and a model that sees pictures, up to 4 pages with tables or figures are sent as pictures too (more tokens); a number read only from a picture is marked, with its page, for you to check. A column's sort button groups its answers into **Agree**, **May conflict**, **Different conditions** and **Only one source**, passages side by side. **Columns** edits them, **Add** brings more sources; **CSV**, **Markdown** or **Save as note** |
| **Research report** | A research question (**Suggest questions** reads the picked sources), a kind (**Briefing**, **Literature review**, **Compare the sources**, **Custom**) and a **Detail**: **Standard**, **Detailed**, or **Interactive** (charts and tables in the text, and a mind map, quiz or flashcards suggested where they help). **Suggest outline** gives 2–10 sections to edit, then **Write the report**: each section is written from its nearest passages with checked quotes, laid out as a document with contents, numbered headings and a Sources list. It is saved as an unticked note (**Open note**); a failed section can be written again |

The tiles are grouped as **Study**, **Present** and **Analyse**; the list of what was made has a type filter, and a Studio card in a chat or report folds away.

Click a kind for its options: amount (**Fewer / Standard / More**) or **Length** (podcast and video), **Format / Voices**, **Visual style / Poster style / Pictures / Aspect ratio** (Portrait, Landscape 16:9, Square 1:1 for Infographics), difficulty, language, **Thinking** (Off / Low / Medium / High; default Low, Extend mode switches to Medium), sources, a **Focus** box ("only the memory chapter"), **Also add** (Study guide only). It runs in the background.

**Review the slides first** (slides and video, under More options) stops once the text is written. Click **Review** on the item, change the slides and the notes, then **Make it**: only then are the pictures drawn and the voice recorded.

![Reviewing the slides before the pictures are made](help:outline-review)

**Or ask in the chat:** "make 20 hard flashcards on chapter 2", "an extend-mode quiz on chapter 3". The AI sends the request to Studio with all those options; the result appears **in the chat** (quizzes and flashcards work in place, podcasts play in place) and in the Studio column.

- Each card, question and report line carries a **quote** checked against the sources; a yellow warning shows when it isn't found.
- Each item shows its model, tokens and cost (from the model's price; **~** when estimated), and the top of the list adds them up for the notebook. A failed item has **Try again**.
- The **⋮** menu: **Rename**, **Prompt and sources**, **Record again** for podcasts and videos, and **Delete** (**Stop and delete** while it is being made).
- **Exports** cost no tokens: Markdown, Word, PDF, Excel, CSV, PNG or MP4 depending on the kind ([AI-made files](/help/files)).

### Podcasts, videos and voices

- Pick a voice model under **Roles → Voice**. 9Router's **edge-tts** is free, with Vietnamese voices Hoài My (female) and Nam Minh (male). Gemini TTS has 30 voices. **⋯ → Test** plays a sample.
- Need your own key? On the Embedding, Image and Voice roles pick **Add a sub provider…**: a name, **OpenAI-compatible** or **Google SDK**, the address and key.
- The AI writes the script first, then reads it line by line (*Recording 12/40*). If it fails midway or no voice is picked, the script is kept: **⋮** → **Record again**.
- Videos: once read, the app makes the MP4 (*Making the video…*, about 10–20 seconds) with the app's own browser running unseen (Chromium, about 200 MB, downloaded once when you agree: the app asks the first time it is needed, or **Settings → Storage**). Until it is there the video has no closing logo scene.
- Only notebooks have voices. A cloud voice model receives each line of the script; Local only blocks it.

### Extras in a Study guide

**Also add** has 4 boxes (off by default). Each one ticked is made **in the same call** and becomes a tab:

| Tab | Content |
|---|---|
| **Summary** | 3–5 parts, read with **Previous / Next** |
| **Key points** | 5–12 points to remember; tick the ones you know, **Review one by one** |
| **FAQ** | 6–10 questions to open, a search box, **Ask more** |
| **Data table** | One table that fits the content; **Table / Cards / Chart** views |

The sources are sent once, so extras cost far less than separate items. Try the real interfaces in the [Interactive UI gallery](/help/ui-gallery).

### What Studio costs

Each result sends up to about **12,000 tokens** of sources plus what the model writes; a malformed answer is retried up to 3 times. A **Study guide** or **Video** sends up to **30,000 tokens** for large unsummarised sources; with summaries it is back to 12,000.

- Pick a **small, fast model**: Studio rearranges what is there, small models do it well.
- **Tick only the sources needed** and fill in **Focus**; choose **Fewer** when you don't need many.
- The Studio button is cheaper than asking in the chat (which costs a chat turn too).
- Several kinds in a row from the same sources get **cache** prices at OpenAI, Gemini, DeepSeek.
- Filter *What for = Studio* on **Usage** to spot a model that costs too much.

## Tips

- One notebook per subject; name sources clearly, as citations use the names.
- Detailed questions: Overview off. Whole-book questions: prepare summaries, then Overview on.
- Always click **[n]** to check an important point.
`,

  agent: `The **Agent** does a job over many steps, then says what it did. It reads and searches files, changes or creates files in a folder, runs commands to build and test, reads the web, works on your notebooks, or works in the app itself (Help, MCP and skills).

Examples:

- "Read main.cpp, find the bug, fix it, then build and run it."
- "Start the dev server, screenshot the home page and fix the broken layout."
- "See how far I've got in my notebooks and write what to study next."
- "Add the PDFs in this folder to my Computer architecture notebook and make a chapter 2 quiz."

## Giving a job

![The Agent page](help:agent)

Switch to **Code** (Agent) at the top of the sidebar (or press **Alt + 2**). The sidebar then lists your runs grouped by project (or *No project*) instead of Trevs, notebooks and chats; **+** next to a group starts a new run in that project, and **New task** opens the empty page.

The page is laid out like a new chat: a greeting in the middle, the message box at the bottom, and two cards between them.

1. **Where it works** (the first card): your 2 latest projects (the chosen one is always there) and **Conversation (No project)**, which works in the app. Click one to choose it; the pencil beside a project edits its name and folders. All your projects are also in the picker on the strip above the message box. **New project** names a project and adds **one or more local folders** on this computer. The agent only reads and changes files **inside** those folders (never \`.git\`, never the app's data folder).
2. **The card's last row:** **Notebooks** (switch): on a folder run, keep this **off** when coding to omit notebook tools, save tokens and keep prompt caching warm; turn it **on** when the agent should read or change notebooks (notes, ticks, Studio, new notebooks). Runs with **Conversation (No project)** still have notebook access whenever you have notebooks. The **Trev** picker lets it also read a Trev's files and Instructions. **Settings** opens **Run settings** (below); a dot on it means something differs from the defaults.
3. **The second card:** jobs to start from. With a project picked they are **Code** jobs (explain it, teach it, add a feature tests first, find a bug, review changes); without one, three **Study** jobs, see below.
4. Type the job in the box and press **Enter**. Each job becomes a run in the sidebar, under its project; open a run to follow, answer or undo it.

The page remembers the last project and choices.

## Approval and Run settings

**Approval** is picked in the message box (before a run): **Ask before each change** asks before every change and every command; **Ask only for commands** changes files and notes itself, and asks for commands and Studio items; **Never ask** asks nothing (shown in red). Read-only Git commands (\`git status\`, \`diff\`, \`log\`, \`show\`, \`blame\`…) never ask, unless the repository's config could run a program. A dangerous command (deleting a folder, reaching outside the project, dropping uncommitted work or Git history, changing the system, sending data out) always asks, even when the mode or an **Always** would let it run; built-in rules spot it, so there is no model to wait for. While the AI runs, the approval mode, the thinking effort and the **Auto-compact** mark are locked; press **Stop** to change them.

**Run settings** (the **Settings** button on the card) holds the rest, for the next runs from this page:

| Setting | Meaning |
|---|---|
| **Models** | The **Plan** (2-phase planning — active in Agent mode only — & error recovery, with an independent **Planning effort** control), **Subagents**, and optional **Browser** vision model (for UI/web testing subagents) the run uses, with **Configure in Models** (**Manage → Roles → Agent**); local chats skip cloud defaults |
| **Limits** | **Steps** (up to 100), **Tokens** (10,000 or more, cache not counted), **Money** ($). Empty or 0 means **no limit**. At a limit the agent stops and sums up |
| **Progress notes** | Before each group of steps the agent says in one line what it is about to do. Never used with a model on this computer (Ollama, llama.cpp): a small model told it may write then forgets to call its tools |
| **Worktree** | For a project folder that is a Git repository: the run works in a **git worktree** of its own, on a new branch named after the task (prefix \`trev/\` by default), started from the branch you pick per folder (the one checked out, another local branch, or origin's default). Your checkout stays as it is; Undo and the Files tab work in the worktree. A \`.worktreeinclude\` file lists ignored files to copy in (such as \`.env\`). Deleting the chat commits what is left as WIP on the branch and removes the worktree |

## While it runs

- Each step is a line ("Read main.cpp", "Edited main.cpp **+3 −1**", "Deleted …", "Moved …", "Ran g++ …"); click it for arguments and result. Multi-edit (\`ws_edit\` with \`edits\`), \`ws_delete\`, and \`ws_move\` handle multiple atomic changes, deletions, and renames cleanly.
- **Approval:** a card above the message box with **Allow** (this time), **Always allow** (remember that kind of action), **Deny**, or type in its last line to ask for another way. Click or press a number key, then **Confirm**.
- **Questions:** a question card (up to 4 questions with choices and an **Other** line). **Skip** passes one, **Continue** sends them all.
- While a run waits for you, the **Code** switch has a **yellow dot** and the run in the sidebar shows a spinner until you answer; runs working in folded folders or the other mode show a working animation.
- **Type while it runs:** **Enter** queues the message (up to 5): it goes out as a new message once the run ends. **Ctrl + Enter** tells the agent now: it cleanly closes the ongoing work above into its own turn, shows your message as a standard chat bubble with a new reply turn below, and lets the agent read it before its next step (preserving cumulative run cost/token stats and pending tool approvals). On a queued one, → sends it now, the pencil takes it back to edit, the bin removes it.
- **Stop** ends the run. **Continue** (over the chat box) carries on, also after the app restarted mid-run.
- The agent checks itself: after changing code it must run something before it says it's done; when the project has its own checks (a \`test\`, \`build\`, \`typecheck\` or \`lint\` script, pytest, cargo, go…) one of them must pass, and if it finishes without that, its answer ends with **Not checked: …**. After writing a notebook note it must check it against the sources.
- **Auto-compact:** a long run drops old results, then summarises if still too long; the chat shows **Agent compacted the conversation**. Old messages only fade, they are not deleted.

The strip over the run's chat box shows its folder, **Browser**, **Undo last run**, and **Continue** when needed. The **+** menu of the chat box keeps **task templates**: **Save as a task template** keeps what is in the box, and picking a template puts its text back (the × beside it deletes it). The right panel has seven tabs (eight with **Git**), shown as a row of icons (the open one shows its name):

The panel's top row keeps **Plan**, **Files**, **Terminal** and **Browser**; the other tabs are in its **…** menu. While the browser shows, that row goes away to leave more room for the page: every tab is in the grid button at the end of the browser's own tabs.

| Tab | Content |
|---|---|
| **Plan** | The agent's to-do list, ticked as it goes |
| **Files** | Changed files, diffs, Undo, the folder tree |
| **Instructions** | The rules file the agent follows in each folder: AGENTS.md, else AGENT.md, else CLAUDE.md. Read it here, open it in Files, or have **/init** write one |
| **Commands** | Commands still running in the background (dev servers, watchers) with their live output and **Stop**, then the commands run, exit codes, output; finished commands can be removed from the list |
| **Terminal** | Interactive shell (PTY) inside the project folder with multiple tabs, **Copy output** and **+ New terminal**, so you can run commands yourself alongside the agent |
| **Subagents** | The agent gets subagents when your message asks it to use them ("use subagents", "dùng subagent"; a message where they are only the topic, such as "add a subagent feature to my harness", does not count when a Decision model is set), when it calls the Subagent model by name ("let DeepSeek code the client", unless the run's own model is of that family too), when checking UI, web pages, or games (\`mode: "browser"\` — hot-enabled on demand, including mid-run **Ctrl + Enter** requests and even when **Manual pick only** disables implicit subagents; delegated by default to a dedicated \`browser\` subagent in an isolated context using the pinned **Browser** model or falling back directly to the active execution model), and always in **Ultracode**. It gives them reading jobs, live **Browser** verification jobs, or asks one to change files: it then edits files and runs commands only in the module or folder it was given, with per-file locks and the same approval card (\`[helperName]\` prefix), tagged **Changes files**. A subagent changes nothing unless the agent asks it to. General subagents use the **Subagent model** set on Roles → Agent (a cheaper or free model can do the work while the run's model plans and checks it; set several with **Add as another one** and the agent picks one per job), else the run's model, one effort level lower for reading, the same for changes, while \`mode: "browser"\` uses **Browser** if set and otherwise falls back straight to the run's active execution model; configured models use provider-aware IDs so identically named models across providers do not collide, and its page shows the run's model as **Parent**, with its logo; name a model in your message ("use gemini flash for the subagents") and the agent runs them on it, from any provider you may use. Each opens as a tab in the strip over the chat box; \`mode: "browser"\` subagents stream live to the **Browser** panel while rendering live steps, notes, and screenshot thumbnails inline in chat. Subagents work in the background while the agent continues independent work; when nothing else is left (or when it tries to finish early), it waits cleanly (\`sub_agent_wait\`) until a report arrives — or wakes right away if you send a message with **Ctrl + Enter**. A subagent that reported can be given a **follow-up** by the agent: it keeps all it read, and its jobs show as one conversation (long jobs fold, **Show all** opens them). The agent or you can close and remove old or failed subagents (closed ones fold under **Closed by the agent**); **Stop this subagent** on its page shows **Stopping…** and aborts immediately (including pending approvals) while the run goes on. Each row and page shows its own tokens, cost at its own model's price, prompt-cache hit % and warmth badge, and how full its context is. Subagent sessions are saved in SQLite so follow-ups still work after the app restarts (clean them anytime in **Settings → Storage**) |
| **Git** | Available both in a **worktree** and on any normal **git repository** folder: lines added and removed and the changed files (showing detached HEAD when applicable), **Commit all** (the message is drafted for you), **Push**, **Create PR** (with the GitHub CLI, or GitHub's page without it), and **Squash into** the base branch when in a worktree (one commit; a conflict changes nothing). Only you start these: push, \`gh pr\`, \`reset --hard\`, \`clean\` and \`branch -D\` from the agent always ask, with no **Always** |
| **Cost** | Tokens, prompt-cache hit %, estimated cache savings, live cache warmth and total money per run (totals remain default in the Run table and **Info** panel), plus a collapsible **Cost by role** dropdown splitting requests, cached input, output tokens, and USD across **Planner**, **Execute**, and **Subagents**, limits, and **Export report (Markdown)**: the tasks, their steps, answers and changed files as one file |
| **Info** | Like an ordinary chat's panel, plus workspace hook trust status and toggle when \`.trev/hooks.json\` exists |

## Reviewing changes: the Files tab

- The files that differ from before a run: **U** (new), **M** (changed), **D** (deleted), with lines added and removed. The first line sums up, e.g. "4 files changed +8 −4".
- The menu picks what to compare with: **All runs**, **Since run 2**… The list shown is what **Undo all** undoes, except files you changed yourself, which Undo keeps. **Only run 2** (when later runs exist) undoes that run alone: a file a later run or you changed again is kept.
- It comes from Git snapshots, so it includes files that **commands** created, changed or deleted. It refreshes every 5 seconds while a run is going.
- **Click a file** for the review box: its path folder by folder, a **Changes** tab (red/green diff with line numbers), a **File** tab (the file as it is now; Markdown rendered, pictures shown), and **Undo this file**.
- **The folder tree** below has a filter: it matches file names, and from 2 letters also the lines inside the files (**In files**, up to 100 lines; click one to open its file). In the tree, changed files are coloured with U/M/D, deleted ones struck through, folders holding changes get a dot. Hovering an \`.html\` or \`.svg\` file shows a globe button to open it straight in the run's browser. Folders like \`node_modules\` show but don't open.

## Undo

- Before each run the app snapshots the folder with Git, in **the app's own repository**; your \`.git\` is never touched.
- **Undo last run** undoes the last run. The **Files** tab undoes from an older run (and every run after it), one run alone, or **one file**.
- **Go back to a step:** open a run's steps in the chat; a step that may have changed files has **Go back to here**, which puts the folder back as that step left it (what came after it, in that run and later ones, is undone). Runs from before this existed don't have it.
- **Deleting a message puts the folder back too:** deleting a message in an agent run removes it and everything after it. The dialog has three buttons: **Cancel**, **Delete, keep files** (messages only), **Delete and restore files** (the folder returns to how it was before that message: changed and deleted files come back, new files are removed). Stop a running run first.
- **Files you changed yourself after a run are kept**, and the app names them.
- If another branch of the chat still holds a run **after** the deleted message, the app leaves the files alone and says why; use the Files tab then.
- **Not undone:** what commands did outside the folder (installs, files elsewhere), notebook changes.
- Folders over 20,000 files or 500 MB can't be snapshotted (the run goes on, without Undo). Files over 20 MB and folders like \`node_modules\`, \`dist\`, \`build\` are left out.

## Background commands, web and documents

- **Background commands:** programs that keep running (\`npm run dev\`, file watchers) start in the background while the agent goes on: it reads new output, screenshots the running page to check it, and stops it when done. A command that runs for a minute shows **Run in background** under it, and one still running after 2 minutes moves there by itself (a time limit the agent gave it still ends it). The agent goes on, the reply shows how many tasks are running, and when the command ends the agent comes back by itself to tell you how it went. Up to 5 per folder; job IDs (\`bg1\`, \`bg2\`, …) keep counting monotonically across app restarts. They stop when the agent stops them, when you click **Stop** in the run that started them, or when the app closes. The final answer lists any still running.

  ![A command running for over a minute, with Run in background under it](help:agent-background)

- **Shared live browser (and \`browser\` subagent):** it opens only when you use **/browser**; UI, web, and game checks then delegate by default to a dedicated \`browser\` subagent (\`mode: "browser"\`, optionally pinned under **Roles → Agent → Browser**, else falling back directly to the run's active **execution model**) running in an isolated context while sharing the live browser panel with you — streaming every step, note, and screenshot thumbnail both into the **Browser** panel and inline in the chat reply. The agent opens a page on this computer (a dev server on \`localhost\`, or an \`.html\` / \`.svg\` file of the folder) or a page of the web in a browser shared with you, reads it in order (headings, lists, tables) with a number on every button, link and field where it stands (\`browser_find\` finds a word and the numbers beside it), then clicks and types by number, presses keys (shortcuts, Escape, or a game's W held down), drags the mouse (turn a 3D view, move a slider), clicks a point of a canvas, scrolls, and sets the window size to try what it built; several of these steps (a form filled and sent) go in one call, so a run takes fewer rounds. A model that can see images may also look at the page as a picture (a canvas, a 3D scene); text-only models can use it too. Opening and reading pages of this computer don't ask; each click and each typing asks first, except under **Never ask**. **Each site of the web is asked for first**, also under **Ask only for commands** (only **Never ask** lets it through), with the same **Always allow** as \`web_fetch\` for that site; a link to another site is stopped and the page stays where it was, while an address you type in the browser view goes through. A tab or window a page opens (a sign-in popup) becomes a tab the agent goes on in; one on a site not asked for is closed before it loads. **Local only** mode keeps the browser on this computer. The app's own page cannot be opened. The browser is the app's own Chromium (about 200 MB, downloaded once when you agree, or from **Settings → Storage**). Click **Browser** over the chat box (or the globe button on an \`.html\` / \`.svg\` file in **Files**) to open the browser view beside the chat — it never pops open by itself, and when the agent uses it unseen the **Browser** button shows a pulsing red dot. The view has **tabs** (**+** for a new tab; closing the last tab shuts the browser), **Back / Forward / Reload**, and an **address bar** (\`localhost:5173\` works without \`http://\`, or a folder file like \`index.html\`). Between runs you can click, type, paste, scroll and navigate right in the live page, and the agent's next step is told what you did meanwhile; while a run is going your hands are off it and you watch **Live**, the gliding pointer, click ring, current step or **Thinking** banner, and **Stop**. In the **desktop app** each tab is a real native webview; in the web app and \`pnpm dev\` it streams live frames fitted to the panel. Drag its edge to resize; the hide button keeps the browser open in the background. Collapsing the left sidebar in Agent mode hides it completely (reopen from the top-left corner or with Ctrl + B).
- **Long runs and finishing:** when a run gets long, old tool results are removed from what the model reads; the agent runs the tool again (reads the file again) when it needs one. Before it may finish, the agent is sent back once if steps of its plan are not ticked, if code it changed was never run, or (after 3 failed calls) to write what it learned into the folder's rules file under "Lessons". A JSON or YAML file that no longer parses is said at once with the write.
- **Web:** \`web_search\` searches with the engines of **Manage → Tools → Web search**, in their order (DuckDuckGo when you have added none), \`web_fetch\` reads a page (HTML, text, JSON, PDF). Except under **Never ask**, each search and each page asks first; **Always allow** remembers searching, or that one **domain**. A redirect to another domain must be asked again. \`localhost\` pages don't ask. **Local only mode** or a local-only Trev means no web.
- **Documents in the folder:** the agent reads the text of **PDF, Word, PowerPoint, Excel** files (up to 50 MB), part by part; for scans, add them to a notebook for OCR.
- **Desktop app smoke test:** for GUI desktop apps or games, \`app_smoke_run\` launches the executable briefly, captures stdout/stderr and optional screenshots to verify it starts cleanly without crashing, then closes it (gated as a risky command so it asks first).
- **Search with context:** searching files, the agent can take a few lines before and after each hit.

## Notebooks, study plans and quizzes

When **Notebooks** is on (or in a **No project** / attached-notebook run): an overview of every notebook (sources, notes, Studio, your recent questions), reading old chats, sources and notes, and searching sources; when **Notebooks** is off on a folder run, notebook tools are omitted to save tokens and keep prompt caching hot. For long books the agent looks at the file's **map** (from **Prepare summaries**), searches by meaning within that file, then reads only the pages needed. Its answer cites them with **[n]** as a notebook chat does: click one to open the passage in its source.

With **Notebooks** on, also: writing or editing notes, adding web pages (it can search for them) or folder files as sources, ticking sources, making Studio items, making notebooks. Notes the agent writes start **unticked**. Studio items cost tokens, so "Ask only for commands" still asks. Undo does **not** cover notebooks; the text of a note before the agent changed it is kept: bring it back with **History** (the clock) at the top of the note.

With a project picked, the card under it offers code jobs: explain the project, teach me this code, add a feature with tests first, find a bug, review my changes. A click only fills the box, so you can finish the sentence before sending.

With **No project**, the three rows of the **Study** card (each turns **Notebooks** on and fills in the job):

- **Plan my study:** the agent asks for your goal, deadline and daily time, then writes a **Study plan** note as a checklist by day.
- **Follow up my plan:** ticks days done, moves missed work later, adds reviews of weak spots (the **Mistakes** note), then tells you where you stand.
- **Quiz me:** makes a Studio **Quiz** on what you studied last, taken right in the chat. **Send my results to the chat** puts the score in the box; wrong answers go into **Mistakes**.

## In the app

Any run can: look at Trevs, notebooks, MCP servers and skills (on, off, failing); **read Help** (these guides) when you ask how the app works (these two come when the task is about the app, or the run has no folder); **make or change a skill** when the task mentions skills (\`skill_create\`, \`skill_write\`, see [Skills](/help/skills)). It doesn't add MCP servers or switch MCP and skills on or off. For it to use MCP tools or skills, turn **Tools** on.

## AGENTS.md: a folder's rules and memory

Put **AGENTS.md** (or **AGENT.md**, **CLAUDE.md**) at the folder's root to say how to work there: how to build, files not to touch, naming rules. The agent reads it at the start of each run (up to 8,000 characters).

It is also the agent's **memory**: say "remember we build with \`make test\`" and it writes that into the file for later runs. The agent's prompt also has the OS, the shell and the folder's git branch. The **Memory files** row of the run's Context panel lists the files it loaded (one per folder in a multi-folder project) and what each costs.

No file yet? Type **/init**: the agent reads the folder (README, package and build files) and writes AGENTS.md with its commands, layout and conventions. Add what to stress after it: \`/init note the Docker setup\`.

## Project hooks (.trev/hooks.json)

Add \`.trev/hooks.json\` in a project folder to run local shell hooks on **PreToolUse**, **PostToolUse**, and **PreFinish**. Before a new or edited hooks file can run, the app verifies its **SHA-256 hash** and shows a trust banner at the top of the panel until you trust it (you can inspect or toggle trusted hooks in the **Info** tab).

## /review: check changes before you commit

Type **/review** in an agent chat: the agent reads the uncommitted changes (git diff) and the code around them, and lists the problems it finds, most serious first, with file and line. It changes nothing. To review something else, say it after: \`/review the last commit\`, \`/review branch feat-x\`, \`/review PR 12\` (needs gh).

## More agent commands

- **/plan** with a task: the agent looks first, asks what is unclear (a card with choices), writes the plan and waits for your OK before it changes anything. Until you OK it, every change, command and page action asks you first, whatever the approval mode (no **Always allow**).
- **/browser** with a task: the agent opens the page in the browser (starting the dev server first), uses it and says what it saw: \`/browser check the login form\`. It works anywhere in the message, also in one sent while the agent runs. Without it the agent opens no browser: it checks with tests, builds and requests, and says what it has not looked at.
- **/first-test** with a task: the agent writes the tests first, runs them to see them fail, and only then writes the code. Code before any test is refused; code before a failing run, or a change to a test already locked, asks you, also under **Never ask**. A shell command can change files without passing this check; if a test changed that way, the agent has to say so at the end. Read its table of cases. A failure from a missing file or function does not count: the agent adds an empty stub and runs again. Once the code passes, it has to break the code on purpose, see a test catch it, and put the code back: \`/first-test a discount by quantity\`.
- **/debug** with the bug: the agent makes it happen, writes 3 to 5 guesses at the cause, adds a few log lines that test them, runs it again and fixes only what a log line proved. Then it removes the log lines and runs the checks again: \`/debug the total is wrong after a refund\`.
- **/verify**: the agent runs what changed (the uncommitted changes, or what you name after it) the way it really runs, tries it with wrong or empty input too, and ends with **PASS**, **FAIL** or **BLOCKED** and a table of what it checked. It fixes nothing: \`/verify the refund flow\`.
- **/tutor** with a topic: the agent teaches you the project's own code, one question a turn. You predict what a piece of code does, it runs it and shows the real output, and a skill map keeps your level. It changes no file of the project: \`/tutor how collisions work\`. Say "stop tutoring" to end.
- **/remember** (called /learn before 1.10): the agent looks back over the chat (what you corrected, what failed before it worked) and writes it as short lessons in AGENTS.md, so later runs do not repeat it.

## Picking a model

- The model must support **tool calling**. Either local or cloud models with strong tool calling work well for agent runs.
- Small models do short jobs in one folder well; long jobs over many files or **Ultracode** runs want a bigger model.
- A run takes 5–15 requests, so free models run out fast.

## Safety

- Everything the agent reads (files, sources, web pages) goes to the provider; with a **cloud** model it leaves the computer.
- Use **Never ask** only with folders you trust, after trying the job with approvals. Files and web pages can hold text meant to trick the AI; the approval card is the main safeguard.
- Try a copy of a folder the first time.
`,

  embedding: `**Embedding** lets a notebook find passages **by meaning**, not only by their words. A Vietnamese question still finds the English passage that says the same ("con trỏ hàm" ↔ "function pointers"), so the AI answers right away, searches less, and spends fewer tokens.

## How it works

- Sources are cut into passages of about 400–500 tokens. An embedding model turns each into a **vector** (numbers describing its meaning).
- The question becomes a vector too; the app takes the passages whose vectors are **closest**.
- Search by meaning runs **alongside** keyword search and the results are merged. Keywords still win on exact names (\`std::vector\`, error codes, page numbers).
- Near-identical passages across books are kept once; passages that are only "closest" without being relevant are dropped.

## Turning it on

1. **Manage → Roles**, the **Embedding** card.
2. Pick a **provider** above the table of models (suggestions below). Not listed? Type its name under the table, beside **Not listed?**
3. Click **Use** on its row (or **⋯ → Use this model**). The app tries it at once; a failing model is reported and not saved. **Cloud** providers ask first, as **the text of every source** is sent once, and every question too.

![Confirming before sending sources to the cloud](help:embedding-confirm)

Once on, the card at the top shows the model in use with **Test** and **Turn off**, and the **Passages embedded** card under the table has **Embed all sources now** and a progress bar:

![The Embedding tab while making vectors](help:embedding-tab)

## Making vectors

- **Embed this notebook** (Sources column, *Search by meaning* line): that notebook only.
- **Embed all sources now** (Embedding tab): every source of every notebook, in the background.
- **Nothing:** each question gradually embeds the ticked sources.

The bar: **x of y passages embedded (z%)**; **n sources not read yet** are sources not yet cut into passages (Embed all sources now does them). Passages without vectors are still found by keywords.

The mark beside each source: **green tick** done; **yellow with %** partly; **dashed circle** not yet.

About 24 books (15 million tokens): cloud takes minutes to tens of minutes (paid cloud embedding is fast and inexpensive; free tiers are rate-limited and the app waits); local GPU 15–30 minutes; local CPU hours.

## In a notebook

There is no switch: just ask. The passages sent with a question and the \`source_search\` tool both search by meaning and keywords; citations \`[1]\`, \`[2]\` stay the same. The AI calling \`source_read\` doesn't mean a source isn't embedded: that tool reads text directly, without vectors.

## Which model

| Kind | Where | Notes |
|---|---|---|
| **Cloud multilingual embedding** | API providers or gateways | Fast, accurate for mixed Vietnamese and English material |
| **Local multilingual \`.gguf\` embedding** | **llama.cpp** model folders | Runs privately on this computer and handles cross-language search well |

**English-only** models are nearly useless for Vietnamese questions.

## On your computer (llama.cpp)

![Embedding .gguf files in the model list](help:embedding-local)

- Put embedding .gguf files in **the same folder** as chat models. The app recognises them, so the Embedding tab lists only them; in llama.cpp's **Models** tab they carry an \`embedding\` label.
- The embedding model runs in **its own llama-server**, without pushing the chat model out of memory.
- To keep the GPU for chat: the embedding model's **Load settings** → **GPU offload** → **Layer count…** = **0** → **Save**. Or keep the GPU, run **Embed all sources now** when idle, then set 0.

## Switching, turning off, deleting vectors

- **Switching model** remakes every vector (two models' vectors don't compare). The same model through another provider counts as another model.
- **Turn off:** back to keywords; vectors are kept, so turning the same model on again needs no remaking.
- **Stored** shows the space used; **Delete unused vectors** or **Delete all vectors** free it. About 4 KB per passage, ~200 MB for 24 books.

## Reranker and follow-up questions

- **Reranker** (optional, end of the tab): reorders the ~20 best passages for better accuracy, a little slower. Use a local GGUF reranker model or a provider with \`/rerank\`.
- **Follow-up questions** ("what is it used for?"): the model rewrites them into a few clear queries before searching (8 seconds at most). They show on the **Last reply got … passages** line in Context.

## When something fails

A failing model, no internet, no quota, or **Local only** blocking the cloud: the notebook **falls back to keywords** and answers still work. The error shows on **Last error**. A stuck bar: click **Embed all sources now** again.

Only notebook chats (and the agent searching notebooks) use embedding; Trevs and Studio search by keywords. Whole-book questions still want **Prepare summaries** and **Overview**.
`,

  files: `The AI can make **Word (.docx)**, **Excel (.xlsx)**, **PowerPoint (.pptx)**, **PDF** and text or code files, in ordinary and Trev chats. Just ask: "make a Word report on…", "export this table to Excel", "write 8 slides introducing…". Notebook chats make no files: the AI saves a **note** instead.

The AI runs no code to make files. It writes the content in Markdown and the app builds the file, so accents always come out right and no Office is needed.

## Where files go

- **Ordinary chats:** under the answer, click to download. Deleting the chat deletes them.
- **Trev chats:** in the Trev's **Files** (in bold): preview, edit, go back through versions, download, or **Use as a source** ([Trevs](/help/projects)).
- **Agent runs with a folder:** written straight into the folder; Undo removes them.

## What each kind looks like

| Kind | Style |
|---|---|
| **Word** | A formal document: Times New Roman 12pt, justified, bold headings, plain tables, A4 |
| **PDF** | Like Word, in Noto Sans; missing characters (∀ →, Chinese, Japanese, Korean) come from the computer's fonts |
| **Excel** | One table per sheet; numbers, percentages and dates typed properly; a cell starting with \`=\` is a formula (\`\\=\` is text). Numbers with a leading 0 stay text |
| **PowerPoint** | A layout per slide from its content (cover, section, cards, steps, quote, big numbers, columns, table, code with notes, and timeline, roadmap, cycle, hub, tree, matrix, chart, Venn, quiz and more); the slides' 10 styles (**whiteboard**, **warm**, **fresh**, **pastel**, **earthy**, **bold**, **swiss**, **neon**, **blueprint**, **chalk**); icons and speaker notes |

**Maths** (\`$…$\`) is written as text in Word, PDF, Excel and slides: \`\\forall x\` → ∀x, \`x^2\` → x², \`\\dfrac{a+b}{2}\` → (a+b)/2. Stacked fractions and matrices come out roughly.

## Slide conventions

- Titles 28pt or more, body about 24pt (lists never below 20pt), one font for the deck.
- One idea per slide, about 6 lines at most; long lists split into "(1/2)", "(2/2)".
- Enough text contrast (WCAG AA); the first slide states the goal, the last one concludes, details go in the speaker notes.

Want something else? Say so: "use the neon style", "add a two-column comparison slide", "less text".

## Studio exports

Studio results have download buttons that cost no tokens: Study guide, Summary, FAQ, Key points to Markdown, Word, PDF; tables to Excel, Word, PDF, CSV; flashcards to Excel, CSV; infographics and mind maps to SVG, PNG; slides to PDF, PNG or .zip; videos to MP4. Charts and stat cards become tables or lists; forms and calculators are left out. See [Notebooks](/help/notebooks).

## Limits

- Asked for changes, the AI writes a new version of a file it made (in a Trev, under the same name; elsewhere, a new file).
- Pictures go into Word and PDF only when added with **/Image** in a Trev's editor; no charts yet; maths is text, not Word equations.
- Up to 500,000 characters per file, 50,000 Excel cells, 60 slides. In a PDF, a table row taller than a page is not split.
- Files the AI makes never run by themselves. For scripts (.bat, .ps1, .py…), read the code first.
`,

  interactive: `With **Interactive answers**, the AI can answer with an interface you click right in the chat: charts, calculators, checklists, quizzes… It works in ordinary, Trev and notebook chats. In notebooks and Trevs the AI is nudged to draw one when the documents hold figures, steps, dates or things to compare.

See and try each kind in the [Interactive UI gallery](/help/ui-gallery).

While it is on, the AI prefers an interface for any answer with numbers, steps, options or something to practise; it skips greetings, one-line answers and code you asked for. Small models sometimes still forget; to be sure, ask: "chart the revenue", "make a monthly budget calculator".

## The kinds

| Kind | For |
|---|---|
| **Stat cards** | A few key figures, progress bars, up and down arrows |
| **Chart** | Bar, line, pie; hover for values |
| **Table** | Click a header to sort; long tables get a filter |
| **Calculator** | Sliders or number boxes, recomputed at once |
| **Checklist** | Tick, add, remove items |
| **Cards** | A grid of cards with icons; click one to put a question in the box |
| **Timeline** | Roadmaps, weekly plans, steps |
| **Comparison** | 2–4 options with pros and cons |
| **Places** | A list of places; **Map** opens OpenStreetMap |
| **Form** | The AI asks several things at once; sending puts the answers in the box |
| **Study set** | Levelled flashcards and quizzes, scored |
| **Mind map** | Ideas and branches; drag, Ctrl + scroll to zoom |
| **Tabs**, **Stack** | Several blocks in one frame |

## Buttons in an interface

Buttons like "Make flashcards", a form's send button or **Explain** **send nothing themselves**: they put a question in the box for you to read and send. Only the **latest** answer's buttons work (ticking, flipping and sorting work in any answer).

## In Studio

When on, **Summary**, **Study guide** and **FAQ** can carry interfaces inside each part, using only figures from the sources, checked before saving.

## Turn it off to save tokens

Each message carries about 1,000 tokens of drawing instructions. Not needed? Turn it off in **Settings → Personalization → Interactive answers**. Interfaces in older answers still show.

## Good to know

- The app draws with its own components and **runs no AI code**.
- LaTeX renders properly, quizzes included.
- Ticks, typed numbers and progress last only while the page is open.
- A malformed interface shows *This interface could not be drawn* with the reason; ask the AI to "draw it again". Stronger models are steadier.
- Figures from the AI may be examples only: check before using them.
`,

  models: `Models are managed in two places:

- **A provider's Models tab** (**Settings → Providers**, click the provider): view, test, price, star, hide and add its models. Opening a provider here does not change the one your chat uses.
- **Roles** (**Manage → Roles**, with a count such as **5/9** of roles set): one card per job a model can do besides chatting, showing the model chosen for it, its provider and price, or **Off**. Click a card to open that role; the pills at the top switch roles, **All roles** goes back.

![A provider's Models tab](help:models)

| Role | For |
|---|---|
| **Embedding** and **Reranker** | Notebook search by meaning, and reordering the best passages, see [Embedding](/help/embedding) |
| **Image** | Drawing when you ask in a chat, Trev or agent run |
| **Video** | Short clips when you ask in a chat, Trev or agent run; priced per second |
| **Voice** | Reading notebook podcasts and videos |
| **Vision OCR** | Re-reading blurry/poorly scanned PDF pages or handwritten sections (**Re-read with vision**), plus vision fallback for auto-cropping PDF diagrams in Studio Slides & Video. Default **Same as chat** |
| **Title** | Naming a chat after its first answer, in the chat's language. None picked (or **Turn off**): a chat is named after its first line. Chats you renamed keep their name |
| **Decision** | A decision model (such as Jev) that answers with a choice instead of text: Auto, notebooks, agent commands and the secret check ask it, see **The decision model** below. None picked: all of them work as before |
| **Agent · Plan** | Read-only planning and error-recovery rounds in 2-phase **Plan → Execute** (\`exit_plan_mode\` / \`enter_plan_mode\`), active in Agent mode only with an independent **Planning effort** control (configured here or inline in \`EffortPicker\`). Default **Same model** (or when it matches the chat model, runs in one phase with full cache) |
| **Agent · Subagent** | The subagents the agent gives jobs to, readers and the ones that change files, plus a **Browser** tab inside **Roles → Agent** to pin an optional model specifically for \`mode: "browser"\` UI/web/game testing subagents (when unset, \`mode: "browser"\` falls back directly to the run's execution model). General subagents default to **Same as chat model** (one effort level lower for readers); **⋯ → Add as another one** sets several, and the agent picks one per job; a model you name in the task wins |

A role page has a table like the provider's (icon, name, context, price, test, a **Use** button, and a **⋯** menu with **Use this model**, **Test**, **Settings** and, on the model in use, **Turn off**). Its provider box also has **sub providers**: a saved address and key of their own (**OpenAI-compatible** or **Google SDK**; on Voice also **HeyGen**; on Decision only the decision APIs below). A model the provider does not list can be typed under the table.

![The Roles page](help:models-agent)

## Each row of a provider's Models tab

- **⭐** marks a model you trust: it goes to the top and **Auto** picks it first.
- **Context:** the model's whole context limit ([Tokens and context](/help/context)).
- **Price in / out:** click it to type a price, see below.
- **Test** column: the last test's result.
- **The ⋯ menu:** **Chat with it** (a new chat), **Test** (a short message), **Settings** (its own system prompt and parameters: temperature, top_p, max length…), **Load settings** (llama.cpp), **Hide from the model list** (kept, but not offered in chats nor by Auto; hidden models sit at the bottom, labelled **hidden**) and **Remove from this app**.
- Above the table: **Reload** refreshes the list, **Test all** tests it (llama.cpp: **Test loaded**), **Add model** adds an ID the provider does not list. The **⋯** button beside them has **Defaults for all models** (the system prompt and parameters every model of every provider starts from) and **Import all** (brings back removed models and shows hidden ones).

## Search, filter and remove

- **The filter box:** several words in any order (\`chat mini\`), \`-word\` to exclude (\`cloud -free\`).
- **Filter tags:** **Starred**, **Hidden**, **Vision**, **Free**, **Customized**, **Added by hand**, **Failed**, each with a count. Click one to include it, again to exclude it, once more to clear it. They combine: **Vision** and **Free** included with **Hidden** excluded lists the free vision models you did not hide. **All** clears them.
- The **⋯** button at the top also hides, shows or removes **every filtered model**, other pages included. The table shows 20 per page.
- **Hiding** differs from **removing**: a removed model disappears everywhere and **Reload** doesn't bring it back. The **Removed** button above the table lists them: **Restore** one, or **Bring all back**.

## Prices and Auto

Click a model's price (or **Add a price**) in the **Price** column, on a provider's Models tab or a role's table: **Input**, **Cached** and **Output** in USD per 1M tokens, and for picture models also a price **Each** picture. **Save** keeps it; empty boxes remove it. Faded numbers are the provider's own prices, which yours replace. The Usage page counts cost with these prices.

**Auto** picks a model per message in this order:

1. Starred ⭐ models.
2. Hard work (code, proofs, reasoning, reasoning **high**): stronger models first (names like *pro*, *opus*, *sonnet*, *max*; *flash*, *mini*, *lite* lose points).
3. Everyday work: **cheaper** models first; short questions favour small fast ones.
4. Models without a price count as mid-priced. For Auto to use a free model first, give it price 0.
5. With a **decision model** (Decision tab), Auto asks it what the message needs instead of guessing from keywords, and how hard it is, for the reasoning effort when you left it unset.

## The decision model

A **decision model** (TypeSafe's *Jev*, Google's *gemini-decision-1* / *gemini-decision-2* and newer Google decision models auto-listed from \`models.list()\`, or one pulled into Ollama) writes no text: it answers a question with a choice, a probability or a level, in about a second and for a tiny price. Pick one on **Roles → Decision**. Saving asks it a sample question first, so a model that cannot answer is refused then.

| Where it runs | What to pick |
|---|---|
| **9Router** | The provider itself: it answers at \`/v1/systemone\` (*Jev 1.13*) |
| **TypeSafe, OpenRouter, Vercel, DigitalOcean** | **Add a sub provider…** → **System One**, with their address (\`https://api.typesafe.ai/v1\`, \`https://openrouter.ai/api/v1\`…) and key |
| **Ollama on this computer** | **Ollama (System One)**, \`http://localhost:11434/v1\`, no key: nothing leaves the computer |
| **Vercel AI Gateway, OpenAI** (\`/decisions\`) | **Decisions, OpenAI style** |
| **Google** | Your Google Gemini provider, or **Google Decisions**, models \`gemini-decision-1\`, \`gemini-decision-2\` (plus newly listed decision models) |

An address that already ends in \`/systemone\` or \`/decisions\` is used as typed. The decision APIs show only on the Decision tab (HeyGen only on Voice).

What it does:

- **Auto:** what the message needs (code, reasoning, a quick answer, anything else) picks the model; how hard it is sets the reasoning effort when you left it unset (*hi* → off, a proof → high). Both in one request.
- **Notebooks:** when it judges that the passages found do not answer the question, the AI searches again in other words before saying the sources do not cover it.
- **Agent (off by default):** built-in rules read the command first, with no model: a dangerous one always asks; one that only looks, and the project's own tests, build and dev server, run by themselves in **Ask only for commands**, marked *auto-approved* (the switch **Run low-risk commands without asking** in **Settings → Tool permissions**). With **Ask the Decision model about unclear commands** on, in the same place, what the rules cannot tell goes to this model too, up to 3 seconds more for each command.
- **Secrets:** before a message goes to a cloud model, one holding an API key, private key or typed-out password asks **Send what looks like a secret?** first. Keys are found by their shape; a decision model on this computer (Ollama) checks the rest too. A cloud decision model is never sent the text for this.

If it fails or takes over 3 seconds, each of these does what it did without one. Its tokens show on the **Usage** page as **Decisions (Auto)**. With one picked, Auto and notebook messages take about a second longer. Chats running on a **local provider** automatically skip cloud Decision (and other cloud helper) calls unless the helper itself runs locally.

## Icons

The app guesses a model's icon from its name (\`gemini…\` → Gemini), else a robot. To change it:

![Picking a model's icon](help:icon-picker)

Click the icon beside the star → **Logos** (company logos, with search) or **Emoji**; **Auto** returns to the guess. A **provider's** icon: Settings → Providers, click the icon left of **Name**.

## llama.cpp: models on your computer

Pick the **llama.cpp** provider to run \`.gguf\` files. The app starts \`llama-server\` when needed and stops it with the app.

1. Install llama.cpp (e.g. \`winget install ggml.llamacpp\`). With the desktop installer, put llama.cpp in the \`bin\` folder of the llama folder chosen at install (see Settings → **Storage**).
2. On llama.cpp's Models tab: **Add folder…** for the folder of \`.gguf\` files, pick the **GPU**, save. Set \`llama-server.exe\` with **Browse…**.
3. A model loads when you chat or click **Load** (with %). The strip over the chat box has **Load / Unload** and **Load settings**.
4. **Load settings:** context, GPU offload, batch, Flash Attention, KV cache…
5. With an NVIDIA card, use the CUDA build for speed.

The **llama.cpp only** parameters (Top K, Min P, Repeat penalty) are used by llama.cpp alone.

## stable-diffusion.cpp: pictures and videos on your computer

Draws, edits pictures from the original and makes clips with model files you download. Nothing leaves the computer and no picture costs money.

1. Settings → Providers → **stable-diffusion.cpp** → **Install**. The app picks the build for your card (about 1 GB with NVIDIA, 33 MB with others) and keeps it in its data folder. The desktop app's first start offers it too.
2. A build of your own instead: open **Use a build of my own** and pick its \`sd-server.exe\`. On macOS and Linux this is the only way.
3. **Add a model** and pick its files, usually three: the model, its text encoder and its VAE. The model's page on Hugging Face says which ones. Steps, CFG and sampler are filled in from the file name for models the app knows (FLUX.2 and FLUX.3 Klein, Qwen-Image, Z-Image, Wan, FastWan, LTX, MiniMax-H3); check them against the model's page.
4. Choose it under **Roles → Image** or **Video**, then **Test**.

- **LoRA:** one per model, e.g. a turbo one; set its steps, CFG and **Sigmas** as its page says.
- **Editing pictures** needs a model that can edit; Qwen-Image also needs the **Vision part of the encoder (mmproj)** file (**Add a file…**).
- One model runs at a time, and changing between them loads files again. Memory is freed after 5 minutes without work, or with **Stop**.
- Pictures are about 1 megapixel. For clips on an 8 GB card, start with 480p and a few seconds. Wan 2.2 5B and FastWan are made for 720p and look clearly worse below it: use 480p to try a prompt, 720p for the clip you keep. FastWan is quick but may turn a drawn picture into real people: say the style in the prompt ("2D anime style"), and expect less than from cloud models.
- **It fails?** Open **sd-server log** on the same page. The usual reasons are too little memory or a wrong text encoder or VAE.

## Tips

- Star 2–3 models you use; leave everyday chats on **Auto**.
- You can switch model mid-chat within one provider; the new one gets the whole history.
- A model failing? Click **Test** on the provider's Models tab for the reason ([Troubleshooting](/help/troubleshooting)).
`,

  privacy: `Trev LLM shows you **where your messages go** and lets you block it.

![The Privacy tab in Settings](help:privacy)

## Local and Cloud

- **Local** (green shield): runs on this computer, nothing leaves it.
- **Cloud** (orange cloud): sent over the internet to the company providing it.

The label comes from **Where it runs** when adding a provider. Online companies (OpenAI, Gemini, Claude, OpenRouter) are always cloud; **9Router counts as cloud** since it forwards to online models. The Privacy tab lists "Where your providers run"; fix mistakes on the Providers tab.

The line under the message box always says where a message goes. Sending attachments, or opening a Trev chat with sources, with a cloud model **asks first** (you can tick **Don't ask again** for file sends and turn the prompt back on anytime in **Settings → Privacy**). You can also switch between cloud providers mid-chat (e.g. from a paid API key to a cheaper or free cloud gateway) while silent **Local ↔ Cloud** mixing remains blocked.

## Local only

- **The whole app:** Settings → Privacy → **Local only mode**. The server refuses every request to a cloud provider, including embedding, pictures, voices, chat titles and the agent's web tools.
- **One Trev:** the **Local only** switch on the Trev's page. A chat that used a cloud model can't move into a local-only Trev.
- **Local-model chats:** whenever a conversation uses a local provider (llama.cpp, Ollama, or any Local-labelled provider), helper calls (**Decision**, **Title**, Git commit message drafting, search rerank, and cloud \`Agent · Plan\` / \`Subagents\` defaults) automatically stay off cloud models too.

## Your profile

Your name and bio go **only to local models**, unless you turn on **Share profile with cloud models**. Tone, emoji, format choices and the system prompt are always sent. See [Personalization](/help/personalization).

## The agent and the web

Whatever the agent reads goes to the provider. Its web tools ask per domain (except under **Never ask**); search terms and page addresses leave the computer. See [Agent](/help/agent).

## App lock

Settings → Privacy → **App lock**: set a password (6 characters or more). The app and its API open only with it; restarting the server locks again. **Lock app** is also in the **Manage** menu.

- The lock **does not encrypt** data on disk; use Windows BitLocker / Device encryption.
- Forgot it? Run in the project folder:

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## How data is deleted

- Deleting a chat, message or Trev deletes attachments nothing else uses; SQLite overwrites the freed space.
- Uploads never sent are deleted after 1 day.
- API keys are stored on the computer (not encrypted) and never sent back to the browser (and are never written into SQLite session tables).
- Pictures from other websites in an answer load only when you click **Load**.
- See and move where data is kept—and optionally clean persisted subagent sessions or web research jobs—in Settings → **Storage**.

## Suggestions

- Private documents: a **Local only** Trev + llama.cpp or Ollama.
- Everyday work: cloud for quality, but watch the "where it goes" line under the box.
`,

  personalization: `Personalisation lives in three **Settings** tabs: **Profile** (who you are), **Personalization** (how the AI writes) and **Appearance** (how the app looks).

## Profile

Name, picture, email and **bio** (work, interests, how you like answers). The AI uses it to answer the right person.

- **Profile on/off** under the message box turns sending it on or off.
- **Cloud** models get it only when allowed in Settings → Privacy ([Privacy](/help/privacy)).

## Personalization

![The Personalization tab](help:personalization)

Applies to **every chat and model**, at once:

| Setting | Adjusts |
|---|---|
| **Base style and tone** | The overall voice |
| **Warmth**, **Enthusiasm** | How warm, how upbeat |
| **Emoji** | How often emoji appear |
| **Visual answers** | Tables, diagrams, worked examples |
| **Headers and lists** | Headings and bullets instead of paragraphs |
| **Interactive answers** | Charts, calculators, quizzes in the chat ([Interactive answers](/help/interactive)); off saves ~1,000 tokens per message |

**Reset** restores the defaults.

> To give directions in words (how to address you, how to answer), write a **system prompt**: **Defaults for all models** (linked at the bottom of this tab), or a model's Settings. When it conflicts with the choices above, **the system prompt wins**.

## Appearance

- **Colours:** presets for light and dark (**Default** is a cool grey with one soft blue accent), or your own background, text and accent.
- **Font:** **Default** is Geist (with full Vietnamese accents); pick one installed on the computer or paste a Google Fonts link.
- **Text size:** scales text and spacing across the app, saved in this browser.
- **A background picture or video** for the whole app, with **Blur** and **Dimming** to keep text readable. A video plays on a loop without sound; it pauses while the tab is hidden, and stays still if your system is set to reduce motion. The **Show** switch flips between it and the default background without deleting it; the **Manage** menu's **Background picture** (or **video**) item does the same in one click.
- **Side panels** (the chat list, the right panel, the agent's run panel, a Trev's and a notebook's columns) are frosted glass: the picture or video shows blurred behind them.
- **Lite mode**, for slow computers: no animations, transitions or frosted glass, and a background video stays still. Surfaces get less see-through so text stays readable. The app also follows your system's *reduce motion* setting.
- **Agent notifications** (on by default): when an agent run finishes, asks you something or waits for your OK while you are in another tab or app, a system notification shows (in the browser and in the desktop app), with a short tone you can turn off under **Sound**. Clicking one in the browser opens that chat. **Send a test** shows one now. A browser asks once whether the site may notify; if it was refused, allow it in the site settings.
- **Mascot pet** (on by default): Trev the banana cat sits animated on top of the chat bar with six states (idle, blink, thinking, working, happy, sleepy), reacting to typing, AI work, completion, idle time, and clicks (click to pet); pauses in Lite mode and reduced motion. Toggle it here or from the chat box's **+** menu.
- Stored in this browser only; it doesn't affect the AI.

**Light / dark:** **Manage → Theme** (Light, Dark, System), or the **Dark mode / Light mode** button at the top of Settings.

## Not the same as a Trev's Instructions

Personalization applies to **every chat**. A [Trev](/help/projects)'s **Instructions** apply only to that Trev's chats and should be about the work. Both can be used together.
`,

  mcp: `**MCP** (Model Context Protocol) plugs outside tools into the AI: read a folder, look things up, call a service… Each MCP server provides a set of tools the model can call.

Go to **Manage → Tools → MCP**. Tools are only given to the AI while **Tools** is on in the message box, and the model must support tool calling. Notebook chats never use MCP servers (they answer strictly from their sources).

## Adding a server

The page lists dozens of ready-made servers, grouped like the Providers page:

- **Search:** Tavily, Exa, Brave Search, Serper, You.com, Jina AI…
- **Research & study:** arXiv, Semantic Scholar, OpenAlex, PubMed, Crossref, Wikipedia, Consensus, Microsoft Learn…
- **Browser:** Playwright, TinyFish.
- **Apps:** Notion, GitHub, Todoist, Airtable, Dropbox, Make, meeting notes (Fathom, Fireflies, Otter.ai…)…
- **Design & web:** Canva, Miro, Figma, Gamma, draw.io, Excalidraw…
- **Developer:** Supabase, Vercel, Sentry, Netlify, Stripe…
- **Data & analytics:** Amplitude, Mixpanel, PostHog…
- **Sales & marketing:** Mailchimp, Semrush, Ahrefs, Intercom…
- **Finance:** Alpha Vantage, TradingView, Ramp…
- **Video & media:** Runway, Descript, OpusClip…
- **Travel, jobs & more:** Kiwi.com, Indeed, Upwork, Strava…
- **On this computer:** a folder (Files), Memory, Sequential thinking.

Most are servers on the web: sign in after adding them; a few need nothing at all (draw.io, Excalidraw, Microsoft Learn…).

- Click a server not added yet (the **+**): its command or URL is filled in, so you only paste its API key (**Get one** links to where) or pick a folder, then **Add**.
- A server you added shows its number of tools: click it to turn tools on or off, edit or delete it.
- Servers outside the list are under **Custom**.
- Click a group's heading to fold it away; the page remembers it. The **Groups** filter shows only the groups you tick.

## Searching the MCP Registry

Type in the search box: the list above is filtered, and an **MCP Registry** section below shows the official directory of public MCP servers. Click a result to add it like a listed server: fill in only the keys it needs. The registry searches names only, so type one word ("notion", "zotero"). Anyone can list a server there: check its **By …** line and its page before adding it. In Local only mode the registry is not searched.

For any other server, click **Custom server**:

![The Add MCP server dialog](help:mcp-add)

- **Name and icon:** your name for it (left empty, it is named after its package or host). A server from the list keeps its own logo. One under **Custom**: click the icon box to pick a logo, an emoji or a picture of your own (**Image**: upload one, or paste its https address); after adding, click the icon at the top of its details.
- **On this computer:** paste the whole command line as the server's page gives it, such as \`uvx arxiv-mcp-server\`; put a path with spaces in quotes. **On the web (URL):** paste its URL (Streamable HTTP), with headers if needed. A URL pasted in the command box switches to URL by itself. A server that needs a sign-in (such as Notion, \`https://mcp.notion.com/mcp\`) shows **Sign in** on its card: sign in on the page that opens, then come back; the app keeps the sign-in.
- **Environment variables / Headers:** click **Add a variable** (or **Add a header**), then fill in its name and value. When editing, saved values are not shown; left empty, they stay.

Have a Claude Desktop-style config? **Import JSON** and paste the \`mcpServers\` block. **Recheck** tests the connections again.

> Example: let the AI read a folder: Command \`npx -y @modelcontextprotocol/server-filesystem "C:\\Docs\\Study"\`. (The **Files** server under On this computer does this ready-made.)

## Permissions

Each time the AI calls an MCP tool, a card appears above the message box (click or press a number key, then **Confirm**): **Allow** (this time), **Always allow** (from now on), **Deny**, or type in the last line to say no and why: the AI reads it and does it that way instead. The same card asks before a picture or a video is made. See and remove "Always allow" tools in **Settings → Tool permissions**.

## Safety

- stdio servers run **with your rights**. Only add servers you trust, with the smallest folder access needed.
- What a tool returns can hold instructions meant to trick the AI. Read the card before choosing Always allow.
- The tool list is sent with every message, so it **takes context** (the *MCP tools* row). Turn **Tools** off when not needed, or open a server's tool list on its card and switch off the tools you don't use (**All on** / **All off** for the whole server): they are no longer sent.
- **Load tools when needed** (**Settings → Tool permissions**, on by default) sends the app's own large tools (Studio, notebook writing, files, pictures) as a name and one line; the AI reads the arguments when it needs one (step **Loaded tools**). Turn it off if a small local model gets confused. MCP tools with long arguments are always sent this way.

## Web search engines

The **Web search** tab picks the engines that an Agent's \`web_search\` and a notebook's source search use, for each kind: **Web**, **News** and **Academic**.

![The Web search tab](help:web-search)

- They are tried **in order** (the arrows move one): when one is out of credit, its key is refused, it fails or it reaches its **Daily limit**, the next is asked. The answer says which engine gave it, and each row counts its searches today.
- **DuckDuckGo** is free and needs no key, but often turns programs away: keep it last.
- To add an engine with a key (Tavily, Exa, Brave…), add its server in the **MCP** tab, then pick its search tool under the list. **Hide from direct calls** keeps the model searching only through \`web_search\`, so the order and limits hold.
- **Academic** has Semantic Scholar, arXiv, OpenAlex (needs its free key), Crossref and PubMed; the ones that are on are all asked and their papers merged. Your email, if you give it, is sent only to Crossref and Unpaywall (to find open PDFs). Keys stay on this computer and are never shown again.
- **News** is offered to the model only once an engine is in its list.
`,

  skills: `A **skill** is a routine you teach the AI: a folder with a \`SKILL.md\` describing how to do one kind of job (e.g. summarising meeting minutes in your template), with scripts or documents if needed.

Go to **Manage → Tools → Skills** (the filter box finds one by name or description):

![The Skills tab](help:skills)

## Adding skills

**Create** (top right) holds every way in:

- **Create with the Agent:** opens the Agent with "Make a skill that …" in the box; finish the sentence and send.
- **Write it yourself:** a form with **Name**, **Description** and **Instructions**, so there is no front matter to type. **Add file** makes a reference, a script or an asset in its folder (\`references/\`, \`scripts/\`, \`assets/\`) and opens it to write, or uploads files from your computer into one. **Create** opens the new skill's page.

  ![The Write it yourself form](help:skill-form)

- **Upload a .zip:** one or several skills (up to 50 MB).
- **Upload a folder:** one skill folder, or a folder of several (up to 100 MB).
- **Drag and drop:** drop a \`.zip\` or a skill folder anywhere on the Skills tab to install it.
- **Ask the Agent:** "make a skill that turns my meeting notes into a report". It writes \`SKILL.md\` (and scripts if needed) into Manage → Tools → Skills, turns it on, and tests the scripts with \`skill_run\` until they work. It asks first when approval is **Ask**, and won't overwrite a skill of the same name unless you tell it to.
- A skill with the same folder name **replaces** the old one (the message then says **Updated**). \`node_modules\`, \`.git\`, \`__pycache__\`, \`.venv\` are skipped.

## Layout

\`\`\`text
meeting-notes/
  SKILL.md        <- required
  scripts/        <- optional
  references/     <- optional
  assets/         <- optional
\`\`\`

\`SKILL.md\` starts with front matter:

\`\`\`text
---
name: meeting-notes
description: Turns a raw meeting transcript into decisions, action items and owners. Use when the user pastes meeting notes or asks for a summary of a meeting.
---
Summarize the transcript as: Decisions, Action items (owner, due date), Open questions.
\`\`\`

**\`description\` matters most:** the AI sees only the name and this line to decide whether to use the skill. Say **what it does** and **when to use it** ("Use when…"). A missing or too-short description is flagged on the skill's page.

Two optional lines set where and how it is used (the skill's page changes them too, without touching the file):

- \`scope: chat\`, \`agent\` or \`both\`: where it is offered. Without it, a skill with a \`scripts/\` folder is **Agent only** and the others are **Chat & Agent**.
- \`manual: true\`: **Manual only**, it stays out of the prompt and loads only when you type \`/name\`. Good for big skills you call now and then: they cost no context until used.

## Availability

On a skill's page, or under **Available in** in its **⋯** menu, **Availability** picks **Chat & Agent**, **Chat only** or **Agent only**, and the **Manual only** switch. The list shows each skill's scope, a **Manual** label and a **Scripts** label. Typing \`/\` lists only the skills allowed where you are (a chat or an agent run). In a chat the skill's \`SKILL.md\` and references are read; its scripts run only in Agent runs.

## Using skills

- Type \`/\` and pick one, or type \`/meeting-notes\` directly. **Tools** must be on (in a notebook chat, only skills you explicitly name with \`/skill-name\` are loaded, and **Tools** lets them read their extra files).
- The AI reads the skill with \`skill_read\`. Only the **Agent** runs its scripts, with \`skill_run\` (python, node, powershell, bash, cmd; the working folder is the skill's); a plain chat does what it can without them and tells you to use the Agent.
- Skills are listed under **On** and **Off**. A skill's **⋯** menu: **Use now** (a new chat, or the Agent for an Agent-only skill, with \`/name\` in the box), **Edit with the Agent** (opens the Agent with \`Edit the skill \"name\": \` in the box: say what to change; it rewrites only the files it changes, with \`skill_write\`), **Edit manually** (the same form as Write it yourself, its files listed to add, replace or remove; any text file can also be edited from the **Contents** tab's pencil), **Download** (a .zip to keep or share), **Replace with a .zip** (a new version goes in the same skill, whatever its folder is called), **Available in**, **Turn off** / **Turn on** and **Delete**.
- The app comes with four skills. **trev-search-lite** (quick everyday answers, searching only when the answer may have changed) is put in once on the first start. The others wait under **Suggested**, where **+** adds one: **trev-brainstorming** (distinct ideas, each with a first step), **trev-perspective** (several viewpoints on a question, without a verdict unless asked) and **trev-prompt** (write, split, shorten or grade a long prompt for another AI). A folder you already had with the same name is kept. A deleted one goes back under **Suggested**.

## Permissions

Reading a skill's files doesn't ask. **Running a script always asks** (**Allow / Always allow / Deny**). Only install skills you trust: scripts run with your rights.

## Tips

- One skill, one job, a description of one or two sentences.
- Turn off skills you don't use, or make them **Manual only**: the skill list takes context too (see the **Skills** row of [Context](/help/context)).
- Jobs you repeat every week (reports, reviews, template emails) make good skills.
`,

  troubleshooting: `Common situations and what to do.

## A model doesn't answer or shows an error

1. Click **Test** on the provider's Models tab for the reason.
2. Usual causes: **a wrong or expired key** (Settings → Providers, paste it again, **Save**, **Test connection**); **no quota or credit** (check the company's page); **no internet** (no green **Online** dot over the chat box; cloud providers are locked).
3. Try another model of the same provider, or **Auto**.

## No models listed

- Click **Reload** on the provider's Models tab.
- Check the provider's **Base URL** (usually ending in \`/v1\`), then **Test connection**.
- 9Router or Ollama must be **running**. llama.cpp needs a folder of \`.gguf\` files added.
- OpenAI's and Gemini's lists leave out models that can't chat.
- Removed a model? Click **Removed** above the table on the provider's Models tab.

## An answer stops halfway

The yellow box under it gives the reason:

- **Cut off (output limit):** the output limit or a full context. Raise **Max tokens** in the model's Settings, or **/compact**. **Continue** asks the model to go on.
- **Connection closed:** the provider closed the connection midway. The app already asked to continue twice; click **Continue** or **Regenerate**.
- **Content filter:** the provider's filter blocked it. Rephrase or switch model.

## Tools, skills or the agent don't work

- Turn **Tools** on. The model must support **tool calling**.
- An **Allow / Deny** card waiting? The AI waits until you choose.
- The agent stopped early: check the **Cost** tab (it may have hit **Limits**), then **Continue**.
- No Undo for the agent: it needs **Git** (the Agent page's Undo section says so); folders over 20,000 files or 500 MB can't be snapshotted.
- \`web_search\` finds nothing: DuckDuckGo may block bursts of searches; try again in a few minutes, or add a search engine with a key (Tavily, Exa, Brave…) in **Manage → Tools → Web search** (see [MCP](/help/mcp)).
- A skill doesn't show after \`/\`: it may be **Chat only** or **Agent only** for the other mode, or switched off (Manage → Tools → Skills).

## Cloud providers refused

**Local only** may be on (for the app in Settings → Privacy, or for the Trev). Turn it off or pick a local model ([Privacy](/help/privacy)).

## A Paid key stops or asks before sending

That is its [guardrails](/help/context):

- **Daily token limit reached:** **Allow once** sends this one request; the limit starts again tomorrow. Raise it on the provider's **Guardrails** tab.
- **Send ~N tokens?:** the prompt is bigger than **Large prompt confirmation**. Send it, or start a new chat or /compact.
- **Auto** never picks the key, and chat titles or summaries don't run on it: **Manual pick only** is on. Pick its model yourself, or switch that off.
- The agent stops after a few steps: the key's **Default Agent limits**, or the **Loop & burst guard**.

## Forgot the app lock password

\`\`\`bash
pnpm --dir server reset-lock
\`\`\`

## The app's port

| How it runs | Port |
|---|---|
| **Desktop app** (installer) | 7333 |
| **Trev LLM.bat** / \`pnpm app\` | 7331 |
| \`pnpm dev\` | 7331 (page) and 7332 (API) |

- If the port is busy, the desktop app and \`pnpm app\` move to a free one and keep it (in \`%APPDATA%\\trev-llm\\config.json\`). That once, settings kept in the browser (appearance, profile) reset; chats, notebooks and models stay.
- \`pnpm dev\` stays on 7331; change the API port with \`API_PORT\`.

## "This interface could not be drawn"

The AI wrote a malformed interface. Ask it to "draw it again", use a stronger model, or turn off **Interactive answers** ([Interactive answers](/help/interactive)).

## A podcast won't record

- **"No voice model is picked":** pick one under **Roles → Voice**, then **⋮** → **Record again** (the script is kept).
- **Gemini says "should only be used for TTS":** the line was too short; try again or use **edge-tts**.
- **Error 429:** the app waits and retries. Gemini's free tier has few calls; 9Router's edge-tts is free.

## Pictures fail

- Gemini's free tier makes no pictures: use a paid key or a 9Router picture model.
- A model that refuses the picture size is retried without it.

## Scanned PDFs are slow

- Scanned and broken-font PDFs attached to ordinary chats or added to Trevs are also read automatically by OCR (for images in a chat, attach them directly for vision models).
- Pages are read in parallel (using native Tesseract if installed, otherwise the built-in WASM worker). Closing the app resumes later.
- If a version with selectable text exists, use it; for poor scanned pages, open the file/source and use **Re-read with vision**.

## Still stuck?

Open a new chat, reload the page (F5), or restart the app. Data lives in the data folder (Settings → **Storage**), so restarting loses no chats.
`,
};
