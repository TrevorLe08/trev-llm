import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stripLineNumbers } from '../../src/lib/code-lines.ts';

test('line numbers a model wrote into code come out, keeping the indent and where the numbering starts', () => {
  const code = [' 1  #include <iostream>', ' 2', ' 3  int main() {', ' 4      return 0;', ' 5  }'].join('\n');
  assert.deepEqual(stripLineNumbers(code), { text: '#include <iostream>\n\nint main() {\n    return 0;\n}', start: 1 });
  assert.deepEqual(stripLineNumbers('10. a = 1\n11. if a:\n12.     b()'), { text: 'a = 1\nif a:\n    b()', start: 10 });
  assert.deepEqual(stripLineNumbers('1\tx\n2\t\ty\n3\tz'), { text: 'x\n\ty\nz', start: 1 });
});

test('code that is not numbered line by line is left as it is', () => {
  for (const code of ['x = 1\ny = 2\nz = 3', '1 + 2\n3 + 4\n5 + 6', '1 a\n2 b', '1\n2\n3', '1 a\n3 b\n4 c', 'int a = 1;\n2 b\n3 c'])
    assert.deepEqual(stripLineNumbers(code), { text: code, start: 1 }, code);
});
