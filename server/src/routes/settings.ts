import { Router } from 'express';
import { z } from 'zod';
import { MAX_SECONDS, RESOLUTIONS, VIDEO_ASPECTS, VideoChoice, makeVideo, setVideoChoice, videoChoice, videoModels } from '../chat/videos.ts';
import { ASPECTS, PICTURE_SIZES, PICTURE_THINKING, setPictureThinking, ImageChoice, saveUpload, defaultAspect, setDefaultAspect, imageChoice, imageModels, makeImage, setImageChoice } from '../chat/images.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { assertMayUse, localOnlyMode, setLocalOnlyMode } from '../chat/privacy.ts';
import { streamRound } from '../chat/stream.ts';
import { heygenVoicesOf, loadHeygenVoices, setVoiceChoice, speak, VoiceChoice, voiceChoice, voiceModels, voicesFor } from '../chat/speech.ts';
import { TitleChoice, setTitleChoice, titleChoice, titleModels, writeTitle } from '../chat/titles.ts';
import { DecisionChoice, NEED_ASK, NEEDS, askModel, autoSafeCommands, choose, decisionChoice, decisionModels, secretIn, setAskModel, setAutoSafeCommands, setDecisionChoice } from '../models/decision.ts';
import { AgentModelChoice, PLAN_EFFORTS, browserChoice, planChoice, planEffortChoice, setBrowserChoice, setPlanChoice, setPlanEffortChoice, setSubChoice, setSubMoreChoices, subChoice, subMoreChoices } from '../agent/models.ts';
import { HttpError, friendlyError } from '../core/http.ts';
import { pickPath } from '../core/pick.ts';
import { apiFitsTab, choiceProvider, Custom, CUSTOM, DECIDE_APIS, Endpoint, endpoints, EP, ModelChoice, publicChoice, publicEndpoints, saveEndpoints, withSavedKey } from '../models/endpoint.ts';
import { DATA_DIR, LLAMA_DIR, db, get, run, type ConversationRow, type ProviderRow } from '../core/db.ts';
import { listJobs } from '../core/jobs.ts';
import { cleanUp, findJunk } from '../core/cleanup.ts';
import { CONFIG_FILE, DEFAULT_DATA_DIR, readConfig, writeConfig } from '../core/config.ts';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stopEmbedRouter, stopRerankRouter } from '../models/llama.ts';
import { getProvider } from '../models/providers.ts';
import { EmbedChoice, deleteVectors, embed, embedAllSources, embedChoice, embedStatus, embeddingModels, job, setEmbedChoice } from '../rag/embed.ts';
import { rerank, rerankChoice, rerankModels, setRerankChoice, status as rerankStatus } from '../rag/rerank.ts';
import { lazyTools, setLazyTools } from '../tools/index.ts';
import { closeAllMcp, disconnectRemoteMcp } from '../tools/mcp.ts';
import { abortAllWebResearch } from '../chat/web-research.ts';
import { clearProfile, closeAllBrowsers, profileState } from '../agent/browser.ts';
import { PROFILE_DIR, chromiumState, downloadChromium, onChromium, setKeepProfile } from '../chat/chromium.ts';
import { ocrEngineStatus } from '../rag/ocr.ts';
import { ocrModelChoice, setOcrModelChoice, testOcrModel } from '../rag/ocr-vision.ts';
import { clearTesseractCache, isTesseractName, probeTesseract } from '../rag/tesseract.ts';

export const settings = Router();

settings.get('/privacy', (_req, res) => {
  res.json({ localOnly: localOnlyMode() });
});

settings.put('/privacy', (req, res) => {
  const { localOnly } = z.object({ localOnly: z.boolean() }).parse(req.body);
  setLocalOnlyMode(localOnly);
  if (localOnly) {
    void disconnectRemoteMcp();
    abortAllWebResearch();
    for (const j of listJobs()) {
      const conv = get<Pick<ConversationRow, 'provider_id'>>('SELECT provider_id FROM conversations WHERE id = ?', j.conversationId);
      const prov = conv ? get<Pick<ProviderRow, 'location'>>('SELECT location FROM providers WHERE id = ?', conv.provider_id) : undefined;
      if (prov?.location === 'cloud') j.ac.abort();
    }
  }
  res.json({ localOnly: localOnlyMode() });
});

