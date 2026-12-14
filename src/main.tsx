import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import './index.css'
import App from './App.tsx'
import { applyAppTheme, resolveInitialAppTheme } from './lib/appTheme'
import { isTauriRuntime } from './platform/runtime'

applyAppTheme(resolveInitialAppTheme())

const app = isTauriRuntime() ? (
  <HashRouter>
    <App />
  </HashRouter>
) : (
  <BrowserRouter>
    <App />
  </BrowserRouter>
)

createRoot(document.getElementById('root')!).render(app)
