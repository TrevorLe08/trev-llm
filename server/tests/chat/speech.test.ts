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
const { cleanMp3, defaultVoices, joinSounds, normalizeSound, retryAfterMs, soundMs, soundType, speak, speechMarks, spokenLanguage, voiceModels, voicesFor } = await import('../../src/chat/speech.ts');
const { choiceProvider, cleanWav, fadePcm, geminiAudioToWav, pcmWav } = await import('../../src/models/endpoint.ts');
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

test('geminiAudioToWav: wraps raw PCM, strips trailing WAV metadata chunks, and preserves non-mono WAVs', () => {
  const rawPcm = Buffer.alloc(24000 * 2);
  for (let i = 0; i < 24000; i++) rawPcm.writeInt16LE(15000, i * 2);
  const fromPcm = geminiAudioToWav(rawPcm, 'audio/L16;codec=pcm;rate=24000');
  assert.equal(soundType(fromPcm), 'audio/wav');
  assert.equal(soundMs(fromPcm, 'audio/wav'), 1000);
  assert.equal(Buffer.from(fromPcm).readInt16LE(44), 0);
  assert.equal(Buffer.from(fromPcm).readInt16LE(fromPcm.length - 2), 0);

  // 16 kHz mono WAV (0.5 s = 16,000 bytes) with a loud trailing LIST + c2pa metadata chunk (odd-sized LIST to test RIFF padding)
  const pcm16k = Buffer.alloc(16000);
  for (let i = 0; i < 8000; i++) pcm16k.writeInt16LE(12000, i * 2);
  const baseWav = Buffer.from(pcmWav(pcm16k, 16000));
  const listChunk = Buffer.concat([Buffer.from('LIST'), Buffer.from([5, 0, 0, 0]), Buffer.from('abcde'), Buffer.from([0])]);
  const c2paChunk = Buffer.concat([Buffer.from('c2pa'), Buffer.from([16, 0, 0, 0]), Buffer.alloc(16, 0x7f)]);
  const fullWav = Buffer.concat([baseWav, listChunk, c2paChunk]);
  fullWav.writeUInt32LE(fullWav.length - 8, 4);

  const normalized = Buffer.from(geminiAudioToWav(fullWav, 'audio/wav'));
  assert.equal(soundType(normalized), 'audio/wav');
  assert.equal(normalized.readUInt32LE(24), 16000); // sample rate read from fmt , not defaulted to 24000
  assert.equal(soundMs(normalized, 'audio/wav'), 500);
  assert.equal(normalized.length, 44 + 16000);
  assert.equal(normalized.readInt16LE(44), 0); // real audio faded in
  assert.equal(normalized.readInt16LE(normalized.length - 2), 0); // real audio faded out
  assert.equal(normalized.readInt16LE(44 + 8000), 12000); // middle intact

  // Stereo 16-bit PCM WAV (2 channels) keeps stereo channel count and sample rate while stripping trailing chunks and fading both channels
  const stereoPcm = Buffer.alloc(24000 * 4);
  for (let i = 0; i < 24000; i++) {
    stereoPcm.writeInt16LE(10000, i * 4);
    stereoPcm.writeInt16LE(-10000, i * 4 + 2);
  }
  const stereo = Buffer.concat([Buffer.from(pcmWav(stereoPcm, 24000, 2)), c2paChunk]);
  stereo.writeUInt32LE(stereo.length - 8, 4);
  const stereoOut = Buffer.from(geminiAudioToWav(stereo, 'audio/wav'));
  assert.equal(stereoOut.readUInt16LE(22), 2);
  assert.equal(stereoOut.readUInt32LE(24), 24000);
  assert.equal(stereoOut.length, 44 + 24000 * 4);
  assert.equal(stereoOut.readInt16LE(44), 0);
  assert.equal(stereoOut.readInt16LE(46), 0);
  assert.equal(stereoOut.readInt16LE(stereoOut.length - 2), 0);
  assert.equal(stereoOut.readInt16LE(44 + 12000 * 4), 10000);
  assert.equal(stereoOut.readInt16LE(44 + 12000 * 4 + 2), -10000);

  // Non-PCM WAV (audioFormat = 3 IEEE float) is returned intact
  const floatWav = Buffer.alloc(44 + 8);
  floatWav.write('RIFF', 0);
  floatWav.writeUInt32LE(36 + 8, 4);
  floatWav.write('WAVEfmt ', 8);
  floatWav.writeUInt32LE(16, 16);
  floatWav.writeUInt16LE(3, 20);
  floatWav.writeUInt16LE(2, 22);
  floatWav.writeUInt32LE(24000, 24);
  floatWav.writeUInt32LE(24000 * 8, 28);
  floatWav.writeUInt16LE(8, 32);
  floatWav.writeUInt16LE(32, 34);
  floatWav.write('data', 36);
  floatWav.writeUInt32LE(8, 40);
  assert.deepEqual(Buffer.from(geminiAudioToWav(floatWav, 'audio/wav')), floatWav);
});

