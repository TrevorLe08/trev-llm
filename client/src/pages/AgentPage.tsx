import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bot, FolderOpen } from 'lucide-react';
import { conversationsQuery } from '@/api/queries.ts';
import TopBar from '@/components/layout/TopBar.tsx';
import Composer from '@/components/chat/Composer.tsx';
import { ChatList } from '@/components/chat/ChatList.tsx';
import { Input } from '@/components/ui/input';
import { chatPath } from '@/lib/paths.ts';

const KEY = 'agent-dir'; // the last folder, so the next task starts there
const load = () => {
  try {
    return localStorage.getItem(KEY) ?? '';
  } catch {
    return '';
  }
};

// The Agent tab: give a task and the folder it works in; a run then opens at /agent/:id (the chat view, with its steps).
export default function AgentPage() {
  const [dir, setDir] = useState(load);
  const runs = (useQuery(conversationsQuery('')).data ?? []).filter((c) => c.agent_dir);
  const pick = (v: string) => {
    setDir(v);
    try {
      localStorage.setItem(KEY, v);
    } catch {
      // private window: the folder is just not remembered
    }
  };
  return (
    <>
      <TopBar />
      <div className="flex-1 overflow-y-auto p-6 sm:p-10">
        <div className="mx-auto max-w-3xl space-y-6">
          <div>
            <h1 className="flex items-center gap-2 text-3xl font-semibold tracking-tight">
              <Bot className="size-7 text-muted-foreground" /> Agent
            </h1>
            <p className="mt-1 text-sm text-muted-foreground">
              Give a task: the AI reads, searches and changes the files of a folder on this computer step by step, then says what it did. It asks before each change unless you pick Always.
            </p>
          </div>
          <label className="block space-y-1.5">
            <span className="flex items-center gap-1.5 text-sm font-medium">
              <FolderOpen className="size-4 text-muted-foreground" /> Working folder
            </span>
            <Input value={dir} onChange={(e) => pick(e.target.value)} placeholder="Full path, e.g. D:\Study\cpp-lab" spellCheck={false} />
          </label>
          <Composer agentDir={dir.trim() || undefined} placeholder={dir.trim() ? 'What should the agent do?' : 'Type the working folder above first'} />
          {runs.length > 0 && <ChatList chats={runs} href={(c) => chatPath(c.id, null, null, c.agent_dir)} />}
        </div>
      </div>
    </>
  );
}
