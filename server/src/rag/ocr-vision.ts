import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { createCanvas } from '@napi-rs/canvas';
import type { ChatCompletionCreateParamsStreaming, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { UPLOAD_DIR, all, get, run, type AttachmentRow, type ProviderRow } from '../core/db.ts';
import { friendlyError, HttpError } from '../core/http.ts';
import { getSetting, setSetting } from '../core/settings.ts';
import { checkPaidRequest } from '../chat/paid-guard.ts';
import { assertMayUse } from '../chat/privacy.ts';
import { streamRound } from '../chat/stream.ts';
import { AUTO } from '../models/auto.ts';
import { ModelChoice, asSaved, choiceProvider, resolveChoice } from '../models/endpoint.ts';
import { getProvider, listModels } from '../models/providers.ts';
import { ThinkSplitter } from '../models/reasoning.ts';
import { pagePng, rebuildOcrText } from './ocr.ts';

export type OcrModelChoice = ModelChoice;

/** Dedicated Vision OCR role model, or null when set to "Same as chat". */
export function ocrModelChoice(): OcrModelChoice | null {
  try {
    return resolveChoice(ModelChoice.parse(JSON.parse(getSetting('ocr_model') ?? 'null')));
  } catch {
    return null;
  }
}

export const setOcrModelChoice = (c: OcrModelChoice | null) =>
  setSetting('ocr_model', c && JSON.stringify(asSaved(c)));

/** Resolves the model/provider for Vision OCR: dedicated role if set, else the active chat model. */
export function resolveOcrTarget(fallback?: { providerId?: string; model?: string }): { provider: ProviderRow; model: string } {
  const saved = ocrModelChoice();
  if (saved) return { provider: choiceProvider(saved), model: saved.model };
  if (!fallback?.providerId || !fallback?.model || fallback.model === AUTO) {
    throw new HttpError(400, 'Pick a specific vision model in the top bar (or set one under Models → Roles → Vision OCR).');
  }
  return { provider: getProvider(fallback.providerId), model: fallback.model };
}

/** Sends a tiny PNG to verify a Vision OCR candidate model responds to multimodal input. */
export async function testOcrModel(choice: OcrModelChoice, signal: AbortSignal): Promise<string> {
  const p = choiceProvider(choice);
  assertMayUse(p);
  const c = createCanvas(48, 24);
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 48, 24);
  g.fillStyle = '#000';
  g.font = '14px sans-serif';
  g.fillText('OK', 10, 17);
  const url = `data:image/png;base64,${c.toBuffer('image/png').toString('base64')}`;
  const splitter = new ThinkSplitter();
  let reply = '';
  const body = {
    model: choice.model,
    messages: [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Reply with just: OK' },
          { type: 'image_url', image_url: { url } },
        ],
      },
    ],
    stream: true,
    stream_options: { include_usage: true },
  } as ChatCompletionCreateParamsStreaming;
  await streamRound(
    p,
    body,
    signal,
    () => {},
    (text) => {
      reply += splitter.push(text).content;
    },
    { kind: 'test' },
  );
  reply += splitter.flush().content;
  return reply.trim().slice(0, 200) || 'OK';
}

export const LOW_CONFIDENCE = 60;
export const MAX_VISION_PAGES = 50;

const VISION_PROMPT =
  'Transcribe all text on this page accurately in its original language (preserving headings, lists, tables in clean Markdown, and mathematical formulas in LaTeX $...$ or $$...$$). Output only the transcribed text with no commentary.';

export interface VisionOcrState {
  status: 'running' | 'error';
  done: number;
  total: number;
  error: string | null;
}

const active = new Map<string, VisionOcrState & { ac: AbortController }>();

export function visionState(attachmentId: string): VisionOcrState | undefined {
  const s = active.get(attachmentId);
  return s ? { status: s.status, done: s.done, total: s.total, error: s.error } : undefined;
}

export function stopVisionOcr(attachmentId: string): void {
  const s = active.get(attachmentId);
  if (!s) return;
  s.ac.abort();
  active.delete(attachmentId);
}

