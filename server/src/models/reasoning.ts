// Splits streamed text into answer and <think>...</think> reasoning, even when a tag is cut across chunks.
export class ThinkSplitter {
  private buf = '';
  private inThink = false;

  push(text: string): { content: string; reasoning: string } {
    this.buf += text;
    const out = { content: '', reasoning: '' };
    const emit = (s: string) => (this.inThink ? (out.reasoning += s) : (out.content += s));
    for (;;) {
      const tag = this.inThink ? '</think>' : '<think>';
      const i = this.buf.indexOf(tag);
      if (i >= 0) {
        emit(this.buf.slice(0, i));
        this.buf = this.buf.slice(i + tag.length);
        this.inThink = !this.inThink;
        continue;
      }
      const keep = partialSuffix(this.buf, tag);
      emit(this.buf.slice(0, this.buf.length - keep));
      this.buf = this.buf.slice(this.buf.length - keep);
      return out;
    }
  }

  flush(): { content: string; reasoning: string } {
    const s = this.buf;
    this.buf = '';
    return this.inThink ? { content: '', reasoning: s } : { content: s, reasoning: '' };
  }
}

// Length of the longest end of `s` that could be the start of `tag`.
function partialSuffix(s: string, tag: string): number {
  for (let k = Math.min(tag.length - 1, s.length); k > 0; k--) if (s.endsWith(tag.slice(0, k))) return k;
  return 0;
}

// Some OpenAI/ChatGPT/Codex gateways (e.g. gpt-6-luna) emit the agent's 1-sentence progress note ("commentary")
// inside reasoning_content with empty content before calling tools. Detect that shape conservatively so genuine
// structured/multi-paragraph internal thinking is never promoted to a user-facing progress note.
export function isMisroutedProgressNote(model: string, reasoning: string | undefined): boolean {
  if (!reasoning || !/(?:^|\/)(?:gpt|chatgpt|codex|o[1-9])/i.test(model)) return false;
  const text = reasoning.trim();
  if (!text || text.length > 450) return false;
  if (/\n\s*\n/.test(text)) return false;
  if (/(?:^|\n)\s*(?:#|\*\*)/.test(text)) return false;
  if (/(?:^|\n)\s*(?:[-*•]|\d+\.|```)/.test(text)) return false;
  if (/^(?:the user|user (?:wants|asks|is asking|said|requested)|wait[,.: ]|hmm\b|okay[, ]+let'?s see|let'?s think|step \d|plan:|reasoning:|analysis:|thinking:)/i.test(text)) return false;
  if (/^I (?:need|have|ought) to\b|^I (?:should|must)\b/i.test(text)) return false; // it talking to itself ("I need to check…")
  return true;
}
