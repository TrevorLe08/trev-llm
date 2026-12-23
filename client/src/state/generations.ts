import { api } from '@/api/client.ts';
import type { Board } from '@/components/generation/boards.ts';
import { queryClient } from '@/api/queries.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { guard } from '@/state/store.ts';

export async function newBoard(name: string) {
  const b = await api<Board>('/boards', 'POST', { name });
  void queryClient.invalidateQueries({ queryKey: ['boards'] });
  return b;
}
// An empty generation, named by the user first; resolves its id.
export async function askNewBoard() {
  const name = await ask({ title: 'New generation', description: 'A board for the pictures and clips of one project.', input: '', confirm: 'Create' });
  return name?.trim() ? (await guard(() => newBoard(name.trim().slice(0, 100))))?.id : undefined;
}
