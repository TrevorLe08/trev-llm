import { useEffect } from 'react';
import { Outlet } from 'react-router';
import { setSidebarWidth, useStore } from '@/state/store.ts';
import { useLegacySettings, useModelSync } from '@/state/models.ts';
import { Toaster } from '@/components/ui/sonner';
import { AskDialog } from '@/components/layout/AskDialog.tsx';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import Sidebar from '@/components/layout/Sidebar.tsx';

// App shell shared by every page: sidebar, the routed page, dialogs and toasts.
export function Layout() {
  const showSidebar = useStore((s) => s.showSidebar);
  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const dark = useStore((s) => s.dark);
  useModelSync();
  useLegacySettings();
  useEffect(() => void document.documentElement.classList.toggle('dark', dark), [dark]);

  return (
    <div className="flex h-full">
      <Sidebar />
      {showSidebar && (
        <ResizeHandle label="Sidebar width" edge="right" value={sidebarWidth} onChange={setSidebarWidth} min={200} max={480} reset={256} />
      )}
      <main className="flex min-w-0 flex-1 flex-col">
        <Outlet />
      </main>
      <AskDialog />
      <Toaster richColors closeButton position="bottom-right" />
    </div>
  );
}
