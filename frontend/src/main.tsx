import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import App from './App'
import { useLang } from './i18n'
import { AuthProvider } from './auth'
import { ToastProvider } from './components/ui'
import './styles/app.css'
import './styles/i18n.css'

/** Remount the tree on language change so every label, date and number re-renders in the new language. */
function LangRoot() { const l = useLang(); return <React.Fragment key={l}><App /></React.Fragment> }

const qc = new QueryClient({ defaultOptions: { queries: { retry: 1, refetchOnWindowFocus: false, staleTime: 30_000, placeholderData: (prev: unknown) => prev } } })
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <ToastProvider><AuthProvider><LangRoot /></AuthProvider></ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </React.StrictMode>,
)
