import { api } from '@/api/client.ts';
import { notebookQuery, queryClient, refreshConversations } from '@/api/queries.ts';
import type { NotebookView, Provider } from '@/types.ts';
import { AUTO } from '@/state/models.ts';
import { guard, showError, useStore } from '@/state/store.ts';
import { uploadFiles } from '@/state/projects.ts';
import { ask } from '@/components/layout/AskDialog.tsx';
import { fmtTokens } from '@/components/chat/ContextUsage.tsx';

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
// Asks for a name and creates the notebook; resolves its id, or undefined when cancelled.
export async function askNewNotebook() {
  const name = await ask({ title: 'New notebook', description: 'A notebook holds sources (PDF, Word, text…) and chats that answer from them.', input: '', confirm: 'Create' });
  return name?.trim() ? createNotebook(name.trim()) : undefined;
}
export const setNotebookIcon = (id: string, icon: string) => save(() => api<NotebookView>(`/notebooks/${id}`, 'PATCH', { icon }));
export const renameNotebook = (id: string, name: string) => save(() => api<NotebookView>(`/notebooks/${id}`, 'PATCH', { name }));
// A new empty note (a text source the user writes); resolves its id.
export async function createNote(id: string, note: { title?: string; text?: string } = {}) {
  const v = await guard(() => api<NotebookView & { noteId: string }>(`/notebooks/${id}/notes`, 'POST', note));
  if (!v) return;
  queryClient.setQueryData(notebookQuery(id).queryKey, { notebook: v.notebook, sources: v.sources });
  void refreshNotebooks();
  return v.noteId;
}
export const saveNote = (id: string, noteId: string, patch: { title?: string; text?: string }) => save(() => api<NotebookView>(`/notebooks/${id}/notes/${noteId}`, 'PATCH', patch));
// Ticks or unticks one source, or all of them (no sourceId). Shown at once and saved after: a tick is a toggle, so it must
// not wait for the server (nor be overwritten by an answer to an earlier tick); if saving fails the list is read again.
// The saves go one after the other, so the last tick is the one the server ends with.
let saving: Promise<unknown> = Promise.resolve();
async function tick(id: string, selected: boolean, sourceId?: string) {
  const key = notebookQuery(id).queryKey;
  queryClient.setQueryData(key, (v) => v && { ...v, sources: v.sources.map((s) => (!sourceId || s.id === sourceId ? { ...s, selected } : s)) });
  const save = () => guard(() => api<NotebookView>(`/notebooks/${id}/sources${sourceId ? `/${sourceId}` : ''}`, 'PATCH', { selected }));
  const done = saving.then(save);
  saving = done;
  const ok = await done;
  if (!ok) void queryClient.invalidateQueries({ queryKey: key });
  void refreshNotebooks();
}
export const selectSource = (id: string, sourceId: string, selected: boolean) => tick(id, selected, sourceId);
export const selectAllSources = (id: string, selected: boolean) => tick(id, selected);
export const removeSource = (id: string, sourceId: string) => save(() => api<NotebookView>(`/notebooks/${id}/sources/${sourceId}`, 'DELETE'));

// Uploads the files and adds them as sources (selected). Returns how many were added.
export async function addSources(id: string, files: File[], onProgress?: (done: number, sent: number) => void) {
  const added = await uploadFiles(files, onProgress, true);
  if (!added.length) return 0;
  return (await save(() => api<NotebookView>(`/notebooks/${id}/sources`, 'POST', { files: added.map((a) => ({ id: a.id })) }))) ? added.length : 0;
}

// Asks what the summaries of the ticked large sources would cost, then makes them in the background with the model in the
// top bar. They are made once and kept; `blocked` says why this provider may not be used.
export async function prepareSummaries(id: string, provider: Provider | undefined, blocked: string | null) {
  const { providerId, model } = useStore.getState();
  if (!model || model === AUTO) return showError('Pick a model in the top bar first: Auto cannot choose one for summaries.');
  if (blocked) return showError(`${blocked}: ${provider?.name} is a cloud provider. Pick a local model.`);
  const est = await guard(() => api<{ sources: number; calls: number; inputTokens: number; outputTokens: number }>(`/notebooks/${id}/summaries/estimate`));
  if (!est) return;
  const cloud = provider?.location === 'cloud' ? ` ${provider.name} is a cloud provider: the text of these sources will leave this computer.` : '';
  const ok = await ask({
    title: 'Prepare summaries?',
    description: `${est.sources} large source${est.sources === 1 ? '' : 's'}, ${est.calls} calls to ${model}: about ${fmtTokens(est.inputTokens)} tokens read and ${fmtTokens(est.outputTokens)} written. Made once and kept; Overview chats and Studio use them.${cloud}`,
    confirm: 'Prepare',
  });
  if (ok !== null) await save(() => api<NotebookView>(`/notebooks/${id}/summaries`, 'POST', { providerId, model }));
}

export async function deleteNotebook(id: string) {
  await guard(() => api(`/notebooks/${id}`, 'DELETE'));
  queryClient.removeQueries({ queryKey: notebookQuery(id).queryKey });
  void refreshNotebooks();
  void refreshConversations();
}
