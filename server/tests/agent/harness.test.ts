import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
const { agentPrompt, agentTools } = await import('../../src/agent/tools.ts');
const { htmlText, searchResults, webTools } = await import('../../src/agent/web.ts');
const { renderFile } = await import('../../src/chat/office.ts');

const work = mkdtempSync(path.join(tmpdir(), 'webgenai-harness-'));
const { db } = await import('../../src/core/db.ts');
after(() => {
  db.close();
  rmSync(work, { recursive: true, force: true });
  rmSync(process.env.DATA_DIR!, { recursive: true, force: true });
});
const signal = () => new AbortController().signal;
const tools = Object.fromEntries(agentTools(work, 'all'));
const go = async (name: string, a: Record<string, unknown>) => (await tools[name].run(a, signal())).text;

test('a background command starts and returns, is read as it prints, shows in finish, and is stopped with its tree', async () => {
  const started = await go('run_command', { command: 'node -e "console.log(\'up\'); setInterval(() => {}, 1000)"', background: true });
  const id = /^Started in the background as (bg\d+)\./.exec(started)?.[1];
  assert.ok(id, started);
  // what it printed comes with its start, or with the first read that waits for it; then nothing is given twice
  const first = started.includes('up') ? started : await go('command_output', { id, wait_s: 20 });
  assert.match(first, new RegExp(`\\[${id}\\] running for \\d+ s · node -e[\\s\\S]*up`));
  assert.match(await go('command_output', { id }), /\(nothing new/);
  assert.match(await go('command_output', {}), new RegExp(`- ${id}: running for`));
  assert.match(await go('finish', { summary: 'Done.' }), new RegExp(`^Done\\.\\n\\nStill running in the background: ${id} \\(node -e`));
  assert.match(await go('command_stop', { id }), new RegExp(`^Stopped\\. \\[${id}\\] ended after \\d+ s, exit code: `));
  assert.equal(await go('finish', { summary: 'Done.' }), 'Done.');
  await assert.rejects(tools.command_output.run({ id: 'bg999' }, signal()), /No background command bg999 in this folder/);
  // one that ends by itself says how, and a run in another folder cannot reach it
  const quick = await go('run_command', { command: 'node -e "console.log(42); process.exit(3)"', background: true });
  const qid = /as (bg\d+)\./.exec(quick)![1];
  const ended = quick.includes('exit code') ? quick : await go('command_output', { id: qid, wait_s: 20 });
  assert.match(ended, /ended after \d+ s, exit code: 3/);
  const other = Object.fromEntries(agentTools(tmpdir(), 'all'));
  await assert.rejects(other.command_stop.run({ id: qid }, signal()), /No background command/);
});

test('a dev server’s address is read from what it printed', async () => {
  const { serverUrl } = await import('../../src/agent/background.ts');
  assert.equal(serverUrl('  VITE v5.0.0  ready\n  ➜  Local:   http://localhost:5173/\n  ➜  Network: http://192.168.1.5:5173/'), 'http://localhost:5173/');
  assert.equal(serverUrl('Server running at http://0.0.0.0:3000.'), 'http://localhost:3000');
  assert.equal(serverUrl('  ▲ Next.js 14\n  - Local:        http://127.0.0.1:3001/app'), 'http://127.0.0.1:3001/app');
  assert.equal(serverUrl('Example app listening on port 8080'), 'http://localhost:8080');
  assert.equal(serverUrl('compiled 12 files'), null);
});

test('ws_search gives the lines around a match; ws_read reads Word and PDF files, pages long lines, and sends a picture to screenshot', async () => {
  writeFileSync(path.join(work, 'a.txt'), ['one', 'two', 'needle here', 'four', 'five', 'six', 'seven', 'needle again', 'nine'].join('\n'));
  assert.equal(await go('ws_search', { query: 'needle', context: 1 }), ['a.txt-2- two', 'a.txt:3: needle here', 'a.txt-4- four', '--', 'a.txt-7- seven', 'a.txt:8: needle again', 'a.txt-9- nine'].join('\n'));
  assert.equal(await go('ws_search', { query: 'needle' }), 'a.txt:3: needle here\na.txt:8: needle again'); // as before without context
  // matches close together share their lines, each line once
  assert.equal(await go('ws_search', { query: 'needle|four', regex: true, context: 1, glob: 'a.txt' }), ['a.txt-2- two', 'a.txt:3: needle here', 'a.txt:4: four', 'a.txt-5- five', '--', 'a.txt-7- seven', 'a.txt:8: needle again', 'a.txt-9- nine'].join('\n'));

  writeFileSync(path.join(work, 'report.docx'), await renderFile('docx', '# Báo cáo\n\nDoanh thu quý 3 tăng 12%.'));
  assert.match(await go('ws_read', { path: 'report.docx' }), /Doanh thu quý 3 tăng 12%/);
  writeFileSync(path.join(work, 'report.pdf'), await renderFile('pdf', '# Report\n\nRevenue grew 12% in the third quarter.'));
  assert.match(await go('ws_read', { path: 'report.pdf' }), /^1: [\s\S]*Revenue grew 12%[\s\S]*\[lines 1-\d+ of \d+\]$/);

  writeFileSync(path.join(work, 'long.txt'), Array.from({ length: 50 }, (_, i) => `${i + 1} ${'x'.repeat(1000)}`).join('\n'));
  const part = await go('ws_read', { path: 'long.txt' });
  const next = Number(/\[lines 1-\d+ of 50: call ws_read with from (\d+) for more\]$/.exec(part)?.[1]);
  assert.ok(next > 2 && next < 50 && part.length < 12_000, part.slice(-80)); // cut at a line, and the note says where to go on
  assert.match(await go('ws_read', { path: 'long.txt', from: next }), new RegExp(`^${next}: ${next} x`));

  writeFileSync(path.join(work, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64'));
  await assert.rejects(tools.ws_read.run({ path: 'dot.png' }, signal()), /is a picture: look at it with screenshot/);
});

test('the agent prompt names the computer, the branch, and where to keep what it is told to remember', () => {
  const p = agentPrompt(work);
  assert.match(p, process.platform === 'win32' ? /This computer: Windows; run_command is Windows PowerShell 5\.1/ : /This computer: (macOS|Linux); run_command is sh/);
  assert.match(p, /background set: read it with command_output/);
  assert.match(p, /add it to AGENTS\.md/);
  assert.match(p, /do not draft full file contents/);
  assert.match(p, /never with ls, .*Select-String/); // look with ws_list, ws_search, ws_read, not the shell
  assert.doesNotMatch(p, /git repository/);
  writeFileSync(path.join(work, 'CLAUDE.md'), 'Build with make.');
  assert.match(agentPrompt(work), /add it to CLAUDE\.md/); // the rules file the folder already has
  assert.doesNotMatch(agentPrompt(null), /This computer|AGENTS\.md|do not draft full file contents/); // a run in the app only
});

test("the agent prompt says what each kind of request allows, guards the user's work and programs, and checks every part of the request", () => {
  const p = agentPrompt(work);
  assert.match(p, /a question, an explanation or a review gets an answer, with no edits; "why does X fail" gets the cause, and a fix only when they asked for one/);
  assert.match(p, /Changes in the folder that you did not make .* are the user's work: never delete, revert or overwrite them/);
  assert.match(p, /After a command that installs packages or generates files, see what it changed \(git status/);
  assert.match(p, /Never stop or restart a program you did not start.*start yours on another port/);
  assert.match(p, /Before you finish, read the user's request again and check each thing it asks for/);
  assert.match(p, /\("fix that", "it broke"\), it most likely is about what you changed last/);
  // a run in the app only: no folder, so no git or dev servers; what holds for any run stays
  const app = agentPrompt(null);
  assert.doesNotMatch(app, /git status|dev server the user runs|user's work: never delete/);
  assert.match(app, /a question, an explanation or a review gets an answer/);
  assert.match(app, /Before you finish, read the user's request again/);
});

test('agentTools approval callback takes effect immediately across approval modes', () => {
  let mode: 'ask' | 'edits' | 'all' = 'ask';
  const live = Object.fromEntries(agentTools(work, () => mode));
  assert.ok(live.ws_write.approvalKey({ path: 'x.txt', content: 'hi' }));
  assert.ok(live.run_command.approvalKey({ command: 'echo hi' }));
  mode = 'edits';
  assert.equal(live.ws_write.approvalKey({ path: 'x.txt', content: 'hi' }), null);
  assert.ok(live.run_command.approvalKey({ command: 'echo hi' }));
  mode = 'all';
  assert.equal(live.ws_write.approvalKey({ path: 'x.txt', content: 'hi' }), null);
  assert.equal(live.run_command.approvalKey({ command: 'echo hi' }), null);
});

test('web_fetch reads a page as text, asks per site, pages a long one, and stops at another site or a file that is not text', async () => {
  const site = http.createServer((req, res) => {
    if (req.url === '/moved') return void res.writeHead(302, { Location: `http://localhost:${port}/page` }).end();
    if (req.url === '/here') return void res.writeHead(301, { Location: '/page' }).end();
    if (req.url === '/bin') return void res.writeHead(200, { 'Content-Type': 'application/octet-stream' }).end(Buffer.from([0, 1, 2]));
    if (req.url === '/long') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end('y'.repeat(30_000));
    if (req.url === '/gone') return void res.writeHead(404, { 'Content-Type': 'text/html' }).end('<p>No such page</p>');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(
      '<html><head><title>Docs &amp; more</title><style>p{color:red}</style></head><body><nav><a href="/x">Menu</a></nav><h1>Tiêu đề</h1><p>Xin chào <b>bạn</b> &#8212; see <a href="/guide#top">the guide</a>.</p><ul><li>one</li><li>two</li></ul><script>ignore()</script></body></html>',
    );
  });
  await once(site.listen(0, '127.0.0.1'), 'listening');
  after(() => site.close());
  const port = (site.address() as AddressInfo).port;
  const base = `http://127.0.0.1:${port}`;
  const web = Object.fromEntries(webTools('ask'));
  const fetchPage = async (a: Record<string, unknown>) => web.web_fetch.run(a, signal());

  // this computer's pages are not asked for; another site is, by its name; a run that asks nothing asks nothing
  assert.equal(web.web_fetch.approvalKey({ url: `${base}/page` }), null);
  assert.equal(web.web_fetch.approvalKey({ url: 'https://nodejs.org/api/fs.html' }), 'agent:web:nodejs.org');
  assert.equal(web.web_search.approvalKey({ query: 'x' }), 'agent:web:search');
  assert.equal(Object.fromEntries(webTools('all')).web_fetch.approvalKey({ url: 'https://nodejs.org' }), null);
  // the mode switched in the composer mid-run: read at each call, by both tools
  let mode: 'ask' | 'edits' | 'all' = 'ask';
  const live = Object.fromEntries(webTools(() => mode));
  const keys = () => [live.web_fetch.approvalKey({ url: 'https://nodejs.org' }), live.web_search.approvalKey({ query: 'x' })];
  assert.deepEqual(keys(), ['agent:web:nodejs.org', 'agent:web:search']);
  mode = 'all';
  assert.deepEqual(keys(), [null, null]);
  mode = 'edits';
  assert.deepEqual(keys(), ['agent:web:nodejs.org', 'agent:web:search']);

  const page = await fetchPage({ url: `${base}/page` });
  assert.equal(page.ok, true, page.text);
  const body = `# Docs & more\n\n# Tiêu đề\nXin chào bạn — see [the guide](${base}/guide#top).\n- one\n- two`; // the expected text, not read from the answer
  assert.equal(page.text, `${body}\n[characters 0-${body.length} of ${body.length}]`);
  assert.equal((await fetchPage({ url: `${base}/here` })).ok, true); // sent on within the site: followed

  const long = await fetchPage({ url: `${base}/long` });
  assert.match(long.text, /\[characters 0-12000 of 30000: call web_fetch with from 12000 for more\]$/);
  assert.match((await fetchPage({ url: `${base}/long`, from: 24_000 })).text, /^y{6000}\n\[characters 24000-30000 of 30000\]$/);

  assert.match((await fetchPage({ url: `${base}/moved` })).text, /sends the reader on to another site: http:\/\/localhost:\d+\/page/);
  assert.match((await fetchPage({ url: `${base}/bin` })).text, /is not text \(application\/octet-stream\)/);
  assert.match((await fetchPage({ url: `${base}/gone` })).text, /answered 404[\s\S]*No such page/);
  await assert.rejects(fetchPage({ url: 'ftp://example.com/a' }), /Only http and https/);
  await assert.rejects(fetchPage({ url: 'https://me:secret@example.com/' }), /name or password/);
  await assert.rejects(fetchPage({ url: 'not an address' }), /is not an address/);
});

test('htmlText keeps what a reader sees; searchResults reads the search page, without its advertisements', () => {
  assert.equal(htmlText('<div>a<br>b</div><table><tr><td>x</td><td>y</td></tr></table><a href="javascript:void(0)">btn</a><a href="/p"><img src="i.png"></a>', 'https://e.com/'), 'a\nb\nx | y |\n\nbtn');
  const html = `
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/y.js?ad_domain=shop.com">An ad</a>
    <a rel="nofollow" class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fapi%2Fchild_process.html&amp;rut=abc">Child process | <b>Node.js</b></a>
    <a class="result__snippet" href="//duckduckgo.com/l/?uddg=x">The <b>child_process</b> module &amp; spawn</a>
    <a class="result__a" rel="nofollow" href="https://example.com/direct">Direct</a>`;
  assert.deepEqual(searchResults(html), [
    { title: 'Child process | Node.js', url: 'https://nodejs.org/api/child_process.html', snippet: 'The child_process module & spawn' },
    { title: 'Direct', url: 'https://example.com/direct', snippet: '' },
  ]);
  assert.deepEqual(searchResults('<html>Unusual traffic</html>'), []);
});

test('web_fetch refreshes content on from: 0 while still paging from cache when from > 0', async () => {
  let version = 1;
  const site = http.createServer((req, res) => {
    if (req.url === '/dyn') return void res.writeHead(200, { 'Content-Type': 'text/plain' }).end(`v${version}:${'a'.repeat(15_000)}`);
    res.writeHead(404).end();
  });
  await once(site.listen(0, '127.0.0.1'), 'listening');
  after(() => site.close());
  const base = `http://127.0.0.1:${(site.address() as AddressInfo).port}`;
  const fetchPage = Object.fromEntries(webTools('all')).web_fetch;

  const first = await fetchPage.run({ url: `${base}/dyn` }, signal());
  assert.match(first.text, /^v1:/);
  // paging with from > 0 uses cached v1 snapshot
  const page2 = await fetchPage.run({ url: `${base}/dyn`, from: 12_000 }, signal());
  assert.match(page2.text, /\[characters 12000-15003 of 15003\]$/);
  // after server updates, calling with omitted/0 from must fetch fresh v2
  version = 2;
  const fresh = await fetchPage.run({ url: `${base}/dyn` }, signal());
  assert.match(fresh.text, /^v2:/);
});

test('the prompt lists only the top level, and the browser comes only with /browser', async () => {
  const { mkdirSync } = await import('node:fs');
  mkdirSync(path.join(work, 'deep', 'er'), { recursive: true });
  writeFileSync(path.join(work, 'deep', 'er', 'hidden.txt'), 'x');
  const p = agentPrompt(work);
  assert.match(p, /^deep\/$/m);
  assert.doesNotMatch(p, /hidden\.txt/);
  assert.match(p, /made with \/browser: only then do you have the browser_ tools/);
  const { BROWSER_COMMAND } = await import('../../src/agent/commands.ts');
  for (const yes of ['/browser kiểm tra trang chủ', '/verify the cart, /browser', 'sửa form rồi /browser.']) assert.match(yes, BROWSER_COMMAND);
  for (const no of ['open localhost:5173 and click Save', 'kiểm tra giao diện trên browser', 'fix /browser/view.ts', 'src/browser']) assert.doesNotMatch(no, BROWSER_COMMAND);
});

test('subagents are given when the message asks to use them, not when they are the topic (no decision model)', async () => {
  const { SUBAGENT_ASKED } = await import('../../src/chat/generate.ts');
  for (const yes of ['use subagents to read the server', 'dùng subagent sửa phần client', 'chia việc cho 3 subagent', 'spawn several sub-agents', 'bro kêu subagent test giao diện trên browser di', 'M ko mở subagent kêu nó mở giao diện']) assert.match(yes, SUBAGENT_ASKED);
  for (const no of ['làm tính năng subagent cho harness này', 'add a subagent feature', 'fix the sub_agent tool', 'subagent là gì']) assert.doesNotMatch(no, SUBAGENT_ASKED);
});

test('the Subagent model called by its name asks for subagents, unless the run is of the same family', async () => {
  const { namesModel } = await import('../../src/chat/generate.ts');
  const sub = 'river/deepseek-ai/DeepSeek-V4.1-Flash-1017';
  assert.ok(namesModel('cho DeepSeek code phần client', sub, 'gemini-4-hydrogen'));
  assert.ok(!namesModel('sửa phần client', sub, 'gemini-4-hydrogen'));
  assert.ok(!namesModel('cho deepseek code phần client', sub, 'river/deepseek-ai/DeepSeek-V4.1-Pro')); // either model
  assert.ok(!namesModel('deepseeker', sub, 'gemini-4-hydrogen'));
});

test('command_output waits for output matching until; command_wait checks the command; a watch wakes on until, its end or the time', async () => {
  const { watchBackground } = await import('../../src/agent/background.ts');
  // prints a tick every 400 ms and READY after the third: a wait for any line would end at the first tick
  const started = await go('run_command', { command: 'node -e "let n = 0; const t = setInterval(() => { console.log(\'tick \' + ++n); if (n === 3) { console.log(\'READY\'); clearInterval(t); } }, 400)"', background: true });
  const id = /as (bg\d+)\./.exec(started)![1];
  const got = await go('command_output', { id, wait_s: 20, until: 'READY' });
  assert.match(got, /READY/);
  await go('command_output', { id, wait_s: 20 }); // its end
  // nothing to wait for once it ended; a bad pattern is refused before the run would park
  assert.match((await tools.command_wait.run({ id }, signal())).text, /^It is not running any more/);
  await assert.rejects(tools.command_wait.run({ id, until: '(' }, signal()), /Invalid regular expression/);
  // a watch: on what it prints (DONE after the 3 s a start waits for output, so still unread when it begins), on the time
  const later = await go('run_command', { command: 'node -e "setTimeout(() => console.log(\'DONE\'), 4500); setInterval(() => {}, 1000)"', background: true });
  const lid = /as (bg\d+)\./.exec(later)![1];
  try {
    assert.match((await tools.command_wait.run({ id: lid, until: 'DONE', minutes: 5 }, signal())).text, new RegExp(`^Waiting for ${lid} to print "DONE" or end, at most 5 min`));
    assert.equal(await new Promise((woke) => watchBackground(work, lid, /DONE/, 20_000, woke)), 'matched');
    assert.equal(await new Promise((woke) => watchBackground(work, lid, null, 50, woke)), 'timeout');
    const cancel = watchBackground(work, lid, null, 50, () => assert.fail('a cancelled watch never wakes'));
    cancel();
    await new Promise((r) => setTimeout(r, 120));
  } finally {
    await go('command_stop', { id: lid });
  }
});