// The server starts again by itself: under scripts/start.mjs (Trev LLM.bat), which gives it a flag file to write before
// it stops and then starts it again; under pnpm dev, where tsx watch starts it again when its entry file is touched.
// Run any other way, the user stops and starts it.
const restartFlag = process.env.TREV_RESTART_FLAG;
const underWatch = process.env.npm_lifecycle_event === 'dev';

// Where the data and llama.cpp's folder are (core/config.ts): in use now, chosen for the next start, and whether
// DATA_DIR overrides both.
const storage = () => {
  const c = readConfig();
  const next = path.resolve(c.dataDir || DEFAULT_DATA_DIR);
  const llamaNext = path.resolve(c.llamaDir || path.join(next, 'llama'));
  return {
    current: DATA_DIR,
    next,
    default: DEFAULT_DATA_DIR,
    move: !!c.moveFrom,
    llama: { current: LLAMA_DIR, next: llamaNext, own: !!c.llamaDir, move: !!c.llamaMoveFrom },
    restart: next !== DATA_DIR || llamaNext !== LLAMA_DIR,
    fixed: !!process.env.DATA_DIR,
    config: CONFIG_FILE,
    canRestart: !!restartFlag || underWatch,
  };
};
settings.get('/storage', (_req, res) => void res.json(storage()));

function folderBytes(dir: string): number {
  let total = 0;
  try {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) total += folderBytes(p);
      else if (e.isFile()) {
        try {
          total += statSync(p).size;
        } catch {
          // file vanished while measuring
        }
      }
    }
  } catch {
    // folder missing or unreadable
  }
  return total;
}

const agentApproval = () => ({ autoSafe: autoSafeCommands(), askModel: askModel() });
settings.get('/agent-approval', (_req, res) => void res.json(agentApproval()));
settings.put('/agent-approval', (req, res) => {
  const b = z.object({ autoSafe: z.boolean(), askModel: z.boolean() }).partial().parse(req.body);
  if (b.autoSafe !== undefined) setAutoSafeCommands(b.autoSafe);
  if (b.askModel !== undefined) setAskModel(b.askModel);
  res.json(agentApproval());
});

settings.get('/tool-loading', (_req, res) => void res.json({ lazy: lazyTools() }));
settings.put('/tool-loading', (req, res) => {
  setLazyTools(z.object({ lazy: z.boolean() }).parse(req.body).lazy);
  res.json({ lazy: lazyTools() });
});

settings.get('/browser-profile', (_req, res) => void res.json({ ...profileState(), bytes: folderBytes(PROFILE_DIR) }));
settings.put('/browser-profile', (req, res) => {
  const { keep } = z.object({ keep: z.boolean() }).parse(req.body);
  setKeepProfile(keep);
  res.json({ ...profileState(), bytes: folderBytes(PROFILE_DIR) });
});
settings.delete('/browser-profile', async (_req, res) => {
  await clearProfile();
  res.json({ ...profileState(), bytes: folderBytes(PROFILE_DIR) });
});

// The app's own browser (chat/chromium.ts): its state; Download (the user's yes), which goes on after the answer; and
// its changes as they happen (a feature needed it, download progress), for the app's prompt.
settings.get('/chromium', (_req, res) => void res.json(chromiumState()));
settings.post('/chromium', (_req, res) => {
  downloadChromium().catch(() => undefined); // its error is in the state
  res.json(chromiumState());
});
settings.get('/chromium/events', (req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  const send = (s: unknown) => void res.write(`data: ${JSON.stringify(s)}\n\n`);
  send(chromiumState());
  const off = onChromium(send);
  req.on('close', off);
});

// Start the server again, so a new data folder (and a move to it) takes effect; the page waits for it to answer again.
settings.post('/restart', (_req, res) => {
  if (!restartFlag && !underWatch) throw new HttpError(409, 'This server cannot start itself again: stop it and start it again.');
  res.json({ restarting: true });
  setTimeout(async () => {
    if (restartFlag) {
      await Promise.race([Promise.allSettled([closeAllMcp(), closeAllBrowsers()]), new Promise((r) => setTimeout(r, 2000).unref())]);
      writeFileSync(restartFlag, '');
      db.close(); // the data written out before the move copies it
      process.exit(0);
    }
    const now = new Date();
    utimesSync(fileURLToPath(new URL('../index.ts', import.meta.url)), now, now);
  }, 200);
});

