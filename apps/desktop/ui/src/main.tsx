import './i18n';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter } from 'react-router-dom';
import { ThemedToaster } from '@/components/ui/themed-toaster';

import App from './App';
import { FocusCard } from '@/components/planner/FocusPin';
import './index.css';

const queryClient = new QueryClient({
  defaultOptions: {
    // Loopback HTTP and Tauri IPC stay available without an internet connection.
    // External integrations must choose their own connectivity policy.
    mutations: { networkMode: 'always', retry: false },
    queries: {
      networkMode: 'always',
      staleTime: 5_000,
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        {'__DEEPBLOCK_FOCUS_CARD__' in window ? <FocusCard /> : <App />}
        <ThemedToaster />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
