import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import App from './App'
import { dashboardPollIntervals, dashboardRetryPolicy } from './hooks/dashboardQueryConfig'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchInterval: dashboardPollIntervals.default,
      retry: dashboardRetryPolicy.default,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <App />
    </QueryClientProvider>
  </StrictMode>,
)