const inside = (a: string, b: string) => {
  const rel = path.relative(b, a);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
};
function writable(target: string) {
  try {
    mkdirSync(target, { recursive: true });
    const probe = path.join(target, `.trev-${randomUUID()}`);
    writeFileSync(probe, '');
    rmSync(probe);
  } catch (err) {
    throw new HttpError(400, `The app cannot write in ${target}: ${(err as Error).message}`);
  }
}

// Choose a folder for the next start (null: the default), for the data or llama.cpp (its build and preset files).
// move: copy what is in use now there, at that start; else the folder is used as it is (a fresh start, or data
// already there).
settings.put('/storage', (req, res) => {
  const { dir, move, what } = z.object({ dir: z.string().trim().max(1000).nullable(), move: z.boolean(), what: z.enum(['data', 'llama']).default('data') }).parse(req.body);
  if (process.env.DATA_DIR) throw new HttpError(400, 'The DATA_DIR variable sets the data folder of this server: change it there.');
  if (dir && !path.isAbsolute(dir)) throw new HttpError(400, 'Give the whole path of the folder, e.g. D:\\Trev LLM data');
  const c = readConfig();
  if (what === 'llama') {
    const target = dir ? path.resolve(dir) : path.join(path.resolve(c.dataDir || DEFAULT_DATA_DIR), 'llama');
    if (target !== LLAMA_DIR && (inside(target, LLAMA_DIR) || inside(LLAMA_DIR, target))) throw new HttpError(400, "Pick a folder that is neither inside llama.cpp's folder nor holds it.");
    writable(target);
    const holds = existsSync(path.join(target, 'bin'));
    if (move && target !== LLAMA_DIR && holds) throw new HttpError(409, `${target} already holds a llama.cpp build: use it as it is, or pick an empty folder.`);
    writeConfig({ ...c, llamaDir: dir ? target : undefined, llamaMoveFrom: move && target !== LLAMA_DIR ? LLAMA_DIR : undefined });
    return void res.json({ ...storage(), holdsData: holds });
  }
  const target = dir ? path.resolve(dir) : DEFAULT_DATA_DIR;
  if (target !== DATA_DIR && (inside(target, DATA_DIR) || inside(DATA_DIR, target))) throw new HttpError(400, 'Pick a folder that is neither inside the data folder nor holds it.');
  writable(target);
  const holdsData = existsSync(path.join(target, 'app.db'));
  if (move && target !== DATA_DIR && holdsData) throw new HttpError(409, `${target} already holds the app's data: use it as it is, or pick an empty folder to move this data to.`);
  writeConfig({ ...c, dataDir: dir ? target : undefined, moveFrom: move && target !== DATA_DIR ? DATA_DIR : undefined });
  res.json({ ...storage(), holdsData });
});

// Clean up (core/cleanup.ts): what the app keeps that nothing uses, and deleting the kinds picked.
settings.get('/cleanup', (_req, res) => void res.json(findJunk()));
settings.post('/cleanup', (req, res) => {
  const { keys } = z.object({ keys: z.array(z.string().max(40)).max(20) }).parse(req.body);
  res.json({ ...cleanUp(keys), junk: findJunk() });
});

// The embedding model for notebook search (rag/embed.ts). Books are sent to a cloud one only after the user confirmed it.
settings.get('/embedding', (_req, res) => {
  res.json(embedStatus());
});

// Lightweight count of configured specialized roles for the Models tab of the provider badge (avoids firing 9 separate requests).
settings.get('/roles-summary', (_req, res) => {
  const list = [
    embedChoice(),
    rerankChoice(),
    imageChoice(),
    videoChoice(),
    voiceChoice(),
    ocrModelChoice(),
    titleChoice(),
    decisionChoice(),
    planChoice() || subChoice() || subMoreChoices().length > 0 || browserChoice(),
  ];
  res.json({ configured: list.filter(Boolean).length, total: list.length });
});

