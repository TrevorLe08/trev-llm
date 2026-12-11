import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { defaultVoices, joinSounds, soundMs, soundType, speak, speechMarks, voiceModels, voicesFor } = await import('../../src/chat/speech.ts');
const { choiceProvider, fadePcm, pcmWav } = await import('../../src/models/endpoint.ts');
after(() => {
  db.close();
  rmSync(dataDir, { recursive: true, force: true });
});

// A WAV of `ms` of silence: 24 kHz, 16-bit, mono (48,000 bytes a second), as Gemini's voices send.
export function wav(ms: number) {
  const data = Buffer.alloc(48 * ms);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20); // PCM
  h.writeUInt16LE(1, 22); // mono
  h.writeUInt32LE(24000, 24);
  h.writeUInt32LE(48000, 28); // byte rate
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}
// `frames` MP3 frames as Edge's voices send: MPEG-2 layer III, 24 kHz, 48 kbps, 144 bytes and 24 ms each; with an ID3 tag.
export function mp3(frames: number) {
  const frame = Buffer.alloc(144);
  frame.set([0xff, 0xf3, 0x64, 0xc4]);
  const id3 = Buffer.from([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 5, 1, 2, 3, 4, 5]); // a 5-byte tag body
  return Buffer.concat([id3, ...Array.from({ length: frames }, () => frame)]);
}

test('a sound is known by its bytes, and its length is measured: WAV from its header, MP3 by its frames', () => {
  assert.equal(soundType(wav(10)), 'audio/wav');
  assert.equal(soundType(mp3(1)), 'audio/mpeg');
  assert.equal(soundType(Buffer.from('{"error":"quota"}')), null);
  assert.equal(soundMs(wav(1250), 'audio/wav'), 1250);
  assert.equal(soundMs(mp3(10), 'audio/mpeg'), 240);
  assert.equal(soundMs(Buffer.concat([mp3(5), Buffer.from('junk'), mp3(5).subarray(15)]), 'audio/mpeg'), 240); // junk between frames is skipped
});

test('sounds join into one file: MP3 frames without their tags, WAV samples under one header', () => {
  const m = joinSounds([mp3(3), mp3(2)], 'audio/mpeg');
  assert.equal(m.length, 5 * 144);
  assert.equal(soundMs(m, 'audio/mpeg'), 120);
  const w = joinSounds([wav(100), wav(300)], 'audio/wav');
  assert.equal(soundMs(w, 'audio/wav'), 400);
  assert.equal(Buffer.from(w).readUInt32LE(4), w.length - 8); // the RIFF size is right
});

test("Gemini's PCM is faded in and out (no click as a clip ends), an odd last byte dropped", () => {
  const pcm = Buffer.alloc(24000 * 2 + 1); // 1 s at 24 kHz, a stray half sample at the end
  for (let i = 0; i < 24000; i++) pcm.writeInt16LE(20000, i * 2); // loud to the very last sample
  const out = fadePcm(pcm, 24000);
  assert.equal(out.length, 48000);
  assert.equal(out.readInt16LE(0), 0);
  assert.equal(out.readInt16LE(out.length - 2), 0);
  assert.ok(Math.abs(out.readInt16LE(out.length - 4)) < 50); // the step into silence is tiny
  assert.equal(out.readInt16LE(24000), 20000); // the middle untouched
  assert.equal(pcm.readInt16LE(0), 20000); // the input untouched
  assert.equal(soundMs(pcmWav(out, 24000), 'audio/wav'), 1000);
});

test("speech marks: a clip's first and last sound and the middle of each pause, in ms", () => {
  // 200 ms silence, 1 s tone, 400 ms pause, 500 ms tone, 300 ms silence (24 kHz)
  const parts: [number, boolean][] = [[200, false], [1000, true], [400, false], [500, true], [300, false]];
  const pcm = Buffer.concat(parts.map(([ms, on]) => {
    const b = Buffer.alloc(48 * ms);
    if (on) for (let i = 0; i < b.length / 2; i++) b.writeInt16LE(Math.round(8000 * Math.sin(i / 5)), i * 2);
    return b;
  }));
  const m = speechMarks(pcmWav(pcm, 24000))!;
  assert.ok(Math.abs(m.start - 200) <= 20 && Math.abs(m.end - 2100) <= 20, JSON.stringify(m));
  assert.equal(m.pauses.length, 1);
  assert.ok(Math.abs(m.pauses[0] - 1400) <= 20);
  assert.equal(speechMarks(wav(500)), null); // all silence
});

