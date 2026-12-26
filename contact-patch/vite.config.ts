import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  server: { hmr: false, port: 5173, strictPort: true, watch: { ignored: ['**/shots/**', '**/.git/**'] } },
  build: { target: 'es2023', chunkSizeWarningLimit: 2000 },
  worker: { format: 'es' },
  test: { include: ['tests/**/*.test.ts'], testTimeout: 60000, pool: 'threads', maxWorkers: 2 },
} as any);
