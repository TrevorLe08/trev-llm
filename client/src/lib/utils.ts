import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

// 850 -> "0.9s", 12_300 -> "12s", 75_000 -> "1m 15s"
export const fmtDuration = (ms: number) =>
  ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : ms < 60_000 ? `${Math.round(ms / 1000)}s` : `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;

export const formatBytes = (n?: number) => (n ? `${(n / 1024 ** 3).toFixed(1)} GB` : '');