test('voices: each model its own; speakers take turns female and male in the language asked', () => {
  assert.ok(voicesFor('edge-tts').some((v) => v.id === 'vi-VN-NamMinhNeural'));
  assert.ok(voicesFor('gemini/gemini-2.5-flash-preview-tts').some((v) => v.id === 'Kore'));
  assert.ok(voicesFor('openrouter/openai/tts-1').some((v) => v.id === 'onyx'));
  assert.deepEqual(voicesFor('nvidia/fastpitch'), []);
  assert.deepEqual(defaultVoices('edge-tts', 3), ['vi-VN-HoaiMyNeural', 'vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural']); // Vietnamese voices again, not an English one
  assert.deepEqual(defaultVoices('edge-tts', 2, 'English'), ['en-US-AriaNeural', 'en-US-GuyNeural']);
  assert.deepEqual(defaultVoices('gemini/gemini-2.5-flash-preview-tts', 2), ['Kore', 'Puck']);
  assert.deepEqual(defaultVoices('nvidia/fastpitch', 2), ['', '']); // unknown voices: the model's own
});

test('HeyGen: its voices are listed with the key, and a line is read through /v3/models/audio/tts and downloaded', async () => {
  const seen: { key?: string; body?: Record<string, unknown> } = {};
  const server = http.createServer((req, res) => {
    if (req.url?.startsWith('/v3/models/audio/voices')) {
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ data: { voices: [{ voice_id: 'v-linh', name: 'Linh', gender: 'Female', language: 'Vietnamese' }, { voice_id: 'v-tom', name: 'Tom', gender: 'male', language: 'en-US' }] } }));
    }
    if (req.url === '/v3/models/audio/tts' && req.method === 'POST') {
      let raw = '';
      req.on('data', (c) => (raw += c));
      return req.on('end', () => {
        seen.key = String(req.headers['x-api-key']);
        seen.body = JSON.parse(raw);
        res.setHeader('Content-Type', 'application/json');
        res.end(JSON.stringify({ data: { audio_url: `${base}/clip.wav`, duration: 0.5 } }));
      });
    }
    if (req.url === '/clip.wav') {
      assert.equal(req.headers['x-api-key'], undefined); // the key goes to HeyGen's API only, not to the audio link
      return res.end(wav(500));
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  try {
    const choice = { providerId: 'custom', model: 'heygen-voice-1-turbo-free', custom: { api: 'heygen' as const, baseUrl: `${base}/v3/`, apiKey: 'hg-key' } };
    assert.deepEqual(await voiceModels(choiceProvider(choice), choice), ['heygen-voice-1-turbo-free', 'heygen-voice-1-turbo', 'heygen-voice-1']);
    assert.deepEqual(voicesFor('heygen-voice-1-turbo-free'), [
      { id: 'v-linh', name: 'Linh', gender: 'female', lang: 'vi' },
      { id: 'v-tom', name: 'Tom', gender: 'male', lang: 'en' },
    ]);
    assert.deepEqual(defaultVoices('heygen-voice-1-turbo-free', 2, 'English'), ['v-tom', 'v-tom']); // the only English voice, read again
    const s = await speak(choice, 'v-linh', 'Xin chào');
    assert.equal(seen.key, 'hg-key');
    assert.deepEqual(seen.body, { model: 'heygen-voice-1-turbo-free', voice_id: 'v-linh', text: 'Xin chào', language: 'vi' });
    assert.deepEqual([s.mime, s.ms], ['audio/wav', 500]);
  } finally {
    server.close();
  }
});
