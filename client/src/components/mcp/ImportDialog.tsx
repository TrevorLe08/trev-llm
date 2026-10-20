import { useState } from 'react';
import { toast } from 'sonner';
import { api } from '@/api/client.ts';
import { showError } from '@/state/store.ts';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';

export default function ImportDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState('');
  const submit = async () => {
    try {
      const parsed = JSON.parse(text);
      const r = await api<{ added: string[] }>('/mcp/import', 'POST', parsed.mcpServers ? parsed : { mcpServers: parsed });
      toast.success(`Added: ${r.added.join(', ')}`);
      onSaved();
      onClose();
    } catch (e) {
      showError(e instanceof SyntaxError ? 'Invalid JSON' : (e as Error).message);
    }
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Import JSON config</DialogTitle>
          <DialogDescription>Paste an "mcpServers" block like Claude Desktop / LM Studio (mcp.json).</DialogDescription>
        </DialogHeader>
        <Textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          className="min-h-56 font-mono text-xs md:text-xs"
          placeholder={'{\n  "mcpServers": {\n    "filesystem": {\n      "command": "npx",\n      "args": ["-y", "@modelcontextprotocol/server-filesystem", "C:\\\\Users\\\\Admin\\\\Documents"]\n    },\n    "remote": { "url": "https://example.com/mcp", "headers": { "Authorization": "Bearer ..." } }\n  }\n}'}
        />
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={!text.trim()}>
            Import
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
