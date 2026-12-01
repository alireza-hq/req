import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './app/App'
import './styles/theme.css'
import './styles/controls.css'
import './styles/shell.css'
import './styles/sidebar.css'
import './styles/requests.css'
import './styles/responses.css'
import './styles/storage.css'
import './styles/environments.css'
import './styles/portability.css'

const root = document.getElementById('root')
if (!root) throw new Error('Req requires an application root')

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
