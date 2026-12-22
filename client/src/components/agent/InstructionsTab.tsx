import { useQuery } from '@tanstack/react-query';
import { FileText, StickyNote } from 'lucide-react';
import { api } from '@/api/client.ts';
import { folderKey } from '@/state/chat.ts';
import { compose } from '@/components/ui-intelligent/compose.ts';
import { MarkdownFile } from '@/components/chat/Markdown.tsx';
import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/loaders/Spinner.tsx';

interface Rules {
  folder: string;
  file: string | null; // none: the folder has no rules file
  path: string | null; // as the Files tab names it
  text: string;
  cutAt: number | null; // the characters the agent gets of a longer file
}

// An agent run's Instructions tab: the rules file of each of its folders (AGENTS.md, else AGENT.md, else CLAUDE.md), the
// one the agent is given with every message (server agent/tools.ts).
export default function InstructionsTab({ conversationId, onOpen }: { conversationId: string; onOpen: (path: string) => void }) {
  const { data, error } = useQuery({ queryKey: [...folderKey(conversationId), 'instructions'], queryFn: () => api<Rules[]>(`/conversations/${conversationId}/instructions`) });
  if (error) return <p className="text-destructive">{error.message}</p>;
  if (!data) return <Spinner className="mx-auto size-5 text-muted-foreground" />;
  return data.map((r) => (
    <section key={r.folder} className="space-y-3" aria-label={`Instructions of ${r.folder}`}>
      {r.path ? (
        <>
          <div className="flex items-center gap-2">
            <h3 className="min-w-0 flex-1 truncate font-medium" title={r.path}>{r.path}</h3>
            <Button variant="outline" size="sm" onClick={() => onOpen(r.path!)}>
              <FileText /> Open in Files
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            {r.cutAt ? `The agent reads only its first ${r.cutAt.toLocaleString('en')} of ${r.text.length.toLocaleString('en')} characters.` : 'The agent reads it before every task here.'}
          </p>
          <MarkdownFile text={r.text} />
        </>
      ) : (
        <div className="flex flex-col items-center gap-3 px-4 py-12 text-center text-muted-foreground">
          <StickyNote className="size-6" />
          <p>
            {r.folder} has no AGENTS.md or CLAUDE.md yet: the file that tells the agent how to build it and what to leave alone.
          </p>
          <Button variant="outline" size="sm" onClick={() => compose('/init')}>
            Write one with /init
          </Button>
        </div>
      )}
    </section>
  ));
}
