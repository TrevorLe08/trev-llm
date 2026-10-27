import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { conversationQuery, projectQuery } from '@/api/queries.ts';
import type { Attachment, Round } from '@/types.ts';
import { FileChip } from '@/components/chat/FileChip.tsx';
import FileViewer, { askRunnable } from '@/components/projects/FileViewer.tsx';

// Replies saved before calls recorded their file only say it in the result text.
const pathFromResult = (r = '') => /^Created (.+)$/.exec(r)?.[1] ?? / was saved as (.+)$/.exec(r)?.[1];

// The files a reply created in the project, under the answer; one opens in the viewer on click.
export default function CreatedFiles({ conversationId, rounds }: { conversationId: string; rounds: Round[] }) {
  const projectId = useQuery(conversationQuery(conversationId)).data?.conversation.project_id ?? '';
  const { data: project } = useQuery({ ...projectQuery(projectId), enabled: !!projectId });
  const [opened, setOpened] = useState<string | null>(null);
  const made = rounds
    .flatMap((r) => r.calls)
    .filter((c) => c.name === 'project_create_file' && c.status === 'done')
    .map((c) => c.file ?? { id: '', path: pathFromResult(c.result) ?? '' })
    .filter((f) => f.path);
  if (!projectId || !made.length) return null;
  // matched against the project now: the file may have been removed or made a source since
  const current = (f: { id: string; path: string }) => project?.files.find((x) => (f.id ? x.id === f.id : x.path === f.path));
  const openedFile = project?.files.find((x) => x.id === opened);

  return (
    <div className="flex flex-wrap gap-2">
      {made.map((f, i) => {
        const file = current(f);
        return (
          <button
            key={`${f.path}-${i}`}
            type="button"
            disabled={!file}
            onClick={() => file && setOpened(file.id)}
            className="rounded-lg text-left transition-colors hover:bg-accent disabled:cursor-default disabled:opacity-50 [&>div]:bg-transparent"
            title={file ? `Open ${f.path}` : project ? `${f.path} was removed from the project` : f.path}
          >
            <FileChip name={f.path} />
          </button>
        );
      })}
      {openedFile && <FileViewer projectId={projectId} file={openedFile} onClose={() => setOpened(null)} />}
    </div>
  );
}

// The files a reply made in an ordinary or notebook chat (create_file); a click downloads one.
export function ReplyFiles({ files }: { files: Attachment[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {files.map((f) => (
        <a
          key={f.id}
          href={`/api/uploads/${f.id}/download`}
          download
          onClick={(e) => askRunnable(e, f.name, 'Open it in an editor and read it before running it')}
          className="rounded-lg transition-colors hover:bg-accent [&>div]:bg-transparent"
          title={`Download ${f.name}`}
        >
          <FileChip name={f.name} />
        </a>
      ))}
    </div>
  );
}