test('cleanWav, cleanMp3, and normalizeSound strip metadata chunks, unwrap nested WAVs, and accept raw PCM', () => {
  // Double-wrapped WAV carrying a trailing c2pa chunk inside the inner WAV
  const innerPcm = Buffer.alloc(24000 * 2);
  for (let i = 0; i < 24000; i++) innerPcm.writeInt16LE(9000, i * 2);
  const innerWav = Buffer.from(pcmWav(innerPcm, 24000));
  const c2pa = Buffer.concat([Buffer.from('c2pa'), Buffer.from([16, 0, 0, 0]), Buffer.alloc(16, 0x7f)]);
  const innerWithJunk = Buffer.concat([innerWav, c2pa]);
  innerWithJunk.writeUInt32LE(innerWithJunk.length - 8, 4);
  const doubleWrapped = Buffer.from(pcmWav(innerWithJunk, 24000));
  const unwrapped = Buffer.from(cleanWav(doubleWrapped));
  assert.equal(unwrapped.length, 44 + 24000 * 2);
  assert.equal(soundMs(unwrapped, 'audio/wav'), 1000);
  assert.equal(unwrapped.readInt16LE(44), 0);
  assert.equal(unwrapped.readInt16LE(unwrapped.length - 2), 0);
  assert.equal(unwrapped.readInt16LE(44 + 12000 * 2), 9000);

  // Raw PCM via normalizeSound
  const rawSound = normalizeSound(innerPcm, 'audio/L16;codec=pcm;rate=24000')!;
  assert.equal(rawSound.mime, 'audio/wav');
  assert.equal(rawSound.ms, 1000);
  assert.equal(Buffer.from(rawSound.bytes).readInt16LE(44), 0);
  assert.equal(Buffer.from(rawSound.bytes).readInt16LE(rawSound.bytes.length - 2), 0);

  // MP3 with leading ID3v2, truncated trailing half-frame, APEv2 footer+header, and ID3v1 TAG
  const validMp3 = mp3(4);
  const halfFrame = Buffer.from([0xff, 0xf3, 0x64, 0xc4, 1, 2, 3]);
  const apeBody = Buffer.alloc(64);
  const apeFooter = Buffer.alloc(32);
  apeFooter.write('APETAGEX', 0);
  apeFooter.writeUInt32LE(2000, 8);
  apeFooter.writeUInt32LE(32 + apeBody.length, 12); // tag size (items + footer)
  apeFooter.writeUInt32LE(0x80000000, 20); // header present flag
  const apeHeader = Buffer.alloc(32);
  apeHeader.write('APETAGEX', 0);
  const id3v1 = Buffer.alloc(128);
  id3v1.write('TAG', 0);
  const dirtyMp3 = Buffer.concat([validMp3, halfFrame, apeHeader, apeBody, apeFooter, id3v1]);
  const cleanedMp3 = cleanMp3(dirtyMp3);
  assert.equal(cleanedMp3.length, 4 * 144);
  const mp3Sound = normalizeSound(dirtyMp3, 'audio/mpeg')!;
  assert.deepEqual([mp3Sound.mime, mp3Sound.ms], ['audio/mpeg', 96]);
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
  assert.deepEqual(defaultVoices('edge-tts', 3, 'Vietnamese'), ['vi-VN-HoaiMyNeural', 'vi-VN-NamMinhNeural', 'vi-VN-HoaiMyNeural']);
  assert.deepEqual(defaultVoices('edge-tts', 2), ['en-US-AriaNeural', 'en-US-GuyNeural']); // unspecified defaults to English
  assert.equal(spokenLanguage(undefined, 'Hôm nay ta học về hoán vị lặp.'), 'Vietnamese');
  assert.equal(spokenLanguage(undefined, 'Hôm nay ta học về hoán vị lặp.'.normalize('NFD')), 'Vietnamese');
  assert.equal(spokenLanguage(undefined, 'Today Nguyễn shows us how a linked list works, one node after the other.'), undefined);
  assert.equal(spokenLanguage(undefined, 'Le café à côté est déjà fermé.'), undefined);
  assert.equal(spokenLanguage('English', 'Hôm nay ta học về hoán vị lặp.'), 'English');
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
      const base = wav(500);
      const c2pa = Buffer.concat([Buffer.from('c2pa'), Buffer.from([16, 0, 0, 0]), Buffer.alloc(16, 0x7f)]);
      const dirty = Buffer.concat([base, c2pa]);
      dirty.writeUInt32LE(dirty.length - 8, 4);
      return res.end(dirty);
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
    assert.equal(s.bytes.length, 44 + 48 * 500);
  } finally {
    server.close();
  }
});

