import { Router } from 'express';
import { z } from 'zod';
import { RANGES, usageReport, type Range } from '../core/usage.ts';

export const usage = Router();

// The Usage page: tokens per model, kind and time since the start of ?range (today, 24h, 7d, 30d, all); ?page of the
// latest calls, from 0.
usage.get('/', (req, res) => {
  const range = z.enum(Object.keys(RANGES) as [Range, ...Range[]]).catch('today').parse(req.query.range);
  const page = z.coerce.number().int().min(0).max(100_000).catch(0).parse(req.query.page);
  res.json(usageReport(range, new Date(), page));
});
