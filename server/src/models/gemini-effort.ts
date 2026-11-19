import type { Effort } from './providers.ts';

// The effort levels of Gemini models (Google SDK type). Google's model list only says whether a model thinks, not which
// levels it takes, so they are kept here by hand: every thinking Gemini model takes low to high, and a model that takes
// more is listed by its exact id. Add new models here when they come out (Gemini 3 answers XHIGH with a 400).
const BASE: Effort[] = ['low', 'medium', 'high'];
const MORE: Record<string, Effort[]> = {
  'gemini-4-hydrogen': [...BASE, 'xhigh'], // tried: XHIGH thinks longer than HIGH
  'gemini-4-neon': [...BASE, 'xhigh'],
};

export const geminiEffort = (id: string): Effort[] => MORE[id] ?? BASE;
