import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';

export type TesseractDetection =
  | { engine: 'native'; bin: string; version: string; langs: string[]; customPath: string | null }
  | { engine: 'wasm'; bin: null; version: null; langs: string[]; customPath: string | null };

export function isTesseractName(bin: string): boolean {
  if (bin === 'tesseract') return true;
  return /^tesseract(?:\.exe)?$/i.test(path.basename(bin));
}

/**
 * Parses Tesseract TSV output (`level 5` word rows) into paragraph-grouped text and mean confidence (0–100).
 */
export function parseTsv(tsv: string): { text: string; confidence: number } {
  if (!tsv || !tsv.trim()) return { text: '', confidence: 0 };
  const lines = tsv.split(/\r?\n/);
  const blocks = new Map<string, Map<string, string[]>>();
  let confSum = 0;
  let confCount = 0;

  for (const raw of lines) {
    if (!raw) continue;
    const cols = raw.split('\t');
    if (cols.length < 12) continue;
    if (cols[0] !== '5') continue;
    const word = cols.slice(11).join('\t').trim();
    if (!word) continue;
    const conf = Number(cols[10]);
    if (Number.isFinite(conf) && conf >= 0) {
      confSum += conf;
      confCount++;
    }
    const parKey = `${cols[1]}:${cols[2]}:${cols[3]}`;
    const lineKey = cols[4];
    let par = blocks.get(parKey);
    if (!par) {
      par = new Map<string, string[]>();
      blocks.set(parKey, par);
    }
    let words = par.get(lineKey);
    if (!words) {
      words = [];
      par.set(lineKey, words);
    }
    words.push(word);
  }

  const text = [...blocks.values()]
    .map((par) => [...par.values()].map((words) => words.join(' ')).join('\n'))
    .filter(Boolean)
    .join('\n\n')
    .trim();

  if (!text) return { text: '', confidence: 0 };
  return {
    text,
    confidence: confCount > 0 ? Math.round((confSum / confCount) * 100) / 100 : 0,
  };
}

/** Probes a candidate binary path or command using `execFileSync` (never a shell). */
export function probeTesseract(bin: string): { bin: string; version: string; langs: string[] } | null {
  const trimmed = bin.trim();
  if (!trimmed || !isTesseractName(trimmed)) return null;
  if (trimmed !== 'tesseract' && (!path.isAbsolute(trimmed) || !existsSync(trimmed))) return null;
  try {
    const out = execFileSync(trimmed, ['--version'], {
      timeout: 3000,
      windowsHide: true,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const m = /tesseract\s+v?([\d.]+)/i.exec(out);
    if (!m) return null;
    let langs: string[] = [];
    try {
      const list = execFileSync(trimmed, ['--list-langs'], {
        timeout: 3000,
        windowsHide: true,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      langs = list
        .split(/\r?\n/)
        .slice(1)
        .map((s) => s.trim())
        .filter(Boolean);
    } catch {
      langs = [];
    }
    return { bin: trimmed, version: m[1], langs };
  } catch {
    return null;
  }
}

let cachedProbe: { key: string; at: number; result: TesseractDetection } | null = null;

export function clearTesseractCache(): void {
  cachedProbe = null;
}

/** Detects a native Tesseract binary (unless `OCR_ENGINE=wasm`), falling back to built-in WASM. */
export function detectTesseract(customPath: string | null = null): TesseractDetection {
  if (process.env.OCR_ENGINE === 'wasm') {
    return { engine: 'wasm', bin: null, version: null, langs: ['vie'], customPath };
  }
  const envPath = process.env.TESSERACT_PATH?.trim() || null;
  const cacheKey = `${envPath ?? ''}\n${customPath ?? ''}`;
  if (cachedProbe && cachedProbe.key === cacheKey && Date.now() - cachedProbe.at < 30_000) {
    return cachedProbe.result;
  }

  const candidates = [
    envPath,
    customPath?.trim() || null,
    ...(process.platform === 'win32'
      ? [
          'C:\\Program Files\\Tesseract-OCR\\tesseract.exe',
          'C:\\Program Files (x86)\\Tesseract-OCR\\tesseract.exe',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Tesseract-OCR', 'tesseract.exe') : null,
        ]
      : []),
    'tesseract',
  ].filter((x): x is string => !!x);

  let result: TesseractDetection = { engine: 'wasm', bin: null, version: null, langs: ['vie'], customPath };
  for (const c of candidates) {
    const probed = probeTesseract(c);
    if (probed) {
      result = { engine: 'native', ...probed, customPath };
      break;
    }
  }
  cachedProbe = { key: cacheKey, at: Date.now(), result };
  return result;
}

/** Unpacks `vie.traineddata.gz` from `@tesseract.js-data/vie` into `DATA_DIR/tessdata` for native Tesseract. */
export function ensureNativeTessdata(langPath: string, dataDir: string): string {
  const dir = path.join(dataDir, 'tessdata');
  const dest = path.join(dir, 'vie.traineddata');
  if (existsSync(dest)) return dir;
  mkdirSync(dir, { recursive: true });
  const gz = path.join(langPath, 'vie.traineddata.gz');
  const raw = gunzipSync(readFileSync(gz));
  const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(tmp, raw);
  renameSync(tmp, dest);
  return dir;
}

/** Runs native Tesseract over stdin/stdout TSV without invoking a shell. */
export function recognizeNative(
  bin: string,
  png: Buffer,
  opts: { tessdataDir?: string | null; timeoutMs: number },
): Promise<{ text: string; confidence: number }> {
  return new Promise((resolve, reject) => {
    const args = [
      'stdin',
      'stdout',
      '-l',
      'vie',
      '--oem',
      '1',
      '--psm',
      '3',
      ...(opts.tessdataDir ? ['--tessdata-dir', opts.tessdataDir] : []),
      'tsv',
    ];
    const child = spawn(bin, args, {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: { ...process.env, OMP_THREAD_LIMIT: '1' },
    });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(() => reject(new Error(`Native Tesseract timed out after ${Math.round(opts.timeoutMs / 1000)}s`)));
    }, opts.timeoutMs);

    child.stdout.on('data', (d: Buffer) => out.push(d));
    child.stderr.on('data', (d: Buffer) => err.push(d));
    child.on('error', (e) => finish(() => reject(e)));
    child.on('close', (code) => {
      if (code === 0) {
        finish(() => resolve(parseTsv(Buffer.concat(out).toString('utf8'))));
      } else {
        const msg = Buffer.concat(err).toString('utf8').trim() || `exit code ${code}`;
        finish(() => reject(new Error(`Native Tesseract failed: ${msg}`)));
      }
    });
    child.stdin.on('error', () => undefined);
    child.stdin.end(png);
  });
}
