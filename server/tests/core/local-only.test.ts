import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, test } from 'node:test';
import express from 'express';
import { localOnly } from '../../src/core/http.ts';

// The guard index.ts puts in front of every route: only this computer's pages, by Host and by Origin.
const app = express().use(localOnly).get('/api/x', (_req, res) => void res.json({ ok: true }));
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = (server.address() as AddressInfo).port;
after(() => server.close());

// node:http, not fetch: fetch will not send a Host of our choosing
const get = (headers: Record<string, string>) =>
  new Promise<{ status: number; headers: http.IncomingHttpHeaders }>((done, fail) =>
    http.get({ host: '127.0.0.1', port, path: '/api/x', headers }, (r) => (r.resume(), done({ status: r.statusCode!, headers: r.headers }))).on('error', fail),
  );

test('a page of this computer gets through, with the headers that keep it from being framed or sniffed', async () => {
  for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`, 'LOCALHOST']) {
    const r = await get({ host });
    assert.equal(r.status, 200, host);
    assert.equal(r.headers['x-content-type-options'], 'nosniff');
    assert.equal(r.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(r.headers['referrer-policy'], 'no-referrer');
  }
  assert.equal((await get({ host: `localhost:${port}`, origin: 'http://localhost:5173' })).status, 200); // the dev page (Vite)
});

test('DNS rebinding (a site name pointed at 127.0.0.1) and other sites posting here are refused', async () => {
  for (const host of ['evil.example', `evil.example:${port}`, 'localhost.evil.example', '127.0.0.1.nip.io', `127.0.0.2:${port}`])
    assert.equal((await get({ host })).status, 403, `Host ${host}`);
  for (const origin of ['https://evil.example', 'http://localhost.evil.example', 'http://127.0.0.1.nip.io:8080', 'null', 'file://'])
    assert.equal((await get({ host: `localhost:${port}`, origin })).status, 403, `Origin ${origin}`);
});
