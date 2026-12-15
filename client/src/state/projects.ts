import { api, upload } from '@/api/client.ts';
import { projectQuery, queryClient, refreshConversations, setConversation } from '@/api/queries.ts';
import type { Attachment, ConvView, ProjectView } from '@/types.ts';
import { guard, showError } from '@/state/store.ts';
import { relPath } from '@/components/chat/FileDrop.tsx';

// Project actions; each keeps the project page and the sidebar lists in sync with the server.
const refreshProjects = () => queryClient.invalidateQueries({ queryKey: ['projects'] });
const setProject = (v: ProjectView) => queryClient.setQueryData(projectQuery(v.project.id).queryKey, v);

export async function createProject(name: string, description = '') {
  const v = await guard(() => api<ProjectView>('/projects', 'POST', { name, description }));
  if (!v) return;
  setProject(v);
  void refreshProjects();
  return v.project.id;
}

export async function updateProject(id: string, patch: { name?: string; icon?: string; description?: string; instructions?: string; localOnly?: boolean }) {
  const v = await guard(() => api<ProjectView>(`/projects/${id}`, 'PATCH', patch));
  if (!v) return false;
  setProject(v);
  void refreshProjects();
  return true;
}

// Uploads one file per request, a few at a time, so a file the server can't read is skipped instead of sinking the
// rest (each skipped one is reported). Returns the uploaded ones with their folder paths. ocr: true reads scans and images
// (notebook sources); 'pdf' reads scanned/garbled PDFs only (Trevs). onProgress: how many files are done, and how much of all the
// bytes has been sent (0 to 1; at 1 the server is still reading the last ones).
export async function uploadFiles(files: File[], onProgress?: (done: number, sent: number) => void, ocr: boolean | 'pdf' = false) {
  const added: { id: string; path: string }[] = [];
  const failed: string[] = [];
  const total = files.reduce((n, f) => n + f.size, 0) || 1;
  const sent = new Map<File, number>();
  let next = 0;
  let done = 0;
  const report = () => onProgress?.(done, Math.min(1, [...sent.values()].reduce((n, b) => n + b, 0) / total));
  const worker = async () => {
    while (next < files.length) {
      const f = files[next++];
      const form = new FormData();
      form.append('files', f);
      try {
        const endpoint = ocr === true ? '/uploads?ocr=1' : ocr === 'pdf' ? '/uploads?ocr=pdf' : '/uploads';
        const [a] = await upload<Attachment[]>(endpoint, form, (b) => (sent.set(f, Math.min(b, f.size)), report()));
        added.push({ id: a.id, path: relPath(f) });
      } catch (e) {
        failed.push((e as Error).message);
      }
      sent.set(f, f.size);
      done++;
      report();
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
  if (failed.length) showError(failed.length === 1 ? failed[0] : `${failed.length} files skipped: ${failed.slice(0, 3).join('; ')}${failed.length > 3 ? '…' : ''}`);
  return added;
}

// Uploads the files and adds them to the project with their folder paths. Returns how many were added.
export async function addProjectFiles(id: string, files: File[], onProgress?: (done: number) => void) {
  const added = await uploadFiles(files, onProgress, 'pdf');
  if (!added.length) return 0;
  const v = await guard(() => api<ProjectView>(`/projects/${id}/files`, 'POST', { files: added }));
  if (!v) return 0;
  setProject(v);
  return added.length;
}

// A file to start from: a document, slides, a spreadsheet or a dashboard page, under a name of its own. Returns its path.
export async function newProjectFile(id: string, kind: 'doc' | 'slides' | 'richSlides' | 'sheet' | 'dashboard') {
  const v = await guard(() => api<ProjectView & { made: { path: string } }>(`/projects/${id}/files/new`, 'POST', { kind }));
  if (!v) return null;
  setProject(v);
  return v.made.path;
}

// A picture put in a document: added to the Trev under images/ (a name of its own, so no picture another document
// shows is replaced), which keeps it. Returns its address for the Markdown, which the document's Word and PDF draw.
export async function addProjectImage(id: string, file: File) {
  const [a] = await uploadFiles([file]);
  if (!a) return null;
  const taken = new Set(queryClient.getQueryData(projectQuery(id).queryKey)?.files.map((f) => f.path.toLowerCase()));
  const [, base, ext] = /^(.*?)(\.[^.]*)?$/.exec(file.name.replace(/[\\/]/g, '-'))!;
  let path = `images/${base}${ext ?? ''}`;
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `images/${base}-${n}${ext ?? ''}`;
  const v = await guard(() => api<ProjectView>(`/projects/${id}/files`, 'POST', { files: [{ id: a.id, path }] }));
  if (!v) return null;
  setProject(v);
  return `/api/uploads/${a.id}`;
}

export async function fileToSource(id: string, attachmentId: string) {
  const v = await guard(() => api<ProjectView>(`/projects/${id}/files/${attachmentId}/to-source`, 'POST'));
  if (v) setProject(v);
  return !!v;
}

// Makes version n of a file the AI created its content again (as a new version).
export async function restoreFileVersion(id: string, attachmentId: string, n: number) {
  const v = await guard(() => api<ProjectView>(`/projects/${id}/files/${attachmentId}/versions/${n}/restore`, 'POST'));
  if (v) setProject(v);
  return !!v;
}

// Saves the user's edit of a file the AI created as a new version.
export async function saveProjectFile(id: string, attachmentId: string, text: string) {
  const v = await guard(() => api<ProjectView>(`/projects/${id}/files/${attachmentId}/content`, 'PUT', { text }));
  if (v) setProject(v);
  return !!v;
}

export async function renameProjectFile(id: string, attachmentId: string, path: string) {
  await guard(async () => setProject(await api<ProjectView>(`/projects/${id}/files/${attachmentId}`, 'PATCH', { path })));
}

export async function createProjectFolder(id: string, path: string) {
  await guard(async () => setProject(await api<ProjectView>(`/projects/${id}/folders`, 'POST', { path })));
}

export async function renameProjectFolder(id: string, from: string, to: string) {
  await guard(async () => setProject(await api<ProjectView>(`/projects/${id}/folders/rename`, 'POST', { from, to })));
}

export async function removeProjectFolder(id: string, folder: string) {
  await guard(async () => setProject(await api<ProjectView>(`/projects/${id}/files/remove-folder`, 'POST', { folder })));
}

export async function removeProjectFile(id: string, attachmentId: string) {
  await guard(async () => setProject(await api<ProjectView>(`/projects/${id}/files/${attachmentId}`, 'DELETE')));
}

export async function deleteProject(id: string) {
  const ok = await guard(() => api(`/projects/${id}`, 'DELETE'));
  if (ok === undefined) return false;
  queryClient.removeQueries({ queryKey: projectQuery(id).queryKey });
  queryClient.removeQueries({ queryKey: ['conversation'] }); // some of them were deleted with it
  await Promise.all([refreshProjects(), refreshConversations()]);
  return true;
}

// Puts a plain chat into a project (for good: a project chat never leaves it). Returns whether it moved.
export async function moveConversation(conversationId: string, projectId: string) {
  const v = await guard(() => api<ConvView>(`/conversations/${conversationId}`, 'PATCH', { projectId }));
  if (!v) return false;
  setConversation(v);
  await Promise.all([refreshProjects(), refreshConversations()]);
  return true;
}
