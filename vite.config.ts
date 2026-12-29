import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { fileURLToPath } from 'node:url'

// В обычную сборку не должны попадать ни исходный JSON, ни PDF.
export default defineConfig(({ mode }) => {
  const standalone = mode === 'offline'
  return {
    plugins: [react(), ...(standalone ? [viteSingleFile()] : [])],
    resolve: {
      alias: {
        '@gateway': fileURLToPath(
          new URL(standalone ? './frontend/offline.ts' : './frontend/api.ts', import.meta.url),
        ),
      },
    },
    build: { target: 'es2022', outDir: standalone ? 'offline' : 'dist' },
    server: { proxy: { '/api': 'http://127.0.0.1:3000' } },
  }
})