// The tabs whose model may be at an endpoint typed there (models/endpoint.ts): what each lists, and its saved choice
// (whose key a typed endpoint sent without one keeps).
const TABS = {
  embedding: { list: embeddingModels, saved: embedChoice },
  image: { list: imageModels, saved: imageChoice },
  video: { list: videoModels, saved: videoChoice },
  voice: { list: voiceModels, saved: voiceChoice },
  title: { list: titleModels, saved: titleChoice },
  ocr: { list: titleModels, saved: ocrModelChoice },
  decision: { list: decisionModels, saved: decisionChoice },
  agent: { list: titleModels, saved: () => planChoice() ?? subChoice() ?? browserChoice() },
};
settings.post('/:tab/models', async (req, res) => {
  const tab = TABS[req.params.tab as keyof typeof TABS];
  if (!tab) throw new HttpError(404, 'Not found');
  const b = z.object({ providerId: z.string().min(1), custom: Custom.optional() }).parse(req.body);
  const c = withSavedKey({ ...b, model: '-' }, tab.saved())!;
  const api = c.custom?.api; // a saved sub provider's too (withSavedKey fills it in)
  if (api && !apiFitsTab(api, req.params.tab))
    throw new HttpError(400, api === 'heygen' ? 'HeyGen only reads aloud: pick it on the Voice tab' : DECIDE_APIS.includes(api) ? 'A decision API only answers on the Decision tab' : 'The Decision tab needs a decision API or an OpenAI-compatible router with /systemone');
  const p = choiceProvider(c);
  assertMayUse(p);
  try {
    res.json(await tab.list(p, c));
  } catch (err) {
    throw new HttpError(502, friendlyError(err, p.name));
  }
});

settings.put('/embedding', async (req, res) => {
  const b = z.object({ choice: EmbedChoice.nullable(), confirmCloud: z.boolean().optional() }).parse(req.body);
  const before = embedChoice();
  const choice = withSavedKey(b.choice, before);
  if (choice) {
    const p = choiceProvider(choice);
    if (p.location === 'cloud' && !b.confirmCloud) throw new HttpError(400, `Confirm first: the text of every notebook source will be sent to ${p.name}`);
    assertMayUse(p);
  }
  setEmbedChoice(choice);
  stopEmbedRouter(); // a local model starts again as the new one
  if (choice)
    try {
      await embed(choice, ['test'], AbortSignal.timeout(120_000), { explicit: true }); // a model that cannot embed is refused now, not at the first question
    } catch (err) {
      setEmbedChoice(before);
      stopEmbedRouter();
      throw new HttpError(400, friendlyError(err, choice.model));
    }
  res.json(embedStatus());
});

// The optional reranker for notebook search (rag/rerank.ts). Passages go to a cloud one only after the user confirmed it.
settings.get('/rerank', (_req, res) => void res.json({ choice: publicChoice(rerankChoice()), error: rerankStatus.error }));

settings.get('/rerank/models', (req, res) => void res.json(rerankModels(getProvider(String(req.query.providerId)))));

settings.put('/rerank', async (req, res) => {
  const b = z.object({ choice: EmbedChoice.nullable(), confirmCloud: z.boolean().optional() }).parse(req.body);
  const before = rerankChoice();
  const choice = withSavedKey(b.choice, before);
  if (choice) {
    const p = choiceProvider(choice);
    if (p.location === 'cloud' && !b.confirmCloud) throw new HttpError(400, `Confirm first: questions and the passages found for them will be sent to ${p.name}`);
    assertMayUse(p);
  }
  setRerankChoice(choice);
  stopRerankRouter(); // a local model starts again as the new one
  rerankStatus.error = '';
  if (choice)
    try {
      await rerank(choice, 'test', ['a test passage', 'another'], AbortSignal.timeout(120_000)); // a model that cannot rerank is refused now
    } catch (err) {
      setRerankChoice(before);
      stopRerankRouter();
      throw new HttpError(400, friendlyError(err, choice.model));
    }
  res.json({ choice: publicChoice(rerankChoice()), error: '' });
});

// Two sample passages scored by the reranker in use, to see that it still answers (Rerank card's Test).
settings.post('/rerank/test', async (_req, res) => {
  const c = rerankChoice();
  if (!c) throw new HttpError(400, 'No reranker is in use');
  try {
    const scores = await rerank(c, 'test', ['a test passage', 'another'], AbortSignal.timeout(120_000));
    res.json({ count: scores.length });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, c.model));
  }
});

