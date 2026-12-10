// Files to start from in a Trev (the Files list's New menu): written the way the AI writes them, so they open in the same
// editors (document, slides, cells) and the AI can go on with them. The dashboard is a page that reads its data through
// window.trev.tool each time it opens; until it is connected it shows sample numbers and says so.

export const TEMPLATES = {
  doc: {
    path: 'Untitled document.docx',
    text: `# Document title

What this document is for, in one sentence.

## Background

Why this matters now.

## Details

| Item | Owner | Due |
| --- | --- | --- |
| First item |  |  |

## Next steps

- [ ] First step
- [ ] Second step
`,
  },
  slides: {
    path: 'Untitled slides.pptx',
    text: `# Presentation title
A subtitle

## The goal
- What this talk is for
- Why it matters now

## Three key points
1. First point
2. Second point
3. Third point

## Next steps
- Who does what
- By when

Note: Close with the one thing to remember.
`,
  },
  richSlides: {
    path: 'Untitled deck.deck.html',
    text: `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Untitled Deck</title>
<style>
  :root {
    --bg: #0f172a;
    --surface: #1e293b;
    --border: rgba(148, 163, 184, 0.22);
    --fg: #f8fafc;
    --muted: #94a3b8;
    --accent: #38bdf8;
    --accent-soft: rgba(56, 189, 248, 0.14);
  }
  * { box-sizing: border-box; }
  body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif; background: #020617; color: var(--fg); }
  .slide {
    width: 1280px; height: 720px; padding: 64px 72px;
    background: var(--bg); color: var(--fg);
    display: flex; flex-direction: column; justify-content: space-between;
  }
  .eyebrow { font-size: 13px; font-weight: 700; letter-spacing: 0.12em; text-transform: uppercase; color: var(--accent); margin: 0 0 12px; }
  h1 { font-size: 56px; line-height: 1.08; margin: 0 0 18px; letter-spacing: -0.02em; }
  h2 { font-size: 38px; line-height: 1.15; margin: 0; letter-spacing: -0.02em; }
  h3 { font-size: 20px; margin: 0 0 8px; }
  p { margin: 0; color: var(--muted); font-size: 20px; line-height: 1.5; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px; margin: 36px 0 auto; }
  .cols { display: grid; grid-template-columns: 1fr 1fr; gap: 28px; margin: 36px 0 auto; }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 16px; padding: 28px; display: flex; flex-direction: column; gap: 10px;
  }
  .badge {
    width: fit-content; padding: 4px 10px; border-radius: 999px;
    background: var(--accent-soft); color: var(--accent); font-size: 12px; font-weight: 700;
  }
  ul { margin: 0; padding-left: 20px; color: var(--muted); font-size: 18px; line-height: 1.65; }
  .foot { display: flex; justify-content: space-between; font-size: 13px; color: var(--muted); border-top: 1px solid var(--border); padding-top: 16px; }
</style>
</head>
<body>
<section class="slide" data-title="Presentation Title">
  <div>
    <p class="eyebrow">Overview</p>
    <h1>Presentation Title</h1>
    <p style="max-width: 720px;">A short subtitle explaining what this presentation covers. Double-click any text to edit it directly.</p>
  </div>
  <div class="foot"><span>Untitled Deck</span><span>01 / 03</span></div>
</section>

<section class="slide" data-title="Three Key Points">
  <div>
    <p class="eyebrow">Highlights</p>
    <h2>Three key points to focus on</h2>
  </div>
  <div class="cards">
    <div class="card"><span class="badge">01</span><h3>Clear Structure</h3><p>One strong idea per slide keeps attention focused.</p></div>
    <div class="card"><span class="badge">02</span><h3>Visual Hierarchy</h3><p>Use cards, metrics, and short phrases instead of dense text.</p></div>
    <div class="card"><span class="badge">03</span><h3>Direct Control</h3><p>Double-click text to tweak wording or ask the AI to revise one slide.</p></div>
  </div>
  <div class="foot"><span>Three Key Points</span><span>02 / 03</span></div>
  <aside class="notes">Summarize why each pillar matters before comparing options on the next slide.</aside>
</section>

<section class="slide" data-title="Comparison &amp; Next Steps">
  <div>
    <p class="eyebrow">Decision</p>
    <h2>Current state vs. Target state</h2>
  </div>
  <div class="cols">
    <div class="card">
      <h3>Before</h3>
      <ul><li>Manual formatting slide by slide</li><li>Hard to customize visual layouts</li></ul>
    </div>
    <div class="card">
      <h3>After</h3>
      <ul><li>Self-contained 16:9 HTML/CSS design</li><li>Inline edits and one-click PDF/PPTX export</li></ul>
    </div>
  </div>
  <div class="foot"><span>Comparison &amp; Next Steps</span><span>03 / 03</span></div>
  <aside class="notes">Close with concrete owners and next milestones.</aside>
</section>
</body>
</html>
`,
  },
  sheet: {
    path: 'Untitled sheet.xlsx',
    text: `## Budget
| Item | Quantity | Unit price | Total |
| --- | --- | --- | --- |
| Item A | 2 | 100 | =B2*C2 |
| Item B | 5 | 40 | =B3*C3 |
| Total |  |  | =SUM(D2:D3) |
`,
  },
  dashboard: {
    path: 'Dashboard.html',
    text: `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<title>Dashboard</title>
<script src="/api/page-libs/chart.js"></script>
<style>
  body { font-family: system-ui, sans-serif; margin: 24px; color: #111827; background: #f9fafb; }
  h1 { font-size: 22px; margin: 0 0 4px; }
  .hint { color: #6b7280; font-size: 13px; margin: 0 0 16px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: 16px; }
  .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; padding: 16px; }
  .card h2 { font-size: 15px; margin: 0 0 12px; }
  .src { color: #6b7280; font-size: 12px; margin: 10px 0 0; }
  .src.error { color: #b91c1c; }
</style>
</head>
<body>
<h1>Dashboard</h1>
<p class="hint">Sample numbers for now. Ask the AI in this Trev's chat to read each chart from an MCP tool: the page then reads fresh data each time it opens.</p>
<div class="grid" id="grid"></div>
<script>
// Each chart and where its data comes from. With source.server and source.tool it is read through
// window.trev.tool(server, tool, args) when the page opens (the app asks the user the first time); source.read turns
// the tool's answer ({ text, data }) into { labels, values }. Without them: the sample below.
const charts = [
  { title: 'Visits per day', type: 'line', source: { label: 'Sample data' }, sample: { labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], values: [120, 150, 90, 180, 210] } },
  { title: 'Sales by channel', type: 'bar', source: { label: 'Sample data' }, sample: { labels: ['Web', 'Store', 'Phone'], values: [42, 31, 12] } },
];

async function load(c) {
  if (!c.source.server || !c.source.tool) return c.sample;
  const answer = await window.trev.tool(c.source.server, c.source.tool, c.source.args || {});
  return c.source.read(answer);
}

(async () => {
  for (const c of charts) {
    const card = document.createElement('section');
    card.className = 'card';
    card.innerHTML = '<h2></h2><canvas></canvas><p class="src"></p>';
    card.querySelector('h2').textContent = c.title;
    document.getElementById('grid').append(card);
    const note = card.querySelector('.src');
    try {
      const d = await load(c);
      new Chart(card.querySelector('canvas'), { type: c.type, data: { labels: d.labels, datasets: [{ label: c.title, data: d.values, backgroundColor: '#3b82f6', borderColor: '#2563eb' }] }, options: { plugins: { legend: { display: false } } } });
      note.textContent = 'Source: ' + c.source.label + ' · Updated ' + new Date().toLocaleString();
    } catch (e) {
      note.className = 'src error';
      note.textContent = 'Could not read ' + c.source.label + ': ' + e.message;
    }
  }
})();
</script>
</body>
</html>
`,
  },
} as const;

export type TemplateKind = keyof typeof TEMPLATES;
