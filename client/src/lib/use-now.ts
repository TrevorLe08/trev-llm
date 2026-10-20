import { useEffect, useState } from 'react';

// The current time, re-read every `ms` while `active`, for live "12s" counters.
export function useNow(active: boolean, ms = 250) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [active, ms]);
  return active ? Math.max(now, Date.now()) : now;
}
