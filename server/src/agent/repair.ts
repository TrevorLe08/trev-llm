import type { ChatCompletionTool } from 'openai/resources/chat/completions';

type Schema = { properties?: Record<string, unknown>; required?: string[] };
const asObject = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : null);
const parse = (s: string) => {
  try {
    return JSON.parse(s) as unknown;
  } catch {
    return undefined;
  }
};

// An agent reply with no tool call whose text is a tool call written out as JSON (bare or in a ```json block), as a
// small model does when the provider does not force a call. Returns that call when it fits exactly one tool: either
// {"name": <tool>, "arguments": {…}} or an object that only one tool could take (its required keys, none it lacks).
// Anything less sure returns null: guessing would run the wrong tool.
export function callFromText(text: string, defs: ChatCompletionTool[]): { name: string; args: string } | null {
  const raw = (/```(?:json)?\s*([\s\S]*?)```/.exec(text)?.[1] ?? text).trim();
  const v = raw.startsWith('{') ? asObject(parse(raw)) : null;
  if (!v) return null;
  const tools = defs.filter((d) => d.type === 'function');
  const named = v.name ?? v.tool ?? v.function;
  if (typeof named === 'string') {
    const args = typeof v.arguments === 'string' ? asObject(parse(v.arguments)) : asObject(v.arguments ?? v.args ?? v.parameters ?? {});
    return tools.some((d) => d.function.name === named) && args ? { name: named, args: JSON.stringify(args) } : null;
  }
  const keys = Object.keys(v);
  // every tool that could take these keys, also one with none required: {"path"} fits ws_read and ws_list, so no guess
  const fits = tools.filter((d) => {
    const p = (d.function.parameters ?? {}) as Schema;
    return (p.required ?? []).every((k) => keys.includes(k)) && keys.every((k) => k in (p.properties ?? {}));
  });
  return fits.length === 1 ? { name: fits[0].function.name, args: JSON.stringify(v) } : null;
}

// Layer 4: what is wrong with a call's arguments, said so a model can fix it, or null when they fit the tool's schema.
// Lenient on purpose (a number sent as "3" passes): it catches what makes a tool fail, not every detail of the schema.
export function argsProblem(def: ChatCompletionTool | undefined, args: Record<string, unknown>): string | null {
  if (def?.type !== 'function') return null;
  const p = (def.function.parameters ?? {}) as Schema & { properties?: Record<string, { type?: string }> };
  const missing = (p.required ?? []).filter((k) => args[k] === undefined || args[k] === null);
  const wrong = Object.entries(p.properties ?? {}).flatMap(([k, s]) => {
    const v = args[k];
    if (v === undefined || v === null || !s?.type) return [];
    const bad = s.type === 'string' ? typeof v === 'object' : s.type === 'array' ? !Array.isArray(v) : s.type === 'object' ? !asObject(v) : s.type === 'number' || s.type === 'integer' ? Number.isNaN(Number(v)) : false;
    return bad ? [`${k} must be ${s.type === 'array' ? 'an array' : `a ${s.type}`}`] : [];
  });
  if (!missing.length && !wrong.length) return null;
  const needs = Object.keys(p.properties ?? {})
    .map((k) => `${k}${(p.required ?? []).includes(k) ? '' : ' (optional)'}`)
    .join(', ');
  return `${[missing.length ? `Missing ${missing.join(', ')}` : '', ...wrong].filter(Boolean).join('; ')}. ${def.function.name} takes: ${needs}. Call it again with the right arguments.`;
}

const sortKeys = (v: unknown): unknown => {
  if (Array.isArray(v)) return v.map(sortKeys);
  if (v && typeof v === 'object') {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) out[k] = sortKeys((v as Record<string, unknown>)[k]);
    return out;
  }
  return v;
};

// Normalizes a tool call signature for loop detection: drops UI-only `description` and sorts JSON keys.
export function canonicalCall(name: string, rawArgs: string): string {
  const parsed = asObject(parse(rawArgs || '{}'));
  if (!parsed) return `${name}:${rawArgs.trim()}`;
  const { description: _, ...rest } = parsed;
  return `${name}:${JSON.stringify(sortKeys(rest))}`;
}

// Normalizes a tool result for loop detection: strips volatile elapsed-seconds strings in command_output.
export function normalizeToolResult(name: string, text: string): string {
  const cleaned = name === 'command_output' ? text.replace(/\b(running for|ended after) \d+ s\b/g, '$1 <t>') : text;
  return cleaned.replace(/\s+/g, ' ').trim().slice(0, 2000);
}
