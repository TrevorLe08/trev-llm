import { Spinner } from '@/components/loaders/Spinner.tsx';
import { useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { Button } from '@/components/ui/button';

// Opens the Windows Explorer dialog on this computer (server core/pick.ts) to pick a folder or a file instead of typing
// its path. `start`: where it opens (the path typed so far). `filter`: for a file, e.g. "Programs|*.exe".
export default function BrowseButton({
  kind,
  start,
  title,
  filter,
  label = 'Browse…',
  onPick,
}: {
  kind: 'folder' | 'file';
  start?: string;
  title?: string;
  filter?: string;
  label?: string;
  onPick: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const browse = async () => {
    setOpen(true);
    try {
      const { path } = await api<{ path: string | null }>('/settings/pick', 'POST', { kind, start: start?.trim() || undefined, title, filter });
      if (path) onPick(path);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setOpen(false);
    }
  };
  return (
    <Button type="button" variant="outline" className="shrink-0" disabled={open} onClick={() => void browse()} title={`Pick the ${kind} in Explorer`}>
      {open ? <Spinner kind="busy" /> : <FolderOpen />} {open ? 'Picking…' : label}
    </Button>
  );
}
