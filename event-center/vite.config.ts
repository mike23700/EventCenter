import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    rollupOptions: {
      output: {
        // Bibliothèques à part : elles changent rarement, le navigateur les garde
        // en cache d'une mise à jour du site à l'autre (seul notre code est rechargé).
        manualChunks: {
          react: ['react', 'react-dom', 'react-router-dom'],
          icons: ['lucide-react'],
        },
      },
    },
  },
  server: {
    // 5174 : peut tourner en même temps que le site Node (5173).
    port: 5174,
    // Accessible depuis un téléphone du même réseau Wi-Fi (tests en local).
    host: true,
    // En développement, l'API Laravel (backend/, port 8000) est jointe via Vite :
    // le front garde des URL relatives (/api, /uploads) comme en production.
    // changeOrigin: false → l'en-tête Host reste celui du navigateur
    // (localhost:5173 ou l'IP du PC), sinon le contrôle d'origine de l'API
    // (anti-CSRF, backend/app/Http/Middleware/SameOriginWrites.php) refuse connexion et envois.
    proxy: {
      '/api': { target: 'http://localhost:8000', changeOrigin: false, xfwd: true },
      // /uploads : servi directement par Vite (fichiers dans public/uploads).
      // Liens courts /i/<code> : redirection faite par l'API (backend/app/Http/Controllers/ShortLinkController.php).
      '^/i/[A-Za-z0-9]+$': { target: 'http://localhost:8000', changeOrigin: false },
    },
  },
});
