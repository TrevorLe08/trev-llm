import { Router } from 'express';
import { z } from 'zod';
import { RANGES, usageReport, type Range } from '../core/usage.ts';

export const usage = Router();

// The Usage page: tokens per model, kind and time since the start of ?range (today, 24h, 7d, 30d, all); ?page of the
// latest calls, from 0; ?q and ?kind, ?provider, ?model tags narrow it (core/usage.ts UsageFilter).
usage.get('/', (req, res) => {
  const range = z.enum(Object.keys(RANGES) as [Range, ...Range[]]).catch('today').parse(req.query.range);
  const page = z.coerce.number().int().min(0).max(100_000).catch(0).parse(req.query.page);
  // repeated (?model=a&model=b) or once; '!a' leaves a out
  const tags = z.union([z.string(), z.array(z.string())]).transform((v) => [v].flat().slice(0, 200)).catch([]);
  const q = z.string().max(200).catch('').parse(req.query.q);
  res.json(usageReport(range, new Date(), page, { q, kind: tags.parse(req.query.kind ?? []), provider: tags.parse(req.query.provider ?? []), model: tags.parse(req.query.model ?? []) }));
});
