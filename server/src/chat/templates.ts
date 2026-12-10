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
