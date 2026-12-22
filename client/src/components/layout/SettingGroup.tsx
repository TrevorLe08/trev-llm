import type { ReactNode } from 'react';

// Settings as titled groups of rows in one box (Run settings, Storage, Tool permissions).
export const SettingGroup = ({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) => (
  <section className="space-y-2">
    <div className="flex min-h-5 items-center justify-between px-0.5">
      <h2 className="text-xs font-medium text-muted-foreground">{title}</h2>
      {action}
    </div>
    <div className="divide-y rounded-lg border bg-card">{children}</div>
  </section>
);

// One row: what it is on the left, its control on the right, and what opens under it (`below`).
export const SettingRow = ({ icon, title, help, children, below }: { icon?: ReactNode; title: ReactNode; help?: ReactNode; children?: ReactNode; below?: ReactNode }) => (
  <div className="px-3.5 py-3">
    <div className="flex items-center gap-3">
      {icon && <span className="shrink-0 text-muted-foreground [&_svg]:size-4">{icon}</span>}
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium">{title}</div>
        {help && <div className="mt-0.5 text-xs break-words text-muted-foreground">{help}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
    {below}
  </div>
);
