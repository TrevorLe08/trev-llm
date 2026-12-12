import type { Response } from 'express';

// A reply being generated runs on its own: closing or reloading the page only drops a viewer, Stop aborts it.
// Everything it has sent is kept so a viewer that (re)connects can replay it and follow along.
export const MAX_EVENTS = 4000;
export const MAX_EVENT_BYTES = 4 * 1024 * 1024;

export interface Job {
  id: string; // assistant message id
  conversationId: string;
  ac: AbortController;
  events: string[];
  eventBytes: number;
  viewers: Set<Response>;
  inbox: string[]; // an agent run: what the user said while it works, taken in at its next step
  inboxListeners: Set<() => void>;
}

const jobs = new Map<string, Job>();

export function startJob(id: string, conversationId: string): Job {
  const job: Job = { id, conversationId, ac: new AbortController(), events: [], eventBytes: 0, viewers: new Set(), inbox: [], inboxListeners: new Set() };
  jobs.set(id, job);
  return job;
}

export function addInbox(job: Job, text: string) {
  job.inbox.push(text);
  for (const fn of [...job.inboxListeners]) fn();
}

export const getJob = (id: string) => jobs.get(id);
export const activeJob = (conversationId: string) => [...jobs.values()].find((j) => j.conversationId === conversationId);
export const listJobs = () => [...jobs.values()];

function safeWrite(job: Job, r: Response, chunk: string): boolean {
  if (r.writableEnded || r.destroyed) {
    job.viewers.delete(r);
    return false;
  }
  try {
    r.write(chunk);
    return true;
  } catch {
    job.viewers.delete(r);
    return false;
  }
}

export function watch(job: Job, res: Response) {
  try {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  } catch {
    return;
  }
  for (const e of job.events) {
    if (!safeWrite(job, res, e)) return;
  }
  if (res.writableEnded || res.destroyed) return;
  job.viewers.add(res);
  const drop = () => job.viewers.delete(res);
  res.on('close', drop);
  res.on('error', drop);
}

export function emit(job: Job, event: string, data: unknown) {
  // id = when it happened, so a viewer replaying after a reload keeps the real timings
  const e = `id: ${Date.now()}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  job.events.push(e);
  job.eventBytes += e.length;
  while ((job.events.length > MAX_EVENTS || job.eventBytes > MAX_EVENT_BYTES) && job.events.length > 2) {
    const dropped = job.events.splice(1, 1)[0];
    job.eventBytes -= dropped.length;
  }
  for (const r of [...job.viewers]) safeWrite(job, r, e);
}

// Unregisters first, so the final `done` view no longer reports this job as active.
export function endJob(job: Job, done: () => unknown) {
  jobs.delete(job.id);
  try {
    emit(job, 'done', done());
  } finally {
    for (const r of job.viewers) {
      try {
        if (!r.writableEnded && !r.destroyed) r.end();
      } catch {
        // ignore broken sockets during cleanup
      }
    }
    job.viewers.clear();
  }
}
