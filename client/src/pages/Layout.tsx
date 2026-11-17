import { useEffect } from 'react';
import { Outlet, useLocation, useMatch } from 'react-router';
import { closeDrawer, setSidebarWidth, useStore } from '@/state/store.ts';
import '@/state/appearance.ts'; // applies the saved look before the first render
import { useLegacySettings, useModelSync } from '@/state/models.ts';
import { Toaster } from '@/components/ui/sonner';
import { useNativeShown } from '@/lib/native-browser.ts';
import { AskDialog } from '@/components/layout/AskDialog.tsx';
import ResizeHandle from '@/components/layout/ResizeHandle.tsx';
import Sidebar from '@/components/layout/Sidebar.tsx';
import LockScreen from '@/components/privacy/LockScreen.tsx';
import { RightClickMenu } from '@/components/layout/RightClickMenu.tsx';

// App shell shared by every page: sidebar, the routed page, dialogs and toasts.
export function Layout() {
  const nativeShown = useNativeShown(); // the desktop browser covers the right side: toasts go left
  const inNotebook = !!useMatch('/notebooks/:notebookId/*'); // a notebook has its own panels instead of the sidebar
  const showSidebar = useStore((s) => s.showSidebar && !s.narrow) && !inNotebook; // narrow: it covers the page, not resized
  const sidebarWidth = useStore((s) => s.sidebarWidth);
  const dark = useStore((s) => s.dark);
  useModelSync();
  useLegacySettings();
  useEffect(() => void document.documentElement.classList.toggle('dark', dark), [dark]);
  const locked = useStore((s) => s.locked);
  const { pathname } = useLocation();
  useEffect(() => void closeDrawer(), [pathname]); // narrow: opening a chat or page shows it

  // App lock: nothing of the app (not even chat titles in the sidebar) until it is unlocked.
  if (locked)
    return (
      <div className="flex h-full">
        <LockScreen />
        <Toaster richColors closeButton position={nativeShown ? 'bottom-left' : 'bottom-right'} />
      </div>
    );

  return (
    <RightClickMenu>
      <div className="flex h-full">
        {!inNotebook && <Sidebar />}
        {showSidebar && (
          <ResizeHandle label="Sidebar width" edge="right" value={sidebarWidth} onChange={setSidebarWidth} min={200} max={480} reset={256} />
        )}
        <main className="flex min-w-0 flex-1 flex-col">
          <Outlet />
        </main>
        <AskDialog />
        <Toaster richColors closeButton position={nativeShown ? 'bottom-left' : 'bottom-right'} />
      </div>
    </RightClickMenu>
  );
}
