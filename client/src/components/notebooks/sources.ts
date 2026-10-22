import { showError } from '@/state/store.ts';
import { projectFilesOnly } from '@/components/projects/NewProjectDialog.tsx';

// What a notebook takes as a source: documents and text files (an image has no text for the AI to read).
export const SOURCE_ACCEPT = '.pdf,.docx,.pptx,.xlsx,.txt,.md,.markdown,.csv,.tsv,.json,.html,.htm,.tex,.rst';

export function sourceFilesOnly(list: File[]) {
  const ok = projectFilesOnly(list);
  const pics = ok.filter((f) => f.type.startsWith('image/'));
  if (pics.length) showError(`${pics.length === 1 ? pics[0].name : `${pics.length} images`}: a source needs text the AI can read, so images are skipped`);
  return ok.filter((f) => !f.type.startsWith('image/'));
}
