// LaTeX as plain Unicode text, for the files that cannot hold maths (Word, PDF, Excel, slides): `\forall x \in A` →
// "∀x ∈ A", `\dfrac{a+b}{2}` → "(a+b)/2", `x^{2}` → "x²". The AI writes maths as $…$ (ui-blocks.ts MATH_STYLE).
// shortcut: an approximation (no stacked fractions, matrices or big operators with limits above); write Word's own
// maths (OMML) if exact formulas in files are wanted.

const GREEK = 'alpha α beta β gamma γ delta δ epsilon ϵ varepsilon ε zeta ζ eta η theta θ vartheta ϑ iota ι kappa κ lambda λ mu μ nu ν xi ξ pi π varpi ϖ rho ρ varrho ϱ sigma σ varsigma ς tau τ upsilon υ phi ϕ varphi φ chi χ psi ψ omega ω Gamma Γ Delta Δ Theta Θ Lambda Λ Xi Ξ Pi Π Sigma Σ Upsilon Υ Phi Φ Psi Ψ Omega Ω';
const SYMBOLS =
  'forall ∀ exists ∃ nexists ∄ neg ¬ lnot ¬ land ∧ wedge ∧ lor ∨ vee ∨ to → rightarrow → leftarrow ← gets ← Rightarrow ⇒ implies ⇒ Leftarrow ⇐ impliedby ⇐ ' +
  'Leftrightarrow ⇔ iff ⇔ leftrightarrow ↔ longrightarrow ⟶ Longrightarrow ⟹ longleftrightarrow ⟷ Longleftrightarrow ⟺ mapsto ↦ uparrow ↑ downarrow ↓ ' +
  'le ≤ leq ≤ leqslant ≤ ge ≥ geq ≥ geqslant ≥ ne ≠ neq ≠ approx ≈ equiv ≡ sim ∼ simeq ≃ cong ≅ propto ∝ ll ≪ gg ≫ pm ± mp ∓ times × div ÷ cdot · circ ∘ ' +
  'bullet • ast ∗ star ⋆ in ∈ notin ∉ ni ∋ subset ⊂ subseteq ⊆ subsetneq ⊊ supset ⊃ supseteq ⊇ nsubseteq ⊈ cup ∪ cap ∩ bigcup ⋃ bigcap ⋂ setminus ∖ ' +
  'emptyset ∅ varnothing ∅ infty ∞ partial ∂ nabla ∇ sum ∑ prod ∏ coprod ∐ int ∫ iint ∬ oint ∮ therefore ∴ because ∵ ldots … dots … cdots ⋯ vdots ⋮ ddots ⋱ ' +
  'oplus ⊕ ominus ⊖ otimes ⊗ odot ⊙ perp ⊥ parallel ∥ mid ∣ nmid ∤ angle ∠ triangle △ top ⊤ bot ⊥ vdash ⊢ models ⊨ lceil ⌈ rceil ⌉ lfloor ⌊ rfloor ⌋ ' +
  'langle ⟨ rangle ⟩ prime ′ ell ℓ aleph ℵ hbar ℏ Re ℜ Im ℑ wp ℘ checkmark ✓ square □ blacksquare ■ diamond ⋄ lt < gt > vert | Vert ‖ lvert | rvert | ' +
  'lbrace { rbrace } backslash \\ colon : degree °';
