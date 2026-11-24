// A model's id as people read it. Ids are lowercase words joined by dashes ("gemini-3.6-flash"), behind a router's
// route ("openrouter/anthropic/claude-haiku-5.5"). The id itself stays what is sent and saved; only the label changes.

// "gemini-3.6-flash" → "Gemini 3.6 Flash": dashes and underscores become spaces and each word starts upper case; the
// rest of a word is kept ("DeepSeek", "V4.1", "8b"), so a name already written out stays as it is.
export const prettyModel = (name: string) =>
  name
    .replace(/[-_]+/g, ' ')
    .trim()
    .replace(/(^|\s)(\p{Ll})/gu, (_, space: string, c: string) => space + c.toUpperCase());

// The id after its route: "openrouter/anthropic/claude-haiku-5.5" → "claude-haiku-5.5".
export const baseModel = (id: string) => id.slice(id.lastIndexOf('/') + 1) || id;

// The route before it ("openrouter/anthropic"), '' for none: told apart when two routes serve the same model.
export const modelRoute = (id: string) => (id.includes('/') ? id.slice(0, id.lastIndexOf('/')) : '');

// The label of a model: its own name when the provider gives one, else its id, without the route, written out.
export const modelLabel = (id: string, name?: string) => prettyModel(baseModel(name ?? id));
