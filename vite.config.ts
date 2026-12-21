import { defineConfig } from 'vite'
export default defineConfig({
  build: {
    outDir: process.env.NEXO_VALIDATION === '1' ? 'tmp/build' : 'dist',
    target: 'es2022',
    sourcemap: false,
    rollupOptions: {
      output: { manualChunks: { react: ['react', 'react-dom/client'], validation: ['zod'] } },
    },
  },
  esbuild: { jsx: 'automatic' },
})
