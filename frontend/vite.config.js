import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import basicSsl from '@vitejs/plugin-basic-ssl';

// HTTPS=1 npm run dev  →  self-signed HTTPS dev server (needed for microphone
// access over LAN IPs, where getUserMedia requires a secure context).
const useHttps = /^(1|true|yes)$/i.test(process.env.HTTPS || '');

// Backend API target used by the dev/preview proxies. In production the backend
// serves the built app itself, or you can point VITE_API_BASE_URL at it.
const backendTarget =
  process.env.VITE_API_TARGET || process.env.BACKEND_URL || 'http://localhost:3001';

// Optional comma-separated hostnames allowed to access the dev server
// (Vite blocks unknown hosts as DNS-rebinding protection). LAN IP access
// works out of the box; this is only needed for custom domain names.
const allowedHosts = process.env.VITE_ALLOWED_HOSTS
  ? process.env.VITE_ALLOWED_HOSTS.split(',').map((h) => h.trim()).filter(Boolean)
  : undefined;

export default defineConfig({
  plugins: [react(), ...(useHttps ? [basicSsl()] : [])],
  server: {
    host: true, // listen on all interfaces (LAN access)
    port: 5173,
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true,
      },
    },
    watch: {
      // Network shares (UNC / mapped drives) don't support native fs events;
      // fall back to polling so Vite doesn't crash on `watch`.
      usePolling: true,
      interval: 500,
    },
    ...(allowedHosts ? { allowedHosts } : {}),
  },
  preview: {
    host: true,
    port: 4173,
    proxy: {
      '/api': {
        target: backendTarget,
        changeOrigin: true,
      },
    },
  },
});
