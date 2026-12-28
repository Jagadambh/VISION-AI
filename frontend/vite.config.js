import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// In development, /api requests proxy to the local Flask server so
// production builds never hardcode localhost URLs.
const devApiTarget = process.env.VITE_DEV_PROXY_TARGET || 'http://127.0.0.1:5000';

export default defineConfig({
  plugins: [react()],
  server: {
    host: true,
    port: 5173,
    allowedHosts: true,
    proxy: {
      '/api': {
        target: devApiTarget,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ''),
      },
    },
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
  },
});
