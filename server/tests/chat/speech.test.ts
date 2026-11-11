import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const dataDir = mkdtempSync(path.join(tmpdir(), 'webgenai-test-'));
process.env.DATA_DIR = dataDir;
const { db } = await import('../../src/core/db.ts');
const { defaultVoices, joinSounds, soundMs, soundType, voicesFor } = await import('../../src/chat/speech.ts');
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
