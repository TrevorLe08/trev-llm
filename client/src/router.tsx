import { createBrowserRouter, Navigate, redirect, useLocation, type LoaderFunctionArgs } from 'react-router';
import { Layout } from '@/pages/Layout.tsx';
import { ChatPage } from '@/pages/ChatPage.tsx';
import { RouteError } from '@/pages/RouteError.tsx';
import { conversationQuery, mcpQuery, modelsQuery, notebooksQuery, projectsQuery, providersQuery, queryClient, skillsQuery } from '@/api/queries.ts';
import { useStore } from '@/state/store.ts';
import SkillDetail from '@/pages/SkillDetailPage.tsx';
import SkillFormPage from '@/pages/SkillFormPage.tsx';
import ToolsPage from '@/pages/ToolsPage.tsx';
import ModelsPage from '@/pages/ModelsPage.tsx';
import UsagePage from '@/pages/UsagePage.tsx';
import ProjectPage from '@/pages/ProjectPage.tsx';
import ProjectsPage from '@/pages/ProjectsPage.tsx';
import NotebookPage from '@/pages/NotebookPage.tsx';
import { NotebookWorkspace } from '@/components/notebooks/Workspace.tsx';
import NotebooksPage from '@/pages/NotebooksPage.tsx';
import SettingsPage from '@/pages/SettingsPage.tsx';
import ProviderDetailPage from '@/pages/ProviderDetailPage.tsx';
import HelpPage from '@/pages/HelpPage.tsx';
import HelpSectionPage from '@/pages/HelpSectionPage.tsx';
import AgentPage from '@/pages/AgentPage.tsx';
import ChatsPage from '@/pages/ChatsPage.tsx';
import GenerationPage from '@/pages/GenerationPage.tsx';
import BoardPage from '@/pages/BoardPage.tsx';
import VideoFramesPage from '@/pages/VideoFramesPage.tsx';
import { chatPath } from '@/lib/paths.ts';

// Loaders start fetching before the page renders; only a conversation is awaited (no empty flash, 404 -> error page).
const prefetchModels = () => {
  void queryClient
    .ensureQueryData(providersQuery)
    .then((ps) => {
      const id = useStore.getState().providerId;
      const valid = ps.some((p) => p.id === id) ? id : ps[0]?.id;
      if (valid) return queryClient.prefetchQuery(modelsQuery(valid));
    })
    .catch(() => undefined);
  return null;
};

// A chat opens only at its own address: a plain chat at /chat/:id, a project or notebook chat under it.
// Old links (/chat/:id of a project chat) and wrong project or notebook ids are sent to the right one.
const loadChat = async ({ params, request }: LoaderFunctionArgs) => {
  const { conversation } = await queryClient.ensureQueryData(conversationQuery(params.conversationId!));
  const want = chatPath(conversation.id, conversation.project_id, conversation.notebook_id, conversation.agent_dir, conversation.board_id);
  return new URL(request.url).pathname === want ? null : redirect(want);
};

// Projects are called Trevs now: their old addresses (bookmarks, history) lead to the new ones.
const MovedToTrevs = () => <Navigate to={useLocation().pathname.replace(/^\/projects/, '/trevs') + useLocation().search} replace />;

const Page = ({ children }: { children: React.ReactNode }) => (
  <div className="flex-1 overflow-y-auto p-6">
    <div className="mx-auto max-w-3xl">{children}</div>
  </div>
);

export const router = createBrowserRouter([
  { path: '/video-frames/:notebookId/:outputId', element: <VideoFramesPage /> }, // for the server's headless browser, outside the app's frame
  {
    path: '/',
    element: <Layout />,
    children: [
      { index: true, element: <ChatPage /> }, // new chat; sending moves to /chat/:id
      { path: 'chat', element: <Navigate to="/" replace /> }, // old address of the new-chat page
      { path: 'chat/:conversationId', element: <ChatPage />, errorElement: <RouteError />, loader: loadChat },
      { path: 'trevs/:projectId/chat/:conversationId', element: <ChatPage />, errorElement: <RouteError />, loader: loadChat },
      { path: 'projects/*', element: <MovedToTrevs /> },
      { path: 'trevs', element: <ProjectsPage />, loader: () => (void queryClient.prefetchQuery(projectsQuery), null) },
      { path: 'trevs/:projectId', element: <ProjectPage />, loader: prefetchModels },
      { path: 'notebooks', element: <NotebooksPage />, loader: () => (void queryClient.prefetchQuery(notebooksQuery), null) },
      // a notebook has its own screen (no app sidebar): the workspace around the page or the chat
      {
        path: 'notebooks/:notebookId',
        element: <NotebookWorkspace />,
        loader: prefetchModels,
        children: [
          { index: true, element: <NotebookPage /> },
          { path: 'chat/:conversationId', element: <ChatPage />, errorElement: <RouteError />, loader: loadChat },
        ],
      },
      { path: 'generation', element: <GenerationPage /> },
      { path: 'generation/:boardId', element: <BoardPage /> },
      { path: 'agent', element: <AgentPage />, loader: prefetchModels },
      { path: 'chats', element: <Page children={<ChatsPage />} /> }, // Settings → Storage → All chats
      { path: 'agent/:conversationId', element: <ChatPage />, errorElement: <RouteError />, loader: loadChat },
      { path: 'models', element: <ModelsPage />, loader: prefetchModels },
      {
        path: 'usage',
        element: (
          <div className="flex-1 overflow-y-auto p-6">
            <div className="mx-auto max-w-6xl">
              <UsagePage />
            </div>
          </div>
        ),
      },
      { path: 'tools', element: <Navigate to="/tools/skills" replace /> },
      {
        path: 'tools/:tab',
        element: <ToolsPage />,
        loader: ({ params }) => (void (params.tab === 'mcp' ? queryClient.prefetchQuery(mcpQuery) : queryClient.prefetchQuery(skillsQuery)), null),
      },
      { path: 'mcp', element: <Navigate to="/tools/mcp" replace /> },
      { path: 'skills', element: <Navigate to="/tools/skills" replace /> },
      { path: 'skills/:name', element: <SkillDetail />, loader: () => (void queryClient.prefetchQuery(skillsQuery), null) },
      { path: 'skills/:name/edit', element: <SkillFormPage />, loader: () => (void queryClient.prefetchQuery(skillsQuery), null) },
      { path: 'new-skill', element: <SkillFormPage /> },
      { path: 'settings', element: <Navigate to="/settings/providers" replace /> },
      { path: 'settings/providers/:providerId', element: <ProviderDetailPage />, loader: () => (void queryClient.prefetchQuery(providersQuery), null) },
      { path: 'settings/:tab', element: <SettingsPage />, loader: () => (void queryClient.prefetchQuery(providersQuery), null) },
      { path: 'help', element: <HelpPage /> },
      { path: 'help/:section', element: <HelpSectionPage /> },
      { path: '*', element: <Navigate to="/" replace /> },
    ],
  },
]);
