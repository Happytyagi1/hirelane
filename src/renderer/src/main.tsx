import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@fontsource-variable/inter'
import './styles/tokens.css'
import './styles/base.css'
import './styles/shell.css'
import './styles/apply.css'
import './styles/lists.css'
import './styles/forms.css'
import { App } from './App'
import { AppDataProvider } from './lib/store'
import { toast, errorText } from './lib/toast'

async function start(): Promise<void> {
  if (import.meta.env.DEV && !window.hirelane) {
    const { installMock } = await import('./dev/mock')
    installMock()
  }
  window.addEventListener('unhandledrejection', (event) => toast.error(errorText(event.reason)))

  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <AppDataProvider>
        <App />
      </AppDataProvider>
    </StrictMode>
  )
}

void start()
