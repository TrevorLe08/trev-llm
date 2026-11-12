import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { HttpError } from '../core/http.ts';

// ffmpeg, found on PATH (or named by FFMPEG_PATH): without it a video cannot be made.
const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';

// A video's slides (pictures the browser took of them) and their narration clips made into one MP4, each picture shown
// as long as its clip: encoded, not played, so a 5-minute video takes seconds.
export async function slidesVideo(frames: Uint8Array[], clips: string[], ms: number[], signal?: AbortSignal): Promise<Buffer> {
  const dir = mkdtempSync(path.join(tmpdir(), 'trev-video-'));
  try {
    frames.forEach((f, i) => writeFileSync(path.join(dir, `${i}.jpg`), f));
    // ffmpeg's concat list: each picture with its duration, the last named again (else its duration is dropped)
    const quote = (p: string) => `'${p.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`;
    writeFileSync(path.join(dir, 'images.txt'), `${frames.map((_, i) => `file '${i}.jpg'\nduration ${(ms[i] / 1000).toFixed(3)}`).join('\n')}\nfile '${frames.length - 1}.jpg'\n`);
    writeFileSync(path.join(dir, 'audio.txt'), clips.map((c) => `file ${quote(c)}`).join('\n'));
    // prettier-ignore
    const args = ['-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', 'images.txt', '-f', 'concat', '-safe', '0', '-i', 'audio.txt',
      '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2,format=yuv420p', '-r', '15', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage',
      // cut at the narration's end: -shortest alone lets a still picture run on for seconds after the voice stops
      '-c:a', 'aac', '-b:a', '160k', '-t', (ms.reduce((a, b) => a + b, 0) / 1000).toFixed(3), '-shortest', '-movflags', '+faststart', 'out.mp4'];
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
