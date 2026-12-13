import type { Entry } from '../tools/index.ts';
import { fn } from './projects.ts';

// How to write maths, in interface blocks and in Studio's texts alike (studio.ts).
// Not code and not maths: models put a drug's name in `backticks` and "500 mg" in $…$, drawn as code and as a formula.
export const PLAIN_WORDS = 'Backticks are for code only (a function, variable, command, file name or line of code), never for the names of drugs, diseases, people, places or other things, which stay plain words. A number with its unit stays plain text (500 mg, 4 g/day, 12–24 hours); $…$ is for formulas and symbols.';
export const MATH_STYLE = `Maths is always LaTeX inside $…$ or $$…$$, as in your answers, never bare text: $x^2 + 2x - 3 = 0$, not x^2+2x-3=0 or x² + 2x − 3 = 0; $\\sqrt{2}$, not sqrt(2) or √2. Inline $…$ is for a symbol or a short expression inside a sentence ($x^2$, $O(n)$, $\\Delta \\ge 0$). A formula with a fraction, a sum, an integral or a root over several terms, one longer than about 12 symbols, and every formula the reader must remember go on a line of their own as $$…$$, with a line break before and after, so the app shows them large and centred; the sentence before ends with a colon, e.g. "Transmission speed:\\n$$v = \\dfrac{f \\cdot b}{n}$$\\nwhere $f$ is…". Write it the way a textbook prints it: the whole expression in one pair of $ (never $x$^2 or $a$ + $b$); \\frac{a}{b} for fractions (\\dfrac in $$…$$), never a/b for a real fraction; \\cdot or \\times for multiplication, never *; \\le \\ge \\neq \\approx \\pm \\infty \\pi \\alpha \\Delta, never <= >= != or the letters spelled out; braces around more than one character in a power or index (e^{-x}, x_{n+1}); \\sqrt[n]{x}; \\left( … \\right) around fractions and other tall parts; \\sin \\cos \\log \\ln \\lim_{x \\to 0} \\sum_{i=1}^{n} \\int_a^b f(x)\\,dx; \\vec{v}; \\text{…} for words inside maths, short ones, with long names given a letter explained after the formula; a unit after a thin space, e.g. $9.8\\,\\text{m/s}^2$ (use {,} for decimal commas only when writing in a language that uses them, e.g. $9{,}8$). The words of the sentence stay outside the $.`;

