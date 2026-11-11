import assert from 'node:assert/strict';
import { test } from 'node:test';
import { pickedPath } from '../../src/core/pick.ts';

test('the picked path is what PowerShell printed after any progress record', () => {
  assert.equal(pickedPath('D:\\Test'), 'D:\\Test');
  assert.equal(pickedPath('#< CLIXML\r\n<Objs Version="1.1.0.1"><Obj S="progress"></Obj></Objs>E:\\Học tập\\C++'), 'E:\\Học tập\\C++');
  assert.equal(pickedPath('\r\n'), ''); // cancelled
});
