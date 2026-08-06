import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  // Self-hosted production (nginx/nginx.conf) mounts this portal under /admin/,
  // which is why the default base is '/admin/'. The Render static site instead
  // serves the portal on its own domain root and sets ADMIN_BASE_PATH='/' in its
  // build environment, so the same codebase builds asset URLs without the prefix
  // and needs only the standard '/* -> /index.html' SPA rewrite.
  base: process.env.ADMIN_BASE_PATH || '/admin/',
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      '/api': {
        target: 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    minify: true,
    target: 'es2020',
    rollupOptions: {
      output: {
        // Split the stable framework runtime so app code changes
        // do not bust the long-term cached vendor bundle.
        manualChunks(id) {
          if (/node_modules[\\/](react|react-dom|scheduler)[\\/]/.test(id)) {
            return 'vendor';
          }
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
  },
})
