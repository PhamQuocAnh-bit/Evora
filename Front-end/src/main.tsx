import { StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from 'react-router'
import { router } from './app/router'
import { FullPageLoader } from './components/layout/PageSkeleton'
import { ToastProvider } from './components/ui/Toast'
import { StoreProvider } from './data/store'
import './index.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <StoreProvider>
      <ToastProvider>
        <Suspense fallback={<FullPageLoader />}>
          <RouterProvider router={router} />
        </Suspense>
      </ToastProvider>
    </StoreProvider>
  </StrictMode>,
)
