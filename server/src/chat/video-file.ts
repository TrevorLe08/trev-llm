import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HttpError } from '../core/http.ts';

// ffmpeg, found on PATH (or named by FFMPEG_PATH): without it a video cannot be made.
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

// The last scene (client HtmlSlide.tsx: VideoOutro): its frames per second and length, as the headless browser steps
// through it (video-render.ts), and how long the last slide fades into it.
export const OUTRO = { fps: 25, seconds: 4, fade: 0.5 };
// how long one slide fades into the next, ending as the next one's narration starts (shorter between very short clips)
export const CROSSFADE = 0.4;

// A short bell-like chime for the last scene, made here as a 16-bit mono WAV (no sound file to ship): notes timed to its
// animation, from the start of the fade. A rising arpeggio as the logo lands, a sparkle as the letters rise, a chord
// as the line opens; it dies away by the end.
export function chime(seconds = OUTRO.seconds, rate = 44100): Buffer {
  // start (s), pitch (Hz), loudness, decay (per s)
  const notes: [number, number, number, number][] = [
    [0.45, 523.25, 0.5, 4], [0.57, 659.25, 0.5, 4], [0.69, 783.99, 0.5, 4], [0.81, 1046.5, 0.55, 3.5],
    [1.2, 1318.5, 0.25, 6], [1.35, 1568, 0.22, 6], [1.5, 2093, 0.18, 6],
    [1.85, 523.25, 0.35, 1.6], [1.85, 659.25, 0.3, 1.6], [1.85, 783.99, 0.3, 1.6],
  ];
  const n = Math.round(seconds * rate);
  const wav = Buffer.alloc(44 + n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / rate;
    let v = 0;
    for (const [at, f, loud, decay] of notes) {
      const u = t - at;
      if (u < 0) continue;
      const env = Math.min(1, u / 0.005) * Math.exp(-decay * u); // a 5 ms attack: no click
      v += loud * env * (Math.sin(2 * Math.PI * f * u) + 0.35 * Math.sin(4 * Math.PI * f * u) + 0.12 * Math.sin(6 * Math.PI * f * u));
    }
    const fade = Math.min(1, (seconds - t) / 0.4);
    wav.writeInt16LE(Math.round(Math.max(-1, Math.min(1, 0.28 * v * fade)) * 32767), 44 + i * 2);
  }
  wav.write('RIFF', 0);
  wav.writeUInt32LE(36 + n * 2, 4);
  wav.write('WAVEfmt ', 8);
  wav.writeUInt32LE(16, 16); // the fmt chunk's size
  wav.writeUInt16LE(1, 20); // PCM
  wav.writeUInt16LE(1, 22); // mono
  wav.writeUInt32LE(rate, 24);
  wav.writeUInt32LE(rate * 2, 28); // bytes a second
  wav.writeUInt16LE(2, 32); // bytes a sample
  wav.writeUInt16LE(16, 34); // bits a sample
  wav.write('data', 36);
  wav.writeUInt32LE(n * 2, 40);
  return wav;
}

// A video's slides (pictures the browser took of them) and their narration clips made into one MP4, each picture shown
// as long as its clip and fading into the next (CROSSFADE): encoded, not played, so a 5-minute video takes seconds. With
// the last scene's frames, the last slide fades into it and the chime plays over it.
export async function slidesVideo(frames: Uint8Array[], clips: string[], ms: number[], signal?: AbortSignal, outro?: Uint8Array[]): Promise<Buffer> {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-video-'));
  try {
    frames.forEach((f, i) => writeFileSync(path.join(dir, `${i}.jpg`), f));
    const quote = (p: string) => `'${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
    writeFileSync(path.join(dir, 'audio.txt'), clips.map((c) => `file ${quote(c)}`).join('\n'));
    const { fps, seconds, fade } = OUTRO;
    const talk = ms.reduce((a, b) => a + b, 0) / 1000;
    const join = Math.max(0, talk - fade); // where the last slide starts fading into the last scene
    const end = outro?.length ? join + seconds : talk;
    const fit = 'scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p';
    const sound = 'aformat=sample_fmts=fltp:sample_rates=44100:channel_layouts=stereo';
    // Each picture decoded once and repeated for its clip; slide k (after the first) runs `t` longer, fading in over the
    // end of slide k-1, so it is fully shown as its narration starts and the whole lasts exactly as long as the narration.
    const t = Math.min(CROSSFADE, ...ms.map((m) => m / 2000));
    const pics = frames.map((_, k) => `[${k}:v]${fit},loop=loop=${Math.max(1, Math.round((ms[k] / 1000 + (k ? t : 0)) * fps)) - 1}:size=1:start=0,setpts=N/${fps}/TB[p${k}]`);
    let last = 'p0';
    for (let k = 1, at = 0; k < frames.length; k++) {
      at += ms[k - 1] / 1000; // where slide k's narration starts
      pics.push(`[${last}][p${k}]xfade=transition=fade:duration=${t.toFixed(3)}:offset=${(at - t).toFixed(3)}[x${k}]`);
      last = `x${k}`;
    }
    const a = frames.length; // the narration's input, after the pictures
    let graph = `${pics.join(';')};[${last}]trim=duration=${talk},setpts=PTS-STARTPTS[s];[${a}:a]${sound},atrim=duration=${talk}[n]`;
    if (outro?.length) {
      outro.forEach((f, i) => writeFileSync(path.join(dir, `o${String(i).padStart(3, '0')}.jpg`), f));
      writeFileSync(path.join(dir, 'chime.wav'), chime());
      graph +=
        `;[${a + 1}:v]fps=${fps},${fit},setpts=PTS-STARTPTS[o];[s][o]xfade=transition=fade:duration=${fade}:offset=${join},fade=t=out:st=${end - 0.6}:d=0.6[v]` +
        `;[${a + 2}:a]${sound},adelay=${Math.round(join * 1000)}:all=1[c];[n][c]amix=inputs=2:normalize=0:duration=longest[a]`;
    } else graph = graph.replace('[s]', '[v]').replace('[n]', '[a]');
    // prettier-ignore
    const args = ['-y', '-v', 'error', ...frames.flatMap((_, k) => ['-i', `${k}.jpg`]), '-f', 'concat', '-safe', '0', '-i', 'audio.txt',
      ...(outro?.length ? ['-framerate', String(fps), '-i', 'o%03d.jpg', '-i', 'chime.wav'] : []),
      '-filter_complex', graph, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'veryfast',
      '-c:a', 'aac', '-b:a', '160k', '-t', end.toFixed(3), '-movflags', '+faststart', 'out.mp4'];
    await new Promise<void>((ok, fail) =>
      execFile(FFMPEG, args, { cwd: dir, windowsHide: true, signal, maxBuffer: 1024 * 1024 }, (err, _out, stderr) => {
        if (!err) return ok();
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return fail(new HttpError(501, 'ffmpeg is not installed (or set FFMPEG_PATH to it): it makes the video'));
        fail(new Error(`ffmpeg could not make the video: ${String(stderr).trim().split('\n').slice(-3).join(' ') || err.message}`));
      }),
    );
    return readFileSync(path.join(dir, 'out.mp4'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
