import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { ChatCompletionContentPart, ChatCompletionContentPartImage, ChatCompletionMessageParam } from 'openai/resources/chat/completions';
import { UPLOAD_DIR, type AttachmentRow, type MessageRow } from '../core/db.ts';
import { expandSkillCommand, scanSkills } from '../tools/skills.ts';
import type { Round, ToolCall } from '../tools/index.ts';
import { attachmentsOf, loadAttachments } from './store.ts';

export const toolCallParams = (calls: ToolCall[]) =>
  calls.map((c) => ({ id: c.id, type: 'function' as const, function: { name: c.name, arguments: c.args }, ...(c.extra ? { extra_content: c.extra } : {}) }));

// A past tool-using reply is replayed as real tool messages when tools are on; otherwise (other model, tools off)
// it is flattened to text, since many providers reject tool messages in a request without tools.
function assistantHistory(m: MessageRow, nativeTools: boolean): ChatCompletionMessageParam[] {
  const rounds: Round[] | null = m.steps_json ? JSON.parse(m.steps_json) : null;
  if (!rounds) return [{ role: 'assistant', content: m.content }];
  if (!nativeTools) {
    const text = rounds
      .flatMap((r) => [r.content, ...r.calls.map((c) => `[Đã gọi tool ${c.name}(${c.args}) → ${(c.result ?? '').slice(0, 2000)}]`)])
      .filter(Boolean)
      .join('\n\n');
    return [{ role: 'assistant', content: text }];
  }
  return rounds.flatMap((r): ChatCompletionMessageParam[] =>
    r.calls.length
      ? [
          { role: 'assistant', content: r.content || null, tool_calls: toolCallParams(r.calls) },
          ...r.calls.map((c) => ({ role: 'tool' as const, tool_call_id: c.id, content: c.result ?? '' })),
        ]
      : r.content
        ? [{ role: 'assistant', content: r.content }]
        : [],
  );
}

export const imagePart = (f: AttachmentRow): ChatCompletionContentPartImage => ({
  type: 'image_url',
  image_url: { url: `data:${f.mime};base64,${readFileSync(path.join(UPLOAD_DIR, f.id)).toString('base64')}` },
});

export function toApiMessages(history: MessageRow[], systemPrompt: string, nativeTools: boolean): ChatCompletionMessageParam[] {
  const out: ChatCompletionMessageParam[] = systemPrompt.trim() ? [{ role: 'system', content: systemPrompt }] : [];
  const skills = history.some((m) => m.role === 'user' && m.content.includes('/')) ? scanSkills() : [];
  for (const m of history) {
    if (m.role === 'assistant') {
      out.push(...assistantHistory(m, nativeTools));
      continue;
    }
    const content = expandSkillCommand(m.content, skills);
    const files = loadAttachments(attachmentsOf(m).map((a) => a.id));
    if (!files.length) {
      out.push({ role: 'user', content });
      continue;
    }
    const parts: ChatCompletionContentPart[] = [];
    let text = content;
    for (const f of files) {
      if (f.mime.startsWith('image/')) {
        parts.push(imagePart(f));
      } else {
        text += `\n\n--- File: ${f.name} ---\n${f.text ?? ''}`;
      }
    }
    out.push({ role: 'user', content: [{ type: 'text', text }, ...parts] });
  }
  return out;
}
