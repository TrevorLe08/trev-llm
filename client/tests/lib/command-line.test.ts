import assert from 'node:assert/strict';
import { test } from 'node:test';
import { joinCommand, nameFrom, splitCommand } from '../../src/lib/command-line.ts';

test('a pasted command line splits into program and arguments; quotes hold spaces, backslashes stay', () => {
  assert.deepEqual(splitCommand('  uvx   arxiv-mcp-server '), ['uvx', 'arxiv-mcp-server']);
  assert.deepEqual(splitCommand('npx -y @modelcontextprotocol/server-filesystem "C:\\My Files\\Study"'), ['npx', '-y', '@modelcontextprotocol/server-filesystem', 'C:\\My Files\\Study']);
  assert.deepEqual(splitCommand(`node srv.js --name 'a "b"' ""`), ['node', 'srv.js', '--name', 'a "b"', '']);
  assert.deepEqual(splitCommand(''), []);
});

test('joined back, every argument comes out as it went in', () => {
  for (const parts of [['uvx', 'arxiv-mcp-server'], ['npx', '-y', 'pkg', 'C:\\My Files\\Study'], ['node', 'a "b"', ''], ['x', "it's"]]) {
    assert.deepEqual(splitCommand(joinCommand(parts)), parts, joinCommand(parts));
  }
  assert.equal(joinCommand(['npx', '-y', 'C:\\My Files']), 'npx -y "C:\\My Files"');
});

test('a server with no name is named after its package or host', () => {
  assert.equal(nameFrom(['npx', '-y', '@modelcontextprotocol/server-filesystem@1.2', 'C:\\Study']), 'server-filesystem');
  assert.equal(nameFrom(['uvx', 'arxiv-mcp-server']), 'arxiv-mcp-server');
  assert.equal(nameFrom(['node', 'C:\\srv\\index.js']), 'node');
  assert.equal(nameFrom([], 'https://www.mcp.example.com/mcp'), 'mcp.example.com');
  assert.equal(nameFrom([], 'not a url'), '');
});
