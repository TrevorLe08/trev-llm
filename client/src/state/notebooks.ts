import { api } from '@/api/client.ts';
import { notebookQuery, queryClient, refreshConversations } from '@/api/queries.ts';
import type { NotebookMode, NotebookView } from '@/types.ts';
import { guard } from '@/state/store.ts';
import { uploadFiles } from '@/state/projects.ts';

// Notebook actions; each keeps the notebook page and the notebooks list in sync with the server.
const refreshNotebooks = () => queryClient.invalidateQueries({ queryKey: ['notebooks'] });
async function save(request: () => Promise<NotebookView>) {
  const v = await guard(request);
  if (!v) return;
  queryClient.setQueryData(notebookQuery(v.notebook.id).queryKey, v);
  void refreshNotebooks();
  return v;
}

export const createNotebook = async (name: string) => (await save(() => api<NotebookView>('/notebooks', 'POST', { name })))?.notebook.id;
export const renameNotebook = (id: string, name: string) => save(() => api<NotebookView>(`/notebooks/${id}`, 'PATCH', { name }));
export const setNotebookMode = (id: string, mode: NotebookMode) => save(() => api<NotebookView>(`/notebooks/${id}`, 'PATCH', { mode }));
export const selectSource = (id: string, sourceId: string, selected: boolean) => save(() => api<NotebookView>(`/notebooks/${id}/sources/${sourceId}`, 'PATCH', { selected }));
export const removeSource = (id: string, sourceId: string) => save(() => api<NotebookView>(`/notebooks/${id}/sources/${sourceId}`, 'DELETE'));

// Uploads the files and adds them as sources (selected). Returns how many were added.
export async function addSources(id: string, files: File[], onProgress?: (done: number) => void) {
  const added = await uploadFiles(files, onProgress);
  if (!added.length) return 0;
  return (await save(() => api<NotebookView>(`/notebooks/${id}/sources`, 'POST', { files: added.map((a) => ({ id: a.id })) }))) ? added.length : 0;
}

export async function deleteNotebook(id: string) {
  await guard(() => api(`/notebooks/${id}`, 'DELETE'));
  queryClient.removeQueries({ queryKey: notebookQuery(id).queryKey });
  void refreshNotebooks();
  void refreshConversations();
}
