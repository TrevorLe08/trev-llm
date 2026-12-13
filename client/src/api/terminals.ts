import { api, sse } from '@/api/client.ts';

export type TermView = {
  id: string;
  cwd: string;
  shell: string;
  exit: number | null;
  created: number;
};

export const listTerms = (conversationId: string) =>
  api<TermView[]>(`/conversations/${conversationId}/terminals`);

export const openTerm = (conversationId: string, body: { cols?: number; rows?: number; root?: string } = {}) =>
  api<TermView>(`/conversations/${conversationId}/terminals`, 'POST', body);

export const sendInput = (conversationId: string, id: string, data: string) =>
  api<{ ok: true }>(`/conversations/${conversationId}/terminals/${id}/input`, 'POST', { data });

export const resizeTerm = (conversationId: string, id: string, cols: number, rows: number) =>
  api<{ ok: true }>(`/conversations/${conversationId}/terminals/${id}/resize`, 'POST', { cols, rows });

export const closeTerm = (conversationId: string, id: string) =>
  api<{ ok: true }>(`/conversations/${conversationId}/terminals/${id}`, 'DELETE');

export function streamTerm(
  conversationId: string,
  id: string,
  signal: AbortSignal,
  on: (event: string, data: { d?: string; code?: number }) => void,
) {
  return sse(`/conversations/${conversationId}/terminals/${id}/stream`, undefined, signal, on);
}
