import assert from 'node:assert/strict';
import { test } from 'node:test';
import { latexText, mathToText } from '../../src/chat/latex-text.ts';

test('latexText: the maths the AI writes, as Unicode text', () => {
  const cases: [string, string][] = [
    [String.raw`\forall x, P(x)`, '∀x, P(x)'],
    [String.raw`\neg (p \land q) \equiv \neg p \lor \neg q`, '¬(p ∧ q) ≡ ¬p ∨ ¬q'],
    [String.raw`v = \dfrac{f \cdot b}{n}`, 'v = (f · b)/n'],
    ['x^2 + e^{-x} + x_{n+1}', 'x² + e⁻ˣ + xₙ₊₁'],
    [String.raw`\sqrt[3]{x+1} \le \sqrt{2}`, '³√(x+1) ≤ √2'],
    [String.raw`9{,}8\,\text{m/s}^2`, '9,8 m/s²'],
    [String.raw`\mathbb{R} \setminus \{0\}`, 'ℝ ∖ {0}'],
    [String.raw`a \notin B, a \not\in C`, 'a ∉ B, a ∉ C'],
    [String.raw`\binom{n}{k}`, 'C(n, k)'],
    [String.raw`90^\circ`, '90°'],
    [String.raw`\lim_{x \to 0} \frac{\sin x}{x}`, 'lim_(x → 0) (sin x)/x'],
    [String.raw`\left\lceil \frac{n}{2} \right\rceil`, '⌈n/2⌉'],
    [String.raw`\begin{cases} 1 & x>0 \\ 0 & x \le 0 \end{cases}`, '1, x>0; 0, x ≤ 0'],
  ];
  for (const [tex, text] of cases) assert.equal(latexText(tex), text, tex);
  assert.equal(latexText(String.raw`\unknown{x}`), 'unknownx'); // never throws
});

test('mathToText: $…$ and $$…$$ outside code, escaped for Markdown; dollar amounts and \\$ stay', () => {
  assert.equal(mathToText(String.raw`Giá $5 và $10, phí \$3`), String.raw`Giá $5 và $10, phí \$3`);
  assert.equal(mathToText('Có $a_1 * b_1$ và\n$$\n\\forall x\n$$'), 'Có a₁ \\* b₁ và\n∀x');
  assert.equal(mathToText('`$x$` và\n```\n$y$\n```\nrồi $z$'), '`$x$` và\n```\n$y$\n```\nrồi z');
});
