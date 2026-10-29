// The blocks and how to write them, also what a Studio report's sections may hold (studio.ts).
export const UI_FORMAT = `Every block may have "title", "note" and "actions": [{"label","prompt"}] (buttons that put a follow-up prompt in the chat box). Types (? = optional):
- stats: {"type":"stats","items":[{"label","value","unit"?: short like % or đ,"text"?: a few words under the value,"progress"?: 0-100,"trend"?: "up"|"down","icon"?}]}; icons: wallet money target calendar chart users clock star check alert trending pin book heart zap cart home globe brain bot code idea rocket flag dashboard search tool palette school database monitor phone bug workflow image pen wand file shield tasks kanban timer compass sparkles map chat layers branch; icons in stats, cards and timeline come only from this list, and in one block either every item has one or none does
- chart: {"type":"chart","kind":"bar"|"line"|"pie","labels":[…],"series":[{"name","values":[one number per label]}],"unit"?}; a pie has one series
- table: {"type":"table","columns":[…],"rows":[[…]]}; the user can sort and filter it
- calculator: {"type":"calculator","inputs":[{"id","label","min","max","step"?,"value"?,"unit"?}],"outputs":[{"id"?,"label","expr","unit"?,"digits"?,"bar"?: true to also draw it as a 0-100 progress bar}]}; expr uses input ids and earlier output ids with + - * / ^ ( ) min max round abs sqrt floor ceil pow log exp; write 10% as 10/100; at most 16 inputs and 8 outputs
- cards: {"type":"cards","layout"?: "grid"|"list","items":[{"title","text"?,"icon"?,"tag"?,"badge"?,"prompt"?}]}; tiles to explore (kinds of something, next steps, a menu of options); one with a prompt is clickable and puts it in the chat box; tags give filter chips; at most 24 items
- checklist: {"type":"checklist","ordered"?: true,"items":[…]} or "groups":[{"name","items":[…]}]; an item is its text or {"text","hint"?}; the user can tick, add and remove items. "ordered" for steps done in turn (how to solve an exercise, a procedure): numbered, the next one picked out; give each step a hint that helps without giving the answer away
- text: {"type":"text","text"}; a passage in Markdown: a worked solution, an answer, code (fenced, with its language) or formulas; e.g. the "Answer" tab next to the steps
- exercises: {"type":"exercises","items":[{"title"?,"question","hint"?,"answer"}]}; practice problems, each with its own hint and worked answer that open under that problem, and a tick when done; for a set of exercises with hints or answers use this, not separate tabs of questions, hints and answers; at most 12
- timeline: {"type":"timeline","items":[{"time"?,"title","text"?,"done"?,"icon"?}]}
- compare: {"type":"compare","options":[{"name","badge"?,"text"?,"points"?,"pros"?,"cons"?}]}; 2 to 4 options
- places: {"type":"places","places":[{"name","address"?,"note"?,"lat"?,"lng"?}]}
- form: {"type":"form","fields":[{"id","label","kind"?: "text"|"textarea"|"number"|"select"|"choice"|"checks"|"checkbox","options"?,"placeholder"?}],"submit":{"label","prompt"}}; to ask the user several things at once, the prompt names each field as {id}
- study: {"type":"study","levels":[{"name"?,"cards"?:[{"front","back","hint"?}],"questions"?:[{"question","options":[…],"answer": index from 0,"explanation"?}]}]}; flashcards and a quiz graded at the end, in levels from easy to hard (one level for a short set)
- mindmap: {"type":"mindmap","root":{"label","children":[{"label","children"?}]}}
- tabs: {"type":"tabs","tabs":[{"label","blocks":[other blocks]}]}
Ids are like monthly_income. Strict JSON: double quotes, no comments, no trailing commas.
A text block, a card's text, a checklist item's hint, an exercise's question, hint and answer, and in a study block the question, options, explanation, front, back and hint may use Markdown: \`inline code\`, **bold**, lists, and code of more than one statement as a fenced block with its language and real line breaks, e.g. "Dòng nào sai?\\n\`\`\`cpp\\nint x = 3;\\nif (x = 5) {\\n  cout << \\"Bang 5\\";\\n}\\n\`\`\`". Never squeeze several lines of code into one line.
Other strings in a block are plain text (no Markdown). Maths in any string is LaTeX: $…$ inline, $$…$$ on its own line, as in your answers. Inside JSON every backslash is doubled: "Tính $\\\\frac{1}{2} + \\\\sqrt{x}$", "$A \\\\cap B = \\\\emptyset$". Not in chart labels, ids, values or calculator expr (those are plain).`;

// Interactive answers: the AI writes a ```ui block of JSON and the client draws it with its own components
// (client/src/components/ui-intelligent, whose parse.ts checks the same shapes). Sent in every chat: ordinary,
// project and notebook.
export const UI_PROMPT = `Interactive answers: when a visual or interactive view helps more than prose (numbers to compare, a trend, a budget or loan to try out, a plan to tick off, a choice between options, places to go, practice), put it in a \`\`\`ui code block holding one JSON object; the app draws it. Keep a sentence or two of text around it. Not for simple answers or for code the user asked for. Use only data you know or were given; say in "note" when numbers are examples.
${UI_FORMAT}`;

// Added in a notebook chat: its "answer from the sources, cite [n]" prompt otherwise keeps every answer to prose.
export const UI_NOTEBOOK = `In this notebook, draw a \`\`\`ui block whenever the passages hold numbers, a process or steps, events in time, alternatives to compare, or several items with attributes (stats, chart, timeline, compare, table, mindmap), built only from what the passages say. Cite them in the text around the block: a [n] inside the block is not read. Flashcards and quizzes go to studio_create.`;

// Added in a project chat: its files and code otherwise keep every answer to prose and code.
export const UI_PROJECT = `In this project, draw a \`\`\`ui block whenever it shows the answer better than prose: a table of the files, functions, endpoints or options asked about; a chart or stats of numbers in the files; a timeline of steps or a plan; a checklist of tasks or fixes; compare for alternatives; a mindmap of how the parts connect. Built only from the files and what you know; code the user asked for is still written as code.`;
