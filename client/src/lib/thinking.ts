// Thinking split at the lines that are only a bold title ("**Comparing Structs**"), as many models write it.
// Text before the first title, or thinking with no titles at all, is one untitled step.
export function thinkingSteps(text: string) {
  const steps: { title?: string; body: string }[] = [];
  for (const line of text.split('\n')) {
    const title = /^\s*\*\*(.+?):?\*\*:?\s*$/.exec(line)?.[1];
    if (title) steps.push({ title, body: '' });
    else if (steps.length) steps[steps.length - 1].body += `${line}\n`;
    else steps.push({ body: `${line}\n` });
  }
  return steps.map((s) => ({ ...s, body: s.body.trim() })).filter((s) => s.title || s.body);
}
