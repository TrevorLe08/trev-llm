import { Plug, Puzzle } from 'lucide-react';
import { Navigate, NavLink, useParams } from 'react-router';
import SkillSettings from '@/pages/SkillsPage.tsx';
import McpSettings from '@/pages/McpPage.tsx';
import { cn } from '@/lib/utils';

const TABS = [
  ['skills', 'Skills', Puzzle],
  ['mcp', 'MCP', Plug],
] as const;

export default function ToolsPage() {
  const { tab } = useParams();
  if (!TABS.some(([id]) => id === tab)) return <Navigate to="/tools/skills" replace />;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="text-xl font-semibold">Tools</h1>
          <p className="text-sm text-muted-foreground">Reusable skills and MCP servers available when Tools is on.</p>
        </div>
        <div role="tablist" className="inline-flex gap-1 rounded-lg bg-muted p-1">
          {TABS.map(([id, label, Icon]) => (
            <NavLink
              key={id}
              to={`/tools/${id}`}
              role="tab"
              aria-selected={tab === id}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground',
                tab === id && 'bg-background text-foreground shadow-sm',
              )}
            >
              <Icon className="size-4" />
              {label}
            </NavLink>
          ))}
        </div>
        {tab === 'skills' ? <SkillSettings embedded /> : <McpSettings embedded />}
      </div>
    </div>
  );
}
