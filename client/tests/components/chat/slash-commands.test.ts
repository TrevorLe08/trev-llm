import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commandsFor } from '../../../src/components/chat/SlashMenu.tsx';

const names = (notebook: boolean, agent: boolean) => commandsFor({ notebook, agent }).map((c) => c.name);

test('/tutor is offered in a notebook chat and in an agent run, the other commands only where they work', () => {
  assert.deepEqual(names(false, false), ['compact']);
  assert.deepEqual(names(true, false), ['compact', 'tutor', 'guide']);
  const agent = names(false, true);
  assert.ok(agent.includes('tutor') && agent.includes('remember') && !agent.includes('guide'));
});
