import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ThinkSplitter, isMisroutedProgressNote } from '../../src/models/reasoning.ts';

test('ThinkSplitter handles tags split across chunks', () => {
  const s = new ThinkSplitter();
  let content = '';
  let reasoning = '';
  for (const chunk of ['<th', 'ink>plan ', 'it</thi', 'nk>', 'Hello <', 'b>']) {
    const o = s.push(chunk);
    content += o.content;
    reasoning += o.reasoning;
  }
  content += s.flush().content;
  assert.equal(reasoning, 'plan it');
  assert.equal(content, 'Hello <b>');
});

test('ThinkSplitter keeps unfinished thinking as reasoning', () => {
  const s = new ThinkSplitter();
  assert.deepEqual(s.push('<think>still going'), { content: '', reasoning: 'still going' });
  assert.deepEqual(s.flush(), { content: '', reasoning: '' });
});

test('isMisroutedProgressNote promotes GPT/Codex user-facing progress notes without promoting genuine thinking', () => {
  assert.equal(isMisroutedProgressNote('gpt-6-luna', 'Tớ sẽ rà CSS mobile trước, rồi mở trang ở viewport điện thoại để kiểm tra hiển thị thực tế và chỉnh nếu thấy điểm vướng nhé.'), true);
  assert.equal(isMisroutedProgressNote('openai/gpt-6-luna', 'Đã xem ảnh mobile: bố cục nhìn ổn. Tớ sẽ mở lại ở viewport điện thoại thật để xác nhận thao tác nữa nhé.'), true);
  assert.equal(isMisroutedProgressNote('codex-mini', 'Reading the config to see which port it uses.'), true);

  // Genuine structured or meta reasoning stays inside Thinking
  assert.equal(isMisroutedProgressNote('gpt-6-luna', '**Checking mobile layout**\nI should inspect index.html first.'), false);
  assert.equal(isMisroutedProgressNote('gpt-6-luna', 'First paragraph.\n\nSecond paragraph.'), false);
  assert.equal(isMisroutedProgressNote('gpt-6-luna', '- Step 1\n- Step 2'), false);
  assert.equal(isMisroutedProgressNote('gpt-6-luna', 'The user wants me to inspect the CSS layout for mobile viewports.'), false);
  assert.equal(isMisroutedProgressNote('gpt-6-luna', 'x'.repeat(460)), false);
  // short English thinking to itself, one sentence: still thinking, not a note to the user
  for (const s of ['I need to check package.json before editing.', 'I should look at the tests first.', 'I must not touch the lock file.', 'I have to find where the port is set.'])
    assert.equal(isMisroutedProgressNote('gpt-6-luna', s), false, s);
  assert.equal(isMisroutedProgressNote('gpt-6-luna', "I'll read the config to see which port it uses."), true); // what it is doing, told to the user

  // Non-GPT models are left untouched
  assert.equal(isMisroutedProgressNote('claude-sonnet-4-6', 'Tớ sẽ kiểm tra file index.html nhé.'), false);
  assert.equal(isMisroutedProgressNote('gemini-3.5-flash', 'Reading index.html now.'), false);
  assert.equal(isMisroutedProgressNote('deepseek-reasoner', 'Reading index.html now.'), false);
});
