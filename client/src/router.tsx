import { createBrowserRouter, Navigate } from 'react-router';
import { Layout } from '@/pages/Layout.tsx';
import { ChatPage } from '@/pages/ChatPage.tsx';
import { RouteError } from '@/pages/RouteError.tsx';
import { conversationQuery, mcpQuery, modelsQuery, providersQuery, queryClient, skillsQuery } from '@/api/queries.ts';
import { useStore } from '@/state/store.ts';
import McpSettings from '@/pages/McpPage.tsx';
import SkillDetail from '@/pages/SkillDetailPage.tsx';
import SkillSettings from '@/pages/SkillsPage.tsx';
import ModelsPage from '@/pages/ModelsPage.tsx';
import SettingsPage from '@/pages/SettingsPage.tsx';

// Loaders start fetching before the page renders; only a conversation is awaited (no empty flash, 404 -> error page).
const prefetchModels = () => {
  void queryClient.prefetchQuery(providersQuery);
  void queryClient.prefetchQuery(modelsQuery(useStore.getState().providerId));
  return null;
};

const Page = ({ children }: { children: React.ReactNode }) => (
  <div className="flex-1 overflow-y-auto p-6">
    <div className="mx-auto max-w-3xl">{children}</div>
  </div>
);

export const router = createBrowserRouter([
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <Navigate to="/chat" replace /> },
      { path: 'chat', element: <ChatPage /> },
      {
        path: 'chat/:conversationId',
        element: <ChatPage />,
        errorElement: <RouteError />,
        loader: async ({ params }) => {
          await queryClient.ensureQueryData(conversationQuery(params.conversationId!));
          return null;
        },
      },
      { path: 'models', element: <ModelsPage />, loader: prefetchModels },
      { path: 'mcp', element: <Page children={<McpSettings />} />, loader: () => (void queryClient.prefetchQuery(mcpQuery), null) },
      {
        path: 'skills',
        element: <Page children={<SkillSettings />} />,
        loader: () => (void queryClient.prefetchQuery(skillsQuery), null),
      },
      { path: 'skills/:name', element: <SkillDetail />, loader: () => (void queryClient.prefetchQuery(skillsQuery), null) },
      { path: 'settings', element: <Navigate to="/settings/providers" replace /> },
      { path: 'settings/:tab', element: <SettingsPage />, loader: () => (void queryClient.prefetchQuery(providersQuery), null) },
      { path: '*', element: <Navigate to="/chat" replace /> },
    ],
  },
]);
