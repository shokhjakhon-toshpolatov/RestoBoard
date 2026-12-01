import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // host: listen on the LAN too, not only localhost. allowedHosts: let shared links through (VS Code port
  // forwarding, ngrok, Cloudflare tunnels); Vite otherwise answers "Blocked request" to any non-localhost host.
  server: {
    port: 5173, host: true,
    allowedHosts: ['.devtunnels.ms', '.ngrok-free.app', '.ngrok.io', '.ngrok.app', '.trycloudflare.com', '.loca.lt'],
    proxy: { '/api': 'http://localhost:8000' },
  },
  build: { outDir: 'dist', emptyOutDir: true, rollupOptions: { output: { manualChunks: { recharts: ['recharts'], react: ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query'] } } } },
})
