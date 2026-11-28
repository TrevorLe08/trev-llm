// A made-up OpenAI-compatible provider for the Help screenshots: lists sample models and answers with canned text.
import http from 'node:http';

const PORT = 7390; // seed.mjs points the sample providers here
// prices in USD per 1M tokens: input, output, cache hit (the companies' own price pages)
const M = (id, name, ctx, inp, out, hit, extra = {}) => ({
  id,
  object: 'model',
  owned_by: 'demo',
  display_name: name,
  context_length: ctx,
  capabilities: { vision: true, reasoning: true, thinkingCanDisable: true, ...extra.cap },
  pricing: inp == null ? undefined : { prompt: String(inp / 1e6), completion: String(out / 1e6), input_cache_read: String(hit / 1e6) },
});
const NEON = M('gemini-4-neon', 'Gemini 4 Neon', 1_000_000, 3, 15, 0.3);
const HYDROGEN = M('gemini-4-hydrogen', 'Gemini 4 Hydrogen', 1_000_000, 1.5, 7.5, 0.15);
const MODELS = [
  M('claude-fable-5-2', 'Claude Fable 5.2', 1_000_000, 8, 40, 0.2),
  M('claude-opus-5-5', 'Claude Opus 5.5', 1_000_000, 4, 20, 0.2),
  M('claude-sonnet-5-5', 'Claude Sonnet 5.5', 1_000_000, 2, 10, 0.1),
  M('claude-haiku-5-5', 'Claude Haiku 5.5', 200_000, 0.1, 0.5, 0.01), // its price for prompts up to 100k tokens
  NEON,
  HYDROGEN,
];
// a second provider (Google Gemini, OpenAI-compatible) at /g/v1: its chat models plus embedding and decision
const GEMINI = [
  NEON,
  HYDROGEN,
  M('gemini-embedding-001', 'Gemini Embedding', 2_048, 0.15, 0, 0, { cap: { vision: false, reasoning: false } }),
  M('gemini-decision-1', 'Gemini Decision 1', 32_768, null, null, null, { cap: { vision: false, reasoning: false } }),
];

const PLAN = `Here is a 3-day plan that leaves the last evening for review:

| Day | Morning (90 min) | Evening (45 min) |
|---|---|---|
| 1 | Cell structure and transport | 15 flashcards on organelles |
| 2 | Photosynthesis and respiration | Draw both cycles from memory |
| 3 | Genetics: Mendel and Punnett squares | Past paper, then review mistakes |

Shall I turn day 1 into a quiz from your notebook?`;

function answer(body) {
  const msgs = body.messages ?? [];
  const last = [...msgs].reverse().find((m) => m.role === 'user');
  const q = typeof last?.content === 'string' ? last.content : (last?.content ?? []).map((p) => p.text ?? '').join(' ');
  const sys = msgs.map((m) => (typeof m.content === 'string' ? m.content : '')).join(' ');
  if (/title/i.test(sys) && msgs.length <= 3 && !body.tools) {
    if (/revision|biology/i.test(q)) return 'Biology exam revision plan';
    if (/photosynthesis/i.test(q)) return 'Photosynthesis in two sentences';
    if (/chapter 2/i.test(q)) return 'Summary of chapter 2';
    return 'A short question';
  }
  if (/revision plan|biology exam/i.test(q)) return PLAN;
  if (/photosynthesis/i.test(q)) return 'Plants use light energy to turn carbon dioxide and water into glucose, releasing oxygen. It happens in the chloroplasts, where chlorophyll captures the light.';
  if (/chapter 2/i.test(q)) return 'Chapter 2 compares rooftop and utility-scale solar: rooftop panels cut grid losses, while large farms are cheaper per kilowatt-hour. Your interviews back the first point.';
  return 'Sure. Here is a short answer.';
}

const send = (res, code, obj) => {
  res.writeHead(code, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
};

http
  .createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', async () => {
      const g = req.url.startsWith('/g/');
      const url = req.url.replace(/^(\/g)?\/v1/, '');
      if (req.method === 'GET' && url.startsWith('/models')) return send(res, 200, { object: 'list', data: g ? GEMINI : MODELS });
      const body = raw ? JSON.parse(raw) : {};
      // a decision model (server/src/models/decision.ts, System One's shape): the first label, unlikely, easy
      if (url.startsWith('/systemone')) {
        const answers = Object.fromEntries(Object.entries(body.questions ?? {}).map(([k, q]) => [k, q.type === 'choice' ? { choice: Object.keys(q.criteria)[0] } : q.type === 'noul' ? { noul: 0.1 } : { score: 1 }]));
        return send(res, 200, { answers, usage: { input_tokens: 400, output_tokens: 2 } });
      }
      if (url.startsWith('/embeddings')) {
        const inputs = Array.isArray(body.input) ? body.input : [body.input];
        return send(res, 200, { data: inputs.map((t, i) => ({ index: i, embedding: Array.from({ length: 16 }, (_, k) => Math.sin((String(t).length + 1) * (k + 1))) })), usage: { prompt_tokens: 10, total_tokens: 10 } });
      }
      if (url.startsWith('/chat/completions')) {
        const text = answer(body);
        const usage = { prompt_tokens: 1800 + text.length, completion_tokens: Math.ceil(text.length / 4), total_tokens: 0, prompt_tokens_details: { cached_tokens: 0 } };
        if (!body.stream) return send(res, 200, { id: 'x', object: 'chat.completion', model: body.model, choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: text } }], usage });
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        const chunk = (delta, extra = {}) => res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`);
        chunk({ role: 'assistant', content: '' });
        for (const part of text.match(/[\s\S]{1,24}/g)) {
          chunk({ content: part });
          await new Promise((r) => setTimeout(r, 5));
        }
        res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
        if (body.stream_options?.include_usage) res.write(`data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', model: body.model, choices: [], usage })}\n\n`);
        res.end('data: [DONE]\n\n');
        return;
      }
      send(res, 404, { error: { message: `no route ${req.method} ${req.url}` } });
    });
  })
  .listen(PORT, '127.0.0.1', () => console.log(`mock provider on ${PORT}`));