test('OpenAI-compatible /audio/speech cleans trailing WAV metadata chunks and wraps raw PCM', async () => {
  let mode: 'wav' | 'pcm' = 'wav';
  const server = http.createServer((req, res) => {
    if (req.url === '/v1/audio/speech' && req.method === 'POST') {
      req.resume();
      return req.on('end', () => {
        if (mode === 'wav') {
          const base = wav(500);
          const c2pa = Buffer.concat([Buffer.from('c2pa'), Buffer.from([32, 0, 0, 0]), Buffer.alloc(32, 0x7f)]);
          const dirty = Buffer.concat([base, c2pa]);
          dirty.writeUInt32LE(dirty.length - 8, 4);
          res.setHeader('Content-Type', 'audio/wav');
          return res.end(dirty);
        }
        const pcm = Buffer.alloc(48 * 250);
        for (let i = 0; i < pcm.length / 2; i++) pcm.writeInt16LE(10000, i * 2);
        res.setHeader('Content-Type', 'audio/pcm;rate=24000');
        return res.end(pcm);
      });
    }
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  try {
    const choice = { providerId: 'custom', model: 'gemini/gemini-3.8-flash-lite-tts', custom: { api: 'openai' as const, baseUrl: base, apiKey: 'sk-test' } };
    const w = await speak(choice, 'Kore', 'Xin chào');
    assert.deepEqual([w.mime, w.ms], ['audio/wav', 500]);
    assert.equal(w.bytes.length, 44 + 48 * 500);

    mode = 'pcm';
    const p = await speak(choice, 'Kore', 'Xin chào');
    assert.deepEqual([p.mime, p.ms], ['audio/wav', 250]);
    assert.equal(Buffer.from(p.bytes).readInt16LE(44), 0);
    assert.equal(Buffer.from(p.bytes).readInt16LE(p.bytes.length - 2), 0);
  } finally {
    server.close();
  }
});

test('a rate-limited Gemini voice waits as long as Google says, else the usual schedule', () => {
  assert.equal(retryAfterMs(new Error('429 RESOURCE_EXHAUSTED. Please retry in 37.2s.'), 0), 38_200);
  assert.equal(retryAfterMs(new Error('{"error":{"details":[{"retryDelay": "12s"}]}}'), 2), 13_000);
  assert.equal(retryAfterMs(new Error('Please retry in 900s'), 0), 120_000); // capped
  assert.equal(retryAfterMs(new Error('quota exceeded'), 1), Number(process.env.SPEECH_RETRY_MS ?? 15_000) * 2);
});
