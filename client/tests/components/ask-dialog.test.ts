import assert from 'node:assert/strict';
import { test } from 'node:test';
import { answerAsk, ask, askShowing } from '@/components/layout/AskDialog.tsx';

const tick = () => new Promise((r) => setTimeout(r, 0));

test('M5.1: a second ask() while one is open waits its turn; both are answered', async () => {
  const first = ask({ title: 'One?', confirm: 'OK' });
  const second = ask({ title: 'Two?', confirm: 'OK', input: 'x' });
  await tick();
  const one = askShowing();
  assert.equal(one?.title, 'One?');
  answerAsk(one, 'yes');
  answerAsk(one, null); // a double click on the first dialog's button must not answer the second
  assert.equal(await first, 'yes');
  const two = askShowing();
  assert.equal(two?.title, 'Two?');
  answerAsk(two, 'typed');
  assert.equal(await second, 'typed');
  assert.equal(askShowing(), null);
});
