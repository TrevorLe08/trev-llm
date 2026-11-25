// An agent's ask_user call (server agent/tools.ts): its questions, each with the choices it offers, and the user's
// answers put back as one message.
export interface AskQuestion {
  question: string;
  options: string[];
  multi: boolean; // several options may be picked
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

export function askQuestions(args: string): AskQuestion[] {
  let a: Record<string, unknown>;
  try {
    a = JSON.parse(args) ?? {};
  } catch {
    return [];
  }
  // older runs (and a model that ignores the list) ask one question in `question`
  const list = Array.isArray(a.questions) ? a.questions : [a];
  return list.map((q: Record<string, unknown>) => ({ question: str(q?.question), options: Array.isArray(q?.options) ? q.options.map(str).filter(Boolean) : [], multi: q?.multi === true })).filter((q) => q.question);
}

// One answer per question: the picked options and what the user wrote, or null when skipped.
export type AskAnswer = { picked: string[]; other: string } | null;

export function answersText(questions: AskQuestion[], answers: AskAnswer[]) {
  const said = (a: AskAnswer) => (a ? [...a.picked, a.other.trim()].filter(Boolean).join(', ') : '') || '(skipped)';
  if (questions.length === 1) return said(answers[0]);
  return questions.map((q, i) => `${i + 1}. ${q.question}\n→ ${said(answers[i])}`).join('\n\n');
}

// The questions of a reply that ended asking the user (its last ask_user call), so the message answering it is shown
// as questions and answers rather than as a chat bubble.
export function askedIn(m: { role: string; stats?: { finishReason?: string } | null; steps?: { calls: { id: string; name: string; args: string }[] }[] | null } | undefined) {
  if (m?.role !== 'assistant' || m.stats?.finishReason !== 'ask') return NONE;
  const call = m.steps?.flatMap((r) => r.calls).findLast((c) => c.name === 'ask_user');
  return call ? askQuestions(call.args) : NONE;
}
const NONE: AskQuestion[] = []; // one array, so a memoised message is not drawn again for a new empty one

// The plan an ask_user call carries (/plan and Plan first), as a card in the chat (components/chat/PlanCard.tsx).
export interface AskPlan {
  id: string; // the call's: its saved file on the server (agent/plans.ts)
  text: string;
  title: string; // its first heading
  about: string; // its first paragraph
}
export function planOf(c: { id: string; name: string; args: string } | undefined): AskPlan | null {
  if (c?.name !== 'ask_user') return null;
  let text = '';
  try {
    const p: unknown = JSON.parse(c.args)?.plan;
    text = typeof p === 'string' ? p.trim() : '';
  } catch {
    return null;
  }
  if (!text) return null;
  const plain = (s: string) => s.replace(/[*_`>]|\[([^\]]*)\]\([^)]*\)/g, '$1').trim();
  const title = /^#\s+(.+)$/m.exec(text)?.[1]; // its own title only: a "## Goal" is a section, not a name
  const about = text.split(/\n\s*\n/).find((b) => b.trim() && !/^\s*(#|[-*+] |\d+\. |\||```|<)/.test(b));
  return { id: c.id, text, title: title ? plain(title) : 'Implementation Plan', about: about ? plain(about.replace(/\s+/g, ' ')) : '' };
}
// the plan of a reply that ended asking the user
export const askedPlan = (m: Parameters<typeof askedIn>[0]) =>
  m?.role === 'assistant' && m.stats?.finishReason === 'ask' ? planOf(m.steps?.flatMap((r) => r.calls).findLast((c) => c.name === 'ask_user')) : null;
// Proceed on a plan: each question gets its first choice (the one the agent recommends)
export const proceedText = (qs: AskQuestion[]) => answersText(qs, qs.map((q) => ({ picked: [q.options[0] ?? 'Proceed'], other: '' })));

// answersText read back: one answer per question. A message typed in the chat box instead is the answer to them all
// (null: shown once, under every question).
export function splitAnswers(questions: AskQuestion[], text: string): string[] | null {
  if (questions.length === 1) return [text];
  const found = questions.map((q, i) => new RegExp(`(?:^|\\n\\n)${i + 1}\\. [^\\n]*\\n→ ([\\s\\S]*?)(?=\\n\\n\\d+\\. |$)`).exec(text)?.[1]);
  return found.every((a) => a !== undefined) ? (found as string[]) : null;
}