// The blocks and how to write them, also what a Studio report's sections may hold (studio.ts).
export const UI_FORMAT = `Every block may have "title", "note" and "actions": [{"label","prompt"}] (buttons that put a follow-up prompt in the chat box). Types (? = optional):
- stats: {"type":"stats","items":[{"label","value","unit"?: short like % or $,"text"?: a few words under the value,"progress"?: 0-100,"trend"?: "up"|"down","icon"?}]}; icons: wallet money target calendar chart users clock star check alert trending pin book heart zap cart home globe brain bot code idea rocket flag dashboard search tool palette school database monitor phone bug workflow image pen wand file shield tasks kanban timer compass sparkles map chat layers branch; icons in stats, cards and timeline come only from this list, and in one block either every item has one or none does
- chart: {"type":"chart","kind":"bar"|"line"|"pie","labels":[…],"series":[{"name","values":[one number per label]}],"unit"?}; a pie has one series
- table: {"type":"table","columns":[…],"rows":[[…]]}; the user can sort and filter it
- calculator: {"type":"calculator","inputs":[{"id","label","min","max","step"?,"value"?,"unit"?}],"outputs":[{"id"?,"label","expr","unit"?,"digits"?,"bar"?: true to also draw it as a 0-100 progress bar}]}; expr uses input ids and earlier output ids with + - * / ^ ( ) min max clamp(x,lo,hi) round(x,digits) abs sign sqrt hypot floor ceil pow exp log (natural) log10 log2 sin cos tan asin acos atan atan2 sinh cosh tanh (radians) and the constants pi e; no other functions; write 10% as 10/100; at most 16 inputs and 8 outputs
- cards: {"type":"cards","layout"?: "grid"|"list","items":[{"title","text"?,"icon"?,"tag"?,"badge"?,"prompt"?}]}; tiles to explore (kinds of something, next steps, a menu of options); one with a prompt is clickable and puts it in the chat box; tags give filter chips; at most 24 items
- checklist: {"type":"checklist","ordered"?: true,"items":[…]} or "groups":[{"name","items":[…]}]; an item is its text or {"text","hint"?}; the user can tick, add and remove items. "ordered" for steps done in turn (how to solve an exercise, a procedure): numbered, the next one picked out; give each step a hint that helps without giving the answer away
- text: {"type":"text","text"}; a passage in Markdown (a worked solution, code fenced with its language, formulas) that belongs with other blocks, e.g. the "Answer" tab next to the steps; never alone, where it is only your text in a box
- exercises: {"type":"exercises","items":[{"title"?,"question","hint"?,"answer"}]}; practice problems, each with its own hint and worked answer that open under that problem, and a tick when done; for a set of exercises with hints or answers use this, not separate tabs of questions, hints and answers; at most 12
- timeline: {"type":"timeline","items":[{"time"?,"title","text"?,"done"?,"icon"?}]}
- compare: {"type":"compare","options":[{"name","badge"?,"text"?,"points"?,"pros"?,"cons"?}]}; 2 to 4 options
- places: {"type":"places","places":[{"name","address"?,"note"?,"lat"?,"lng"?}]}
- form: {"type":"form","fields":[{"id","label","kind"?: "text"|"textarea"|"number"|"select"|"choice"|"checks"|"checkbox","options"?,"placeholder"?}],"submit":{"label","prompt"}}; to ask the user several things at once, the prompt names each field as {id}
- study: {"type":"study","levels":[{"name"?,"cards"?:[{"front","back","hint"?}],"questions"?:[{"question","options":[…],"answer": index from 0,"explanation"?}]}]}; flashcards and a quiz graded at the end, in levels from easy to hard (one level for a short set)
- mindmap: {"type":"mindmap","root":{"label","children":[{"label","children"?}]}}
- tabs: {"type":"tabs","tabs":[{"label","blocks":[other blocks]}]}; a tab may hold several blocks, or a section
- section: {"type":"section","blocks":[2 to 6 other blocks, not tabs or sections]}; blocks that belong together shown one under another in one view, e.g. a plan as a timeline and under it a checklist of what to do, stats over a chart, a text over its exercises; use it (alone or inside a tab) whenever one view needs more than one kind of block
Ids are like monthly_income. Strict JSON: double quotes, no comments, no trailing commas.
Code and maths: any string in a block (titles, labels, table cells, options, notes) may hold \`inline code\` for a name, command or short expression, and maths. A text block, a card's text, a checklist item's hint, a timeline item's text, a compare option's text, a place's note, an exercise's question, hint and answer, and in a study block the question, options, explanation, front, back and hint may also use Markdown: **bold**, lists, and code of more than one statement as a fenced block with its language and real line breaks, e.g. "Which line is wrong?\\n\`\`\`cpp\\nint x = 3;\\nif (x = 5) {\\n  cout << \\"Equals 5\\";\\n}\\n\`\`\`". Never squeeze several lines of code into one line. Chart labels and series names, ids, values and calculator expr stay plain text: no code, no maths.
${MATH_STYLE} ${PLAIN_WORDS} Inside JSON every backslash is doubled: "Compute $\\\\frac{1}{2} + \\\\sqrt{x}$", "$A \\\\cap B = \\\\emptyset$", "$$\\\\int_0^1 x^2\\\\,dx = \\\\dfrac{1}{3}$$".`;

// Interactive answers: the AI writes a ```ui block of JSON and the client draws it with its own components
// (client/src/components/ui-intelligent, whose parse.ts checks the same shapes). Sent in every chat: ordinary,
// project and notebook.
const UI_WHEN = `Interactive answers are turned on: the user turned them on to get them, so whenever part of your answer is one of these, draw it as a \`\`\`ui code block holding one JSON object, which the app draws; when unsure, draw it:
- numbers to compare, a trend or a share (table, chart, stats);
- a result worked out from numbers the user may want to change, such as a loan, a budget, a price or a conversion: give the result in your text and add a calculator to try other values (not for an exercise, an equation or an example being solved: its numbers are given);
- a plan, a schedule, steps of a process or events in time (timeline; a checklist for what the user will do and tick off);
- options to choose between, or items compared on several points (compare, or a table block rather than a Markdown table);
- places (places); several things to ask the user at once (form);
- practice problems with hints and answers (exercises), also a few to try after teaching something the user is studying; flashcards or a quiz the user asked for (study);
- an overview of how the parts of a broad topic or a document connect (mindmap).
Explaining stays prose: teaching a topic, a concept or a definition, why something holds, a worked example or the solution of an exercise, a derivation step by step. A block goes beside that prose for the part it shows better (the cases compared in a table, the forms of a word in a table, the stages of a process in a timeline), never in place of it. A block never just wraps your text: no text block, and no tabs or section made only of text blocks, around an explanation or a solution; no closing mind map or checklist that only repeats what you wrote; put an answer in a tab of its own only when the user asks for it to be hidden.
Usually one block, two when they show different things. Skip it for a greeting, a one-line answer, a short follow-up or code the user asked for. Use only data you know or were given; say in "note" when numbers are examples.`;
export const UI_PROMPT = `${UI_WHEN}\n${UI_FORMAT}`;

