import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

const root = document.getElementById('root')
if (!root) throw new Error('Req requires an application root')

createRoot(root).render(
  <StrictMode>
    <main>Req</main>
  </StrictMode>,
)