// The Explorer dialog, to pick a folder or a file instead of typing its path (core/pick.ts).
settings.post('/pick', async (req, res) => {
  const o = z
    .object({ kind: z.enum(['folder', 'file']), title: z.string().max(200).optional(), start: z.string().max(1000).optional(), filter: z.string().max(500).optional() })
    .parse(req.body);
  res.json({ path: await pickPath(o) });
});

// Sub providers (models/endpoint.ts): endpoints saved once and picked on the Embedding, Image, Voice and Title tabs.
settings.get('/endpoints', (_req, res) => void res.json(publicEndpoints()));

settings.post('/endpoints', (req, res) => {
  const e = { id: randomUUID().slice(0, 8), ...Endpoint.parse(req.body) };
  saveEndpoints([...endpoints(), e]);
  res.json({ id: EP + e.id, list: publicEndpoints() });
});

settings.put('/endpoints/:id', (req, res) => {
  const list = endpoints();
  const i = list.findIndex((e) => EP + e.id === req.params.id);
  if (i < 0) throw new HttpError(404, 'No such sub provider');
  const b = Endpoint.parse(req.body);
  list[i] = { ...list[i], ...b, apiKey: b.apiKey || (b.baseUrl === list[i].baseUrl ? list[i].apiKey : '') }; // a blank key keeps the saved one for the same address
  saveEndpoints(list);
  res.json({ id: req.params.id, list: publicEndpoints() });
});

// One in use on a tab is not removed: that tab would stop working.
settings.delete('/endpoints/:id', (req, res) => {
  const used =
    Object.entries(TABS).find(([, t]) => t.saved()?.providerId === req.params.id)?.[0] ??
    (rerankChoice()?.providerId === req.params.id ? 'rerank' : undefined) ??
    ([planChoice(), subChoice(), browserChoice(), ...subMoreChoices()].some((c) => c?.providerId === req.params.id) ? 'agent' : undefined);
  if (used) throw new HttpError(409, `The ${used} tab uses it: pick another model there first`);
  saveEndpoints(endpoints().filter((e) => EP + e.id !== req.params.id));
  res.json({ list: publicEndpoints() });
});

// Endpoints typed on a tab before there were sub providers become sub providers; an embedding model's vectors move with it.
for (const [saved, save] of [
  [imageChoice, setImageChoice],
  [videoChoice, setVideoChoice],
  [voiceChoice, setVoiceChoice],
] as const) {
  const c = saved();
  if (c?.providerId === CUSTOM) save(c);
}
{
  const c = embedChoice();
  if (c?.providerId === CUSTOM) {
    setEmbedChoice(c);
    run('UPDATE rag_vec SET model = ? WHERE model = ?', `${embedChoice()!.providerId}:${c.model}`, `${CUSTOM}:${c.model}`);
  }
}

// The model a notebook's podcasts are read aloud with (chat/speech.ts), and its voices.
settings.get('/voice', (_req, res) => void res.json({ choice: publicChoice(voiceChoice()) }));

settings.get('/voice/voices', async (req, res) => {
  await heygenVoicesOf(voiceChoice()); // HeyGen's are fetched with the saved key
  res.json(voicesFor(String(req.query.model ?? '')));
});

settings.put('/voice', async (req, res) => {
  const choice = withSavedKey(z.object({ choice: VoiceChoice.nullable() }).parse(req.body).choice, voiceChoice());
  if (choice) assertMayUse(choiceProvider(choice));
  setVoiceChoice(choice);
  if (choice?.custom?.api === 'heygen') await loadHeygenVoices(choiceProvider(choice)).catch(() => undefined); // a new key may see other voices
  res.json({ choice: publicChoice(voiceChoice()) });
});

// One sentence read aloud to hear a voice, not kept.
settings.post('/voice/test', async (req, res) => {
  const b = z.object({ choice: VoiceChoice, voice: z.string().trim().max(100).default(''), text: z.string().trim().min(1).max(500) }).parse(req.body);
  try {
    const s = await speak(withSavedKey(b.choice, voiceChoice())!, b.voice, b.text, AbortSignal.timeout(60_000));
    res.json({ url: `data:${s.mime};base64,${Buffer.from(s.bytes).toString('base64')}`, ms: s.ms });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, b.choice.model));
  }
});

