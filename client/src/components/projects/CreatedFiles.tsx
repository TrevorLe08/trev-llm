import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useMatch, useSearchParams } from 'react-router';
import { useStore } from '@/state/store.ts';
import { conversationQuery, projectQuery } from '@/api/queries.ts';
import type { Attachment, Round } from '@/types.ts';
import { Download } from 'lucide-react';
import { FileChip } from '@/components/chat/FileChip.tsx';
import { isMaker } from '@/components/generation/MakingInChat.tsx';
import ZoomImage from '@/components/chat/ZoomImage.tsx';
import FileViewer, { askRunnable } from '@/components/projects/FileViewer.tsx';

// Replies saved before calls recorded their file only say it in the result text.
const pathFromResult = (r = '') => /^Created (.+)$/.exec(r)?.[1] ?? / was saved as (.+)$/.exec(r)?.[1];

// The files a reply created in the project, under the answer; one opens in the chat's panel on click (?file=,
// TrevPanel.tsx), or in the viewer where there is no such panel (a narrow screen keeps the dialog too).
export default function CreatedFiles({ conversationId, rounds, live }: { conversationId: string; rounds: Round[]; live?: boolean }) {
  const projectId = useQuery(conversationQuery(conversationId)).data?.conversation.project_id ?? '';
  const { data: project } = useQuery({ ...projectQuery(projectId), enabled: !!projectId });
  const [opened, setOpened] = useState<string | null>(null);
  const [, setParams] = useSearchParams();
  const inPanel = !!useMatch('/trevs/:projectId/chat/:conversationId') && !useStore((s) => s.narrow);
  const open = (f: { id: string; path: string }) => (inPanel ? setParams((p) => (p.set('file', f.id), p), { replace: true }) : setOpened(f.path)); // by path: a new version has a new id
  const made = rounds
    .flatMap((r) => r.calls)
    .filter((c) => !live || !isMaker(c)) // MakingInChat shows those meanwhile
    .filter((c) => (c.name === 'project_create_file' || c.name === 'project_edit_file' || c.name === 'project_replace' || c.name === 'image_create' || c.name === 'video_create') && c.status === 'done')
    .map((c) => c.file ?? { id: '', path: pathFromResult(c.result) ?? '' })
    .filter((f, i, all) => f.path && all.findLastIndex((g) => g.path === f.path) === i); // a file saved twice in a reply: one card, its last
  if (!projectId || !made.length) return null;
  // matched against the project now: the file may have been removed or made a source since, or changed (a new version
  // has a new id, at the same path)
  const current = (f: { id: string; path: string }) => project?.files.find((x) => x.id === f.id) ?? project?.files.find((x) => x.path === f.path);
  const openedFile = project?.files.find((x) => x.path === opened);

  return (
    <div className="flex flex-wrap gap-2">
      {made.map((f, i) => {
        const file = current(f);
        return (
          <button
            key={`${f.path}-${i}`}
            type="button"
            disabled={!file}
            onClick={() => file && open(file)}
            className="rounded-lg text-left transition-colors hover:bg-accent disabled:cursor-default disabled:opacity-50 [&>div]:bg-transparent"
            title={file ? `Open ${f.path}` : project ? `${f.path} was removed from the Trev` : f.path}
          >
            {file?.mime.startsWith('image/') ? (
              <img src={`/api/uploads/${file.id}`} alt={f.path} title={f.path} className="max-h-48 max-w-xs rounded-lg border" />
            ) : file?.mime.startsWith('video/') ? (
              // a still of it: the click opens it to play, with sound
              <video src={`/api/uploads/${file.id}`} title={f.path} preload="metadata" muted className="max-h-48 max-w-xs rounded-lg border" />
            ) : (
              <FileChip name={f.path} />
            )}
          </button>
        );
      })}
      {openedFile && <FileViewer projectId={projectId} file={openedFile} onClose={() => setOpened(null)} />}
    </div>
  );
}

// The files a reply made in an ordinary chat (create_file) or an agent run, and its pictures and videos (image_create,
// video_create): a picture shows itself (a video plays) (a click zooms it, with a download link under it), a click on another file downloads it.
export function ReplyFiles({ files }: { files: Attachment[] }) {
  return (
    <div className="flex flex-wrap items-end gap-2">
      {files.map((f) =>
        f.mime.startsWith('image/') || f.mime.startsWith('video/') ? (
          <figure key={f.id} className="max-w-full space-y-1">
            {f.mime.startsWith('video/') ? (
              <video src={`/api/uploads/${f.id}`} controls preload="metadata" className="max-h-64 max-w-[min(24rem,100%)] rounded-lg border" />
            ) : (
              <ZoomImage src={`/api/uploads/${f.id}`} alt={f.name} className="max-h-64 max-w-xs rounded-lg border" />
            )}
            <figcaption>
              <a href={`/api/uploads/${f.id}/download`} download={f.name} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground" title={`Download ${f.name}`}>
                <Download className="size-3.5" /> {f.name}
              </a>
            </figcaption>
          </figure>
        ) : (
          <a
            key={f.id}
            href={`/api/uploads/${f.id}/download`}
            download={f.name}
            onClick={(e) => askRunnable(e, f.name, 'Open it in an editor and read it before running it')}
            className="rounded-lg transition-colors hover:bg-accent [&>div]:bg-transparent"
            title={`Download ${f.name}`}
          >
            <FileChip name={f.name} />
          </a>
        ),
      )}
    </div>
  );
}