/** Returns 1-based page numbers whose OCR confidence fell below `LOW_CONFIDENCE`. */
export function lowConfidencePages(attachmentId: string): number[] {
  return all<{ page: number }>(
    'SELECT page FROM ocr_pages WHERE attachment_id = ? AND confidence < ? ORDER BY page',
    attachmentId,
    LOW_CONFIDENCE,
  ).map((r) => r.page);
}

/** Re-reads low-confidence (or explicitly listed) pages of an attachment with a vision model. */
export async function startVisionOcr(
  attachmentId: string,
  provider: ProviderRow,
  model: string,
  opts?: { notebookId?: string; pages?: number[] },
): Promise<VisionOcrState> {
  const att = get<AttachmentRow>('SELECT * FROM attachments WHERE id = ?', attachmentId);
  const filePath = path.join(UPLOAD_DIR, attachmentId);
  if (!att || !existsSync(filePath)) throw new HttpError(404, 'File not found');
  if (model === AUTO) throw new HttpError(400, 'Pick a specific vision model in the top bar: Auto cannot run Vision OCR.');
  assertMayUse(provider);
  checkPaidRequest(provider, { kind: 'ocr', isExplicit: true, peekBypass: true });
  if (active.get(attachmentId)?.status === 'running') {
    throw new HttpError(409, 'Vision OCR is already running for this file.');
  }

  const info = (await listModels(provider).catch(() => [])).find((m) => m.id === model);
  if (info?.vision === false) {
    throw new HttpError(400, `${model} does not support vision: pick a vision model in the top bar.`);
  }

  const target = opts?.pages?.length
    ? [...new Set(opts.pages)].filter((n) => Number.isInteger(n) && n >= 1).sort((a, b) => a - b)
    : lowConfidencePages(attachmentId);
  if (!target.length) throw new HttpError(400, 'No low-confidence pages to re-read.');
  if (target.length > MAX_VISION_PAGES) {
    throw new HttpError(400, `Too many pages at once (${target.length}): re-read up to ${MAX_VISION_PAGES} pages at a time.`);
  }

  const ac = new AbortController();
  const state: VisionOcrState & { ac: AbortController } = { status: 'running', done: 0, total: target.length, error: null, ac };
  active.set(attachmentId, state);

  void (async () => {
    try {
      const isImage = att.mime.startsWith('image/');
      for (const n of target) {
        if (ac.signal.aborted || !get('SELECT 1 FROM attachments WHERE id = ?', attachmentId)) return;
        const bytes = isImage ? readFileSync(filePath) : await pagePng(attachmentId, n);
        const mime = isImage ? att.mime : 'image/png';
        const dataUrl = `data:${mime};base64,${Buffer.from(bytes).toString('base64')}`;
        const messages: ChatCompletionMessageParam[] = [
          { role: 'system', content: VISION_PROMPT },
          {
            role: 'user',
            content: [
              { type: 'text', text: `Page ${n}:` },
              { type: 'image_url', image_url: { url: dataUrl } },
            ],
          },
        ];
        const splitter = new ThinkSplitter();
        let out = '';
        const body = { model, messages, stream: true, stream_options: { include_usage: true } } as ChatCompletionCreateParamsStreaming;
        await streamRound(
          provider,
          body,
          ac.signal,
          () => {},
          (c) => {
            out += splitter.push(c).content;
          },
          { kind: 'ocr', notebookId: opts?.notebookId, explicit: true, bypassScope: `ocr-vision-${attachmentId}` },
        );
        out += splitter.flush().content;
        if (ac.signal.aborted || !get('SELECT 1 FROM attachments WHERE id = ?', attachmentId)) return;
        run('INSERT OR REPLACE INTO ocr_pages VALUES (?, ?, ?, ?)', attachmentId, n, out.trim(), 99);
        state.done++;
      }
      if (!ac.signal.aborted && get('SELECT 1 FROM attachments WHERE id = ?', attachmentId)) {
        await rebuildOcrText(attachmentId);
      }
      if (active.get(attachmentId)?.ac === ac) active.delete(attachmentId);
    } catch (err) {
      if (ac.signal.aborted) return;
      state.status = 'error';
      state.error = friendlyError(err, provider.name);
    }
  })();

  return { status: state.status, done: state.done, total: state.total, error: state.error };
}