// The model that names chats after their first exchange (chat/titles.ts). Checked when saved, on a sample exchange: one
// that cannot answer is refused now rather than leaving every chat with its first line as the title, unnoticed.
settings.get('/title', (_req, res) => void res.json({ choice: publicChoice(titleChoice()) }));

const titleSample = async (choice: TitleChoice) => {
  try {
    return await writeTitle(choice, "Explain Newton's second law with one example.", "Newton's second law: F = m·a. Example: pushing a 10 kg cart with 20 N accelerates it at 2 m/s².", { kind: 'title', explicit: true }, AbortSignal.timeout(60_000));
  } catch (err) {
    throw new HttpError(400, friendlyError(err, choice.model));
  }
};
settings.put('/title', async (req, res) => {
  const choice = withSavedKey(z.object({ choice: TitleChoice.nullable() }).parse(req.body).choice, titleChoice());
  const sample = choice ? await titleSample(choice) : '';
  setTitleChoice(choice);
  res.json({ choice: publicChoice(titleChoice()), sample });
});
// A title written with any model, not kept (the Title tab's Test).
settings.post('/title/test', async (req, res) => {
  res.json({ sample: await titleSample(withSavedKey(z.object({ choice: TitleChoice }).parse(req.body).choice, titleChoice())!) });
});

// The decision model auto asks what a message needs (models/decision.ts). Checked when saved, on a sample message: one
// that cannot answer /systemone is refused now rather than leaving auto on its regexes, unnoticed.
settings.get('/decision', (_req, res) => void res.json({ choice: publicChoice(decisionChoice()) }));

const decisionSample = async (choice: DecisionChoice) => {
  try {
    return await choose(choice, 'User message:\nHelp me fix this TypeError in my Python function', NEED_ASK, NEEDS, { kind: 'decision', explicit: true }, AbortSignal.timeout(30_000));
  } catch (err) {
    throw new HttpError(400, friendlyError(err, choice.model));
  }
};
settings.put('/decision', async (req, res) => {
  const choice = withSavedKey(z.object({ choice: DecisionChoice.nullable() }).parse(req.body).choice, decisionChoice());
  const sample = choice ? await decisionSample(choice) : '';
  setDecisionChoice(choice);
  res.json({ choice: publicChoice(decisionChoice()), sample });
});
// What any decision model answers about a sample message, not kept (the Decision tab's Test).
settings.post('/decision/test', async (req, res) => {
  res.json({ sample: await decisionSample(withSavedKey(z.object({ choice: DecisionChoice }).parse(req.body).choice, decisionChoice())!) });
});

// Whether a message about to go to a cloud model holds a secret (models/decision.ts secretIn): the chat box asks first.
settings.post('/decision/secret', async (req, res) => {
  const { text } = z.object({ text: z.string().max(200_000) }).parse(req.body);
  res.json({ found: await secretIn(text, AbortSignal.timeout(5_000)) });
});

// Models for Agent planning rounds, subagents, and browser testing (Roles → Agent tab).
const agentModels = () => {
  const browser = publicChoice(browserChoice());
  const planEffort = planEffortChoice();
  return {
    plan: publicChoice(planChoice()),
    sub: publicChoice(subChoice()),
    more: subMoreChoices().map((c) => publicChoice(c)),
    ...(browser ? { browser } : {}),
    ...(planEffort ? { planEffort } : {}),
  };
};
settings.get('/agent-models', (_req, res) => void res.json(agentModels()));

settings.put('/agent-models', (req, res) => {
  const b = z
    .object({
      plan: AgentModelChoice.nullable().optional(),
      planEffort: z.enum(PLAN_EFFORTS).nullable().optional(),
      sub: AgentModelChoice.nullable().optional(),
      more: z.array(AgentModelChoice).max(8).optional(),
      browser: AgentModelChoice.nullable().optional(),
    })
    .parse(req.body ?? {});
  if (b.plan !== undefined) {
    const c = withSavedKey(b.plan, planChoice());
    if (c) assertMayUse(choiceProvider(c));
    setPlanChoice(c);
  }
  if (b.planEffort !== undefined) setPlanEffortChoice(b.planEffort);
  if (b.sub !== undefined) {
    const c = withSavedKey(b.sub, subChoice());
    if (c) assertMayUse(choiceProvider(c));
    setSubChoice(c);
  }
  if (b.more !== undefined) {
    const before = subMoreChoices();
    // a typed endpoint sent without its key keeps the one saved for the same address
    const list = b.more.map((c) => withSavedKey(c, before.find((x) => x.custom?.baseUrl === c.custom?.baseUrl) ?? null)!).filter(Boolean);
    for (const c of list) assertMayUse(choiceProvider(c));
    setSubMoreChoices(list);
  }
  if (b.browser !== undefined) {
    const c = withSavedKey(b.browser, browserChoice());
    if (c) assertMayUse(choiceProvider(c));
    setBrowserChoice(c);
  }
  res.json(agentModels());
});

