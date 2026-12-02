import { commandOf, readBackground, untilOf, watchBackground } from './background.ts';

// A run parked on a background command (command_wait, agent/tools.ts): its reply ended, and it goes on by itself when
// the command ends, prints `until`, or the time is up, with that news as the next message (generate.ts gives `resume`).
// A message or reply of the user's in that chat cancels it (generate.ts), as does the chat's Cancel wait. In memory
// only: a restart ends the background commands too.
export const WAIT_LEAD = '[Background update]'; // the start of the message a parked run goes on with (the chat shows it as a note)
const MAX_MINUTES = 24 * 60;

interface Wait {
  reply: string; // the reply that parked the run
  job: string;
  command: string;
  until: string;
  since: number;
  deadline: number;
  cancel: () => void;
}
const waits = new Map<string, Wait>(); // by conversation

export const waitOf = (conversationId: string) => {
  const w = waits.get(conversationId);
  return w ? { reply: w.reply, job: w.job, command: w.command, until: w.until, since: w.since, deadline: w.deadline } : null;
};

export function cancelWait(conversationId: string) {
  waits.get(conversationId)?.cancel();
  waits.delete(conversationId);
}

// The most command_wait waits, in minutes: 60 unless it says, at most a day.
export const waitMinutes = (a: Record<string, unknown>) => Math.min(MAX_MINUTES, Math.max(1, Math.round(Number(a.minutes) || 60)));

// `resume(text)`: goes on with the run, the text as the user's message. Throws when the command is not running.
export function parkRun(conversationId: string, reply: string, dirs: string[], a: Record<string, unknown>, resume: (text: string) => void) {
  cancelWait(conversationId);
  const until = untilOf(a.until);
  const minutes = waitMinutes(a);
  const job = String(a.id ?? '').trim();
  const wait: Wait = { reply, job, command: commandOf(dirs, job), until: until?.source ?? '', since: Date.now(), deadline: Date.now() + minutes * 60_000, cancel: () => {} };
  wait.cancel = watchBackground(dirs, job, until, minutes * 60_000, (why) => {
    if (waits.get(conversationId) !== wait) return; // cancelled, or another wait took its place
    waits.delete(conversationId);
    void readBackground(dirs, job)
      .then((out) => {
        const what =
          why === 'ended' ? `${job} has ended.`
          : why === 'matched' ? `${job} printed what you waited for (${until!.source}).`
          : `${minutes} min passed and ${job} still runs: check whether it is stuck before you wait again.`;
        resume(`${WAIT_LEAD} ${what}\n${out}`);
      })
      .catch(() => undefined);
  });
  waits.set(conversationId, wait);
}
