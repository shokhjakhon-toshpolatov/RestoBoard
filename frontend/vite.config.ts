import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 5173, proxy: { '/api': 'http://localhost:8000' } },
  build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { output: { manualChunks: { recharts: ['recharts'], react: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'] } } } },
})
