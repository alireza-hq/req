import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import manifest from './package.json' with { type: 'json' }

export default defineConfig({
  plugins: [react(), tailwindcss()],
  define: { __REQ_VERSION__: JSON.stringify(manifest.version) },
  clearScreen: false,
  optimizeDeps: {
    entries: ['index.html'],
    include: ['monaco-editor/editor/contrib/suggest/browser/suggestController'],
  },
  server: {
    host: '127.0.0.1',
    port: 1420,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/.local/**', '**/.pnpm-store/**'] },
  },
})
