import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from 'react-router/dom';
import 'katex/dist/katex.min.css';
import '@/index.css';
import { queryClient } from '@/api/queries.ts';
import { installDownloadInterceptor } from '@/lib/download.ts';
import { router } from '@/router.tsx';

installDownloadInterceptor();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </StrictMode>,
);