const pairs = (s: string) => Object.fromEntries(s.split(' ').flatMap((w, i, a) => (i % 2 ? [] : [[w, a[i + 1]]])));
const SYM: Record<string, string> = { ...pairs(GREEK), ...pairs(SYMBOLS) };
const GREEK_NAMES = new Set(Object.keys(pairs(GREEK)));
// written against what follows, unlike an operator or a relation
const TIGHT = new Set(
  'forall exists nexists neg lnot partial nabla sum prod coprod int iint oint infty emptyset varnothing prime ell aleph hbar Re Im wp lceil rceil lfloor rfloor langle rangle lbrace rbrace vert lvert rvert Vert ldots dots cdots vdots ddots degree checkmark square blacksquare diamond triangle angle top bot backslash'.split(' '),
);
// \sin x reads "sin x"
const NAMES = new Set('sin cos tan cot sec csc arcsin arccos arctan sinh cosh tanh log ln lg exp lim liminf limsup max min sup inf det dim ker deg gcd lcm arg Pr hom mod bmod'.split(' '));
const SPACES: Record<string, string> = { ',': ' ', ':': ' ', ';': ' ', ' ': ' ', '>': ' ', quad: ' ', qquad: ' ', '!': '', enspace: ' ', thinspace: ' ' };
const DROP = new Set('left right big Big bigg Bigg bigl bigr Bigl Bigr biggl biggr displaystyle textstyle scriptstyle limits nolimits middle'.split(' '));
const KEEP = new Set('text textbf textit textrm texttt mathrm mathit mathbf mathsf mathtt mathcal mathscr mathfrak boldsymbol bm operatorname mbox hbox'.split(' '));
const ACCENT: Record<string, string> = { overline: '̅', bar: '̅', vec: '⃗', hat: '̂', widehat: '̂', tilde: '̃', widetilde: '̃', dot: '̇', ddot: '̈', underline: '̲' };
const BB: Record<string, string> = { N: 'ℕ', Z: 'ℤ', Q: 'ℚ', R: 'ℝ', C: 'ℂ', P: 'ℙ', H: 'ℍ', K: '𝕂', F: '𝔽', E: '𝔼', '1': '𝟙' };
const SUP: Record<string, string> = pairs('0 ⁰ 1 ¹ 2 ² 3 ³ 4 ⁴ 5 ⁵ 6 ⁶ 7 ⁷ 8 ⁸ 9 ⁹ + ⁺ - ⁻ − ⁻ = ⁼ ( ⁽ ) ⁾ n ⁿ i ⁱ a ᵃ b ᵇ c ᶜ d ᵈ e ᵉ f ᶠ g ᵍ h ʰ j ʲ k ᵏ l ˡ m ᵐ o ᵒ p ᵖ r ʳ s ˢ t ᵗ u ᵘ v ᵛ w ʷ x ˣ y ʸ z ᶻ T ᵀ ∘ ° ′ ′ * *');
const SUB: Record<string, string> = pairs('0 ₀ 1 ₁ 2 ₂ 3 ₃ 4 ₄ 5 ₅ 6 ₆ 7 ₇ 8 ₈ 9 ₉ + ₊ - ₋ − ₋ = ₌ ( ₍ ) ₎ a ₐ e ₑ h ₕ i ᵢ j ⱼ k ₖ l ₗ m ₘ n ₙ o ₒ p ₚ r ᵣ s ₛ t ₜ u ᵤ v ᵥ x ₓ');

// A part of a fraction or a root: in brackets unless it is one symbol or already bracketed.
const wrap = (s: string) => (/^[\p{L}\p{N}.,′]+$/u.test(s) || /^\(.*\)$/.test(s) ? s : `(${s})`);