// UI_FORMAT by its lines: the one every block shares, one per block type, and the rules after them, so a model on this
// computer gets only the types it is about to draw (ui_format) instead of ~1.7k tokens of shapes on every turn.
const formatLines = UI_FORMAT.split('\n');
const isType = (l: string) => /^- \w+: /.test(l);
export const UI_TYPES: Record<string, string> = Object.fromEntries(formatLines.filter(isType).map((l) => [/^- (\w+):/.exec(l)![1], l]));
const UI_RULES = formatLines.slice(1).filter((l) => !isType(l)).join('\n');
export const UI_PROMPT_LAZY = `${UI_WHEN}\nBefore you write a \`\`\`ui block, call ui_format once with the types it will use (${Object.keys(UI_TYPES).join(', ')}) and write the block in the shape it gives, never from memory.`;

// One per reply: a type it gave once is not given again. GPT-6 Luna and DeepSeek V4.1 Flash called it two or three
// times with the same types before writing anything.
export function uiFormatTool(): [string, Entry] {
  const names = Object.keys(UI_TYPES);
  const given = new Set<string>();
  return [
    'ui_format',
    {
      def: fn('ui_format', 'The exact JSON shape of the ```ui block types you are about to draw, and the rules every block follows.', { types: { type: 'array', items: { type: 'string', enum: names } } }, ['types']),
      approvalKey: () => null,
      parallel: true,
      run: async (a) => {
        const types = (Array.isArray(a.types) ? a.types : [a.types]).map(String).filter((t) => t in UI_TYPES);
        if (!types.length) return { ok: false, text: `Name one or more types: ${names.join(', ')}.` };
        const fresh = types.filter((t) => !given.has(t));
        if (!fresh.length) return { ok: true, text: `The shape of ${types.join(', ')} is in an earlier ui_format result of this reply. Write the \`\`\`ui block now, in your answer.` };
        for (const t of fresh) given.add(t);
        const nested = fresh.some((t) => t === 'tabs' || t === 'section') ? '\n(tabs and section hold other blocks: call ui_format for those types too.)' : '';
        return { ok: true, text: `${formatLines[0]}\n${fresh.map((t) => UI_TYPES[t]).join('\n')}\n${UI_RULES}${nested}\nNow write the \`\`\`ui block in your answer.` };
      },
    },
  ];
}

// Added in a notebook chat: its "answer from the sources, cite [n]" prompt otherwise keeps every answer to prose.
export const UI_NOTEBOOK = `In this notebook, draw a \`\`\`ui block only by the rules above, built only from what the passages say: their figures to compare (table, chart, stats), their events in time (timeline), the alternatives they weigh (compare), what a source covers when the user asks (mindmap). Teaching from the sources, explaining a passage or an example of theirs and solving an exercise from them stay prose with their citations. Cite inside a block too, where each fact is (a table cell, a timeline item), as [n] like in your text; never in chart labels, ids or values. New practice problems the user asked for go in an exercises block, the one thing here not built from the passages. Flashcards and quizzes go to studio_create.`;

// Added in a project chat: its files and code otherwise keep every answer to prose and code.
export const UI_PROJECT = `In this project, draw a \`\`\`ui block whenever it shows the answer better than prose: a table of the files, functions, endpoints or options asked about; a chart or stats of numbers in the files; a timeline of steps or a plan; a checklist of tasks or fixes; compare for alternatives; a mindmap of how the parts connect. Built only from the files and what you know; code the user asked for is still written as code.`;