// One tiny prompt through any Agent model, not kept (the Agent tab's Test).
settings.post('/agent/test', async (req, res) => {
  const c = withSavedKey(z.object({ choice: AgentModelChoice }).parse(req.body).choice, planChoice() ?? subChoice() ?? browserChoice())!;
  const p = choiceProvider(c);
  assertMayUse(p);
  try {
    let reply = '';
    const body = { model: c.model, messages: [{ role: 'user' as const, content: 'Reply with just: OK' }], stream: true as const, stream_options: { include_usage: true } };
    await streamRound(p, body, AbortSignal.timeout(60_000), () => {}, (text) => (reply += text), { kind: 'test' });
    res.json({ sample: reply.trim().slice(0, 200) || 'OK' });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, c.model));
  }
});

// The model image_create draws with (chat/images.ts). Checked only when tried: each picture may cost money.
settings.get('/image', (_req, res) => void res.json({ choice: publicChoice(imageChoice()), aspect: defaultAspect() }));

// The shape a picture takes when the AI names none.
settings.put('/image/aspect', (req, res) => {
  setDefaultAspect(z.object({ aspect: z.enum(ASPECTS) }).parse(req.body).aspect);
  res.json({ choice: publicChoice(imageChoice()), aspect: defaultAspect() });
});

// How long the picture model thinks before it draws, where it has levels.
settings.put('/image/thinking', (req, res) => {
  setPictureThinking(z.object({ thinking: z.enum(PICTURE_THINKING) }).parse(req.body).thinking);
  res.json({ ok: true });
});

settings.put('/image', (req, res) => {
  const choice = withSavedKey(z.object({ choice: ImageChoice.nullable() }).parse(req.body).choice, imageChoice());
  if (choice) assertMayUse(choiceProvider(choice));
  setImageChoice(choice);
  res.json({ choice: publicChoice(imageChoice()), aspect: defaultAspect() });
});

// One picture to see what the model makes, not kept.
settings.post('/image/test', async (req, res) => {
  const b = z.object({ choice: ImageChoice, prompt: z.string().trim().min(1).max(4000), aspect: z.enum(ASPECTS).default('1:1'), size: z.enum(PICTURE_SIZES).default('1K') }).parse(req.body);
  try {
    const p = await makeImage(withSavedKey(b.choice, imageChoice())!, { prompt: b.prompt, aspect: b.aspect, size: b.size }, AbortSignal.timeout(b.choice.providerId === 'sdcpp' ? 900_000 : 180_000));
    res.json({ url: `data:${p.mime};base64,${Buffer.from(p.bytes).toString('base64')}`, bytes: p.bytes.length });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, b.choice.model));
  }
});

// The model video_create films with (chat/videos.ts). Checked only when tried: each clip costs money.
settings.get('/video', (_req, res) => void res.json({ choice: publicChoice(videoChoice()) }));
settings.put('/video', (req, res) => {
  const choice = withSavedKey(z.object({ choice: VideoChoice.nullable() }).parse(req.body).choice, videoChoice());
  if (choice) assertMayUse(choiceProvider(choice));
  setVideoChoice(choice);
  res.json({ choice: publicChoice(videoChoice()) });
});
// One clip to see what the model makes, kept as an upload so the page can play it (a data: URL of a long clip is too big).
settings.post('/video/test', async (req, res) => {
  const b = z
    .object({ choice: VideoChoice, prompt: z.string().trim().min(1).max(4000), seconds: z.number().int().min(1).max(MAX_SECONDS).default(5), resolution: z.enum(RESOLUTIONS).default('720p'), aspect: z.enum(VIDEO_ASPECTS).default('16:9') })
    .parse(req.body);
  try {
    const v = await makeVideo(withSavedKey(b.choice, videoChoice())!, { prompt: b.prompt, seconds: b.seconds, resolution: b.resolution, aspect: b.aspect }, AbortSignal.timeout(900_000));
    res.json({ url: `/api/uploads/${saveUpload(`test${v.mime === 'video/webm' ? '.webm' : '.mp4'}`, v)}`, bytes: v.bytes.length, usd: v.usd });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, b.choice.model));
  }
});

