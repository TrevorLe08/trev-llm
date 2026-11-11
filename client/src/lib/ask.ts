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
