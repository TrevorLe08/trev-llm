import assert from 'node:assert/strict';
import { test } from 'node:test';
import { friendlyError, innermost } from '../../src/core/http.ts';

test("an error nested as JSON in JSON reads as its innermost message; a busy model says so", () => {
  // what Gemini's 503 looks like through 9Router
  const raw = '{"error":{"message":"{\\n  \\"error\\": {\\n    \\"code\\": 503,\\n    \\"message\\": \\"This model is currently experiencing high demand. Please try again later.\\",\\n    \\"status\\": \\"UNAVAILABLE\\"\\n  }\\n}\\n","code":503,"status":"Service Unavailable"}}';
  assert.equal(innermost(raw), 'This model is currently experiencing high demand. Please try again later.');
  assert.equal(friendlyError(Object.assign(new Error(raw), { status: 503 }), '9Router'), 'The model is busy at 9Router (503): This model is currently experiencing high demand. Please try again later.');
  assert.equal(innermost('plain words'), 'plain words');
  assert.equal(friendlyError(new Error('{"message":"bad \\"quote"}'), 'X'), 'bad "quote');
});
