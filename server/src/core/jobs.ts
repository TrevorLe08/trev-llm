import type { Response } from 'express';

// A reply being generated runs on its own: closing or reloading the page only drops a viewer, Stop aborts it.
// Everything it has sent is kept so a viewer that (re)connects can replay it and follow along.
export interface Job {
  id: string; // assistant message id
  conversationId: string;
  ac: AbortController;
  events: string[];
  viewers: Set<Response>;
  inbox: string[]; // an agent run: what the user said while it works, taken in at its next step
}

const jobs = new Map<string, Job>();

export function startJob(id: string, conversationId: string): Job {
  const job: Job = { id, conversationId, ac: new AbortController(), events: [], viewers: new Set(), inbox: [] };
  jobs.set(id, job);
  return job;
}

export const getJob = (id: string) => jobs.get(id);
export const activeJob = (conversationId: string) => [...jobs.values()].find((j) => j.conversationId === conversationId);

export function watch(job: Job, res: Response) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  for (const e of job.events) res.write(e);
  job.viewers.add(res);
  res.on('close', () => job.viewers.delete(res));
}

export function emit(job: Job, event: string, data: unknown) {
  // id = when it happened, so a viewer replaying after a reload keeps the real timings
  const e = `id: ${Date.now()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  job.events.push(e);
  for (const r of job.viewers) r.write(e);
}

// Unregisters first, so the final `done` view no longer reports this job as active.
export function endJob(job: Job, done: () => unknown) {
  jobs.delete(job.id);
  emit(job, 'done', done());
  for (const r of job.viewers) r.end();
  job.viewers.clear();
}
