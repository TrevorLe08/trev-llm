// A model's id as people read it. Ids are lowercase words joined by dashes ("gemini-3.6-flash"), behind a router's
// route ("openrouter/anthropic/claude-haiku-5.5"). The id itself stays what is sent and saved; only the label changes.

// "free" closing an id, alone or joined on: the free tier of the model before it
export const FREE = /[\s:_-]*\(?free\)?$/i;
const VERSION_NUM =/^(?:0|[1-9]\d{0,2})$/;
const VERSION_HEAD = /^(?:v)?(?:0|[1-9]\d{0,2})(?:\.\d+)*$/i;

// "gemini-3.6-flash" → "Gemini 3.6 Flash": dashes and underscores become spaces, numeric version tokens join with "."
// ("claude-opus-5-5" → "Claude Opus 5.5", "deepseek v 4 1" → "Deepseek V4.1", while "mistral 3 14b" stays "Mistral 3 14b"),
// and each word starts upper case; the rest of a word is kept ("DeepSeek", "V4.1", "8b").
export function prettyModel(name: string): string {
  // a free tier, however the route writes it ("x:free", "x-free", "x_free", "xfree", "x (free)"): "X (Free)"
  const paid = name.replace(FREE, '');
  if (paid && paid !== name) return `${prettyModel(paid)} (Free)`;
  const words = name.replace(/[-_]+/g, ' ').trim().split(/\s+/).filter(Boolean);
  const out: string[] = [];
  for (const w of words) {
    const prev = out.at(-1);
    if (prev && /^v$/i.test(prev) && VERSION_NUM.test(w)) {
      out[out.length - 1] = `${prev}${w}`;
    } else if (prev && VERSION_HEAD.test(prev) && VERSION_NUM.test(w)) {
      out[out.length - 1] = `${prev}.${w}`;
    } else {
      out.push(w);
    }
  }
  return out
    .join(' ')
    .replace(/(^|\s)(\p{Ll})/gu, (_, space: string, c: string) => space + c.toUpperCase())
    .replace(/^Gemini (?=Nano Banana)/, '') // as Google names it
    .replace(/gpt/gi, 'GPT')
    .replace(/GPT (?=\d)/g, 'GPT-');
}

// The id after its route: "openrouter/anthropic/claude-haiku-5.5" → "claude-haiku-5.5".
export const baseModel = (id: string) => id.slice(id.lastIndexOf('/') + 1) || id;

// The route before it ("openrouter/anthropic"), '' for none: told apart when two routes serve the same model.
export const modelRoute = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');

// The label of a model: its own name when the provider gives one, else its id, without the route, written out.
export const modelLabel = (id: string, name?: string) => prettyModel(baseModel(name ?? id));
