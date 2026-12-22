import { Globe, Plug, Puzzle } from 'lucide-react';
import { Navigate, NavLink, useParams } from 'react-router';
import SkillSettings from '@/pages/SkillsPage.tsx';
import McpSettings from '@/pages/McpPage.tsx';
import { SearchSettings } from '@/components/tools/SearchSettings.tsx';
import { cn } from '@/lib/utils';

const TABS = [
  ['skills', 'Skills', Puzzle],
  ['mcp', 'MCP', Plug],
  ['search', 'Web search', Globe],
] as const;

export default function ToolsPage() {
  const { tab } = useParams();
  if (!TABS.some(([id]) => id === tab)) return <Navigate to="/tools/skills" replace />;

  return (
    <div className="flex-1 overflow-y-auto p-6">
      <div className="mx-auto max-w-4xl space-y-5">
        <div>
          <h1 className="text-xl font-semibold">Tools</h1>
          <p className="text-sm text-muted-foreground">Reusable skills, MCP servers available when Tools is on, and the engines an agent searches the web with.</p>
        </div>
        <div role="tablist" className="inline-flex max-w-full flex-wrap gap-1 rounded-lg bg-muted p-1">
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
        {/* a panel behind the lists, so they read over a background picture or video like the other pages' cards */}
        <div className="rounded-xl border bg-card p-5">{tab === 'skills' ? <SkillSettings embedded /> : tab === 'search' ? <SearchSettings /> : <McpSettings embedded />}</div>
      </div>
    </div>
  );
}
