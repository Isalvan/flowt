import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { registerSW } from 'virtual:pwa-register'
import { LazyDocsView } from './components/docs/LazyDocsView'
import { LANDING_URL, shouldOpenLanding } from './utils/landing'

import { isNativeApp } from './native/platform'
import { startErrors } from './utils/errors'

startErrors(import.meta.env.VITE_SENTRY_DSN, import.meta.env.VITE_RELEASE)

// The app ships its files inside the APK and updates through new builds: only the web uses
// the service worker, which would otherwise keep serving an older cached build.
if (isNativeApp()) {
  void import('./native/shell').then(({ startNativeShell }) => startNativeShell())
} else {
  // Register service worker for PWA automatic updates
  registerSW({ immediate: true })
}

const isDocsRoute = window.location.pathname === '/docs';

if (shouldOpenLanding()) {
  window.location.replace(LANDING_URL);
} else {
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      {isDocsRoute ? (
        <Suspense fallback={<div className="grid min-h-screen place-items-center bg-page text-ink-soft" role="status">Cargando documentación…</div>}>
          <LazyDocsView />
        </Suspense>
      ) : <App />}
    </StrictMode>,
  )
}