// One sentence through the model in use, to see that it still answers (the Test button of its card).
// Another model than the one in use is tried too, unless it is local: llama.cpp runs one embedding model at a time.
settings.post('/embedding/test', async (req, res) => {
  const asked = z.object({ choice: EmbedChoice.optional() }).parse(req.body ?? {}).choice;
  const used = embedChoice();
  const c = asked ? withSavedKey(asked, used) : used;
  if (!c) throw new HttpError(400, 'No embedding model is in use');
  if (asked && choiceProvider(c).kind === 'llamacpp' && (c.providerId !== used?.providerId || c.model !== used?.model)) throw new HttpError(400, 'Use it first: a local embedding model is tried once it runs');
  try {
    const [v] = await embed(c, ['Hello, this is a test sentence.'], AbortSignal.timeout(120_000), { explicit: true });
    res.json({ dims: v.length });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, c.model));
  }
});

// Embeds every notebook source now rather than as questions reach them.
settings.post('/embedding/build', (_req, res) => {
  const c = embedChoice();
  if (!c) throw new HttpError(400, 'Pick an embedding model first');
  const p = choiceProvider(c);
  assertMayUse(p);
  checkPaidRequest(p, { kind: 'embed', isExplicit: true, peekBypass: true });
  void embedAllSources(undefined, true);
  res.json(embedStatus());
});

// ?all=1: every vector; otherwise those of the models not in use. Not while vectors are being made, which would add
// some back at once.
settings.delete('/embedding/vectors', (req, res) => {
  if (job.running) throw new HttpError(409, 'Vectors are being made: wait until it finishes, or turn embedding off first');
  const deleted = deleteVectors(req.query.all === '1');
  res.json({ deleted, ...embedStatus() });
});

// Vision OCR model role (rag/ocr-vision.ts); null = "Same as chat".
settings.get('/ocr-model', (_req, res) => void res.json({ choice: publicChoice(ocrModelChoice()) }));
settings.put('/ocr-model', (req, res) => {
  const choice = withSavedKey(z.object({ choice: ModelChoice.nullable() }).parse(req.body).choice, ocrModelChoice());
  if (choice) assertMayUse(choiceProvider(choice));
  setOcrModelChoice(choice);
  res.json({ choice: publicChoice(ocrModelChoice()) });
});
settings.post('/ocr/test', async (req, res) => {
  const choice = withSavedKey(z.object({ choice: ModelChoice }).parse(req.body).choice, ocrModelChoice())!;
  try {
    res.json({ sample: await testOcrModel(choice, AbortSignal.timeout(60_000)) });
  } catch (err) {
    throw new HttpError(400, friendlyError(err, choice.model));
  }
});

// Local OCR engine status and optional native Tesseract binary path.
settings.get('/ocr', (_req, res) => void res.json(ocrEngineStatus()));
settings.put('/ocr', (req, res) => {
  const { path: raw } = z.object({ path: z.string().trim().max(1000).nullable() }).parse(req.body);
  if (!raw) {
    run("DELETE FROM app_settings WHERE key = 'ocr_tesseract_path'");
    clearTesseractCache();
    return void res.json(ocrEngineStatus());
  }
  if (!path.isAbsolute(raw) || !isTesseractName(raw)) {
    throw new HttpError(400, 'Give the full path to a tesseract executable (e.g. C:\\Program Files\\Tesseract-OCR\\tesseract.exe).');
  }
  if (!probeTesseract(raw)) {
    throw new HttpError(400, `Could not run Tesseract at "${raw}". Check that the file exists and is a working Tesseract binary.`);
  }
  run("INSERT OR REPLACE INTO app_settings VALUES ('ocr_tesseract_path', ?)", raw);
  clearTesseractCache();
  res.json(ocrEngineStatus());
});