export function latexText(tex: string): string {
  const s = tex;
  let i = 0;
  const skip = () => {
    while (s[i] === ' ' || s[i] === '\n') i++;
  };
  const group = (close: string) => {
    let out = '';
    i++;
    while (i < s.length && s[i] !== close) out += item();
    i++;
    return out;
  };
  const arg = () => {
    skip();
    if (s[i] === '{') return group('}');
    return item();
  };
  const script = (body: string, map: Record<string, string>, mark: string) => {
    const t = body.trim();
    if (map === SUP && (t === '∘' || t === '\\circ')) return '°';
    const chars = [...t];
    return chars.length && chars.every((c) => map[c]) ? chars.map((c) => map[c]).join('') : `${mark}${wrap(t)}`;
  };
  const command = (): string => {
    i++;
    const name = /[a-zA-Z]/.test(s[i] ?? '') ? /^[a-zA-Z]+/.exec(s.slice(i))![0] : (s[i] ?? '');
    i += name.length;
    if (/^[a-zA-Z]/.test(name)) skip(); // TeX eats the spaces after a command's name
    if (name in SPACES) return SPACES[name];
    if (DROP.has(name)) {
      if (s[i] === '.') i++; // \left. is no bracket at all
      return '';
    }
    if (name === 'not') return ` ${item().trim()}̸ `; // \not\in: the next symbol crossed out
    if (name in SYM) return TIGHT.has(name) || GREEK_NAMES.has(name) ? SYM[name] : ` ${SYM[name]} `; // operators and relations get spaces, as TeX sets them
    if (NAMES.has(name)) return name === 'bmod' ? ' mod ' : /[\p{L}\p{N}\\]/u.test(s[i] ?? '') ? `${name} ` : name; // \sin x: "sin x", \sin(x): "sin(x)"
    if (KEEP.has(name)) return arg();
    if (name === 'mathbb') {
      const a = arg();
      return [...a].map((c) => BB[c] ?? c).join('');
    }
    if (name in ACCENT) return [...arg()].map((c) => c + ACCENT[name]).join('');
    if (name === 'frac' || name === 'dfrac' || name === 'tfrac' || name === 'cfrac') {
      const a = arg();
      return `${wrap(a)}/${wrap(arg())}`;
    }
    if (name === 'binom' || name === 'dbinom' || name === 'tbinom') {
      const n = arg();
      return `C(${n}, ${arg()})`;
    }
    if (name === 'sqrt') {
      skip();
      const n = s[i] === '[' ? group(']') : '';
      const x = arg();
      return `${n ? script(n, SUP, '') : ''}√${wrap(x)}`;
    }
    if (name === 'pmod') return ` (mod ${arg()})`;
    if (name === 'begin' || name === 'end') return arg(), '';
    if (name === '\\') return '; ';
    return name; // \{ \} \% \$ \# \& \_ and unknown commands: their own text
  };
  function item(): string {
    const c = s[i];
    if (c === '\\') return command();
    if (c === '{') return group('}');
    if (c === '}') return i++, '';
    if (c === '^' || c === '_') {
      i++;
      return script(arg(), c === '^' ? SUP : SUB, c);
    }
    i++;
    if (c === '~') return ' ';
    if (c === '&') return (skip(), s[i] === '=' ? ' ' : ', '); // a column of cases, or before = in aligned lines
    if (c === "'") return '′';
    return c;
  }
  let out = '';
  while (i < s.length) out += item();
  return out
    .replace(/[ \n]+/g, ' ')
    .replace(/ +([,.;)\]}⌉⌋⟩])/g, '$1')
    .replace(/([([{⌈⌊⟨]) +/g, '$1')
    .replace(/^; |; $/g, '')
    .trim()
    .normalize('NFC'); // ∈ and its stroke as one ∉
}

// Markdown with its maths ($…$, $$…$$) as text, outside code; what replaces it is escaped so Markdown leaves it as is.
// A dollar amount ("$5 and $10") is not maths: the inside may not start or end with a space, nor be followed by a digit.
const DISPLAY = /\$\$([\s\S]+?)\$\$/g;
const INLINE = /(?<![\\$\w])\$(?![\s$])([^$\n]+?)(?<![\s\\])\$(?![\d$])/g;
// A string's maths as text, for the slide images and the .pptx (no Markdown around it to escape for).
export const mathAsText = (s: string) => s.replace(DISPLAY, (_, t: string) => latexText(t)).replace(INLINE, (_, t: string) => latexText(t));

export function mathToText(md: string) {
  const esc = (t: string) => t.replace(/[\\*_`[\]<>|~$#]/g, '\\$&');
  const prose = (p: string) =>
    p
      .split(/(`+[^`]*`+)/) // inline code stays
      .map((q, j) =>
        j % 2
          ? q
          : q.replace(DISPLAY, (_, t: string) => esc(latexText(t))).replace(INLINE, (_, t: string) => esc(latexText(t))),
      )
      .join('');
  // fenced code blocks stay
  return md
    .split(/(^(?:`{3,}|~{3,})[^\n]*\n[\s\S]*?\n(?:`{3,}|~{3,})[ \t]*$)/m)
    .map((part, j) => (j % 2 ? part : prose(part)))
    .join('');
}
