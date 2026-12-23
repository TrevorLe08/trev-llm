import type { SdFile, SdModel } from '@/types.ts';

// The files a stable-diffusion.cpp model may be made of, in the words its files are known by.
export const SD_FILES: Record<SdFile, string> = {
  'diffusion-model': 'Model',
  model: 'All-in-one checkpoint',
  llm: 'Text encoder (Qwen, Gemma…)',
  t5xxl: 'Text encoder (T5, UMT5)',
  clip_l: 'Text encoder (CLIP-L)',
  clip_g: 'Text encoder (CLIP-G)',
  vae: 'VAE',
  llm_vision: 'Vision part of the encoder (mmproj)',
  'high-noise-diffusion-model': 'High-noise model (Wan 2.2 14B)',
  'audio-vae': 'Audio VAE',
  'embeddings-connectors': 'Embeddings connectors',
};

type Sampling = Pick<SdModel, 'steps' | 'cfg'> & Partial<Pick<SdModel, 'kind' | 'sampler' | 'scheduler' | 'sigmas' | 'fps'>>;
// How well-known models want to be sampled (their pages and stable-diffusion.cpp's docs, Dec 2026), by file name;
// the first that fits. Only a start: everything can be changed.
const KNOWN: [RegExp, Sampling][] = [
  [/fastwan/i, { kind: 'video', steps: 3, cfg: 1, sampler: 'lcm', sigmas: [1, 0.757, 0.522, 0], fps: 24 }], // trained at 1280x704, 24 fps (its model card)
  [/wan.?2.*5b/i, { kind: 'video', steps: 20, cfg: 6, sampler: 'euler', fps: 24 }],
  [/wan.?2/i, { kind: 'video', steps: 20, cfg: 6, sampler: 'euler', fps: 16 }],
  [/minimax.?h3/i, { kind: 'video', steps: 20, cfg: 1, fps: 24 }],
  [/ltx/i, { kind: 'video', steps: 20, cfg: 6, sampler: 'euler', fps: 24 }],
  [/qwen.?image.?2\.1.*turbo/i, { steps: 8, cfg: 1, sampler: 'euler', sigmas: [1, 0.978453, 0.95418, 0.926626, 0.89508, 0.845148, 0.704534, 0.414568, 0] }],
  [/qwen.?image/i, { steps: 40, cfg: 6, sampler: 'euler' }],
  [/flux.?3.*klein.?base/i, { steps: 20, cfg: 3.5, sampler: 'euler' }],
  [/flux.?3.*klein/i, { steps: 16, cfg: 1, sampler: 'euler' }],
  [/flux.?2.*klein.?base/i, { steps: 20, cfg: 4, sampler: 'euler' }],
  [/flux.?2.*klein/i, { steps: 4, cfg: 1, sampler: 'euler' }],
  [/z.?image.?turbo/i, { steps: 8, cfg: 1, sampler: 'euler' }],
  [/z.?image/i, { steps: 20, cfg: 5, sampler: 'euler' }],
];

const fileName = (p: string) => p.split(/[\\/]/).at(-1)!;
const QUANT = /[-_.](I?Q\d\w*|BF16|FP?(?:4|8|16|32)|INT[48])$/i;
const stem = (p: string) => fileName(p).replace(/\.(gguf|safetensors|sft|ckpt)$/i, '');
// "D:\\m\\flux-3-image-klein-Q4_K_M.gguf" → "Q4_K_M"; '' when its name does not say.
export const quantOf = (m: SdModel) => QUANT.exec(stem(m.files['diffusion-model'] || m.files.model || ''))?.[1].toUpperCase() ?? '';
export const withoutQuant = (name: string) => name.replace(QUANT, '');

// A model after its main file is picked: named after it when it has no name yet, sampled as that model is known to want.
export function withMainFile(m: SdModel, key: SdFile, path: string): SdModel {
  const known = KNOWN.find(([re]) => re.test(fileName(path)))?.[1];
  return {
    ...m,
    ...(known && { sampler: '', scheduler: '', sigmas: [], ...known, kind: known.kind ?? 'image' }),
    name: m.name || withoutQuant(stem(path)),
    files: { ...m.files, [key]: path },
  };
}

// "1, 0.75, 0" → [1, 0.75, 0]; null when a part is no number.
export function parseSigmas(text: string): number[] | null {
  const out = text.split(/[\s,]+/).filter(Boolean).map(Number);
  return out.every((n) => Number.isFinite(n) && n >= 0) ? out : null;
}
