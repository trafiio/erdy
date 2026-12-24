import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

// one file for Node with @erdy/core inside; the npm dependencies stay outside
export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  publicDir: false,
  build: {
    ssr: 'src/main.ts',
    outDir: 'dist',
    target: 'node20',
    rollupOptions: { output: { entryFileNames: 'erdy.js', banner: '#!/usr/bin/env node' } },
  },
  ssr: { noExternal: ['@erdy/core'] },
})
