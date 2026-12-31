import {build as esbuild} from 'esbuild';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'bundle-edge-worker',
      apply: 'build',
      async closeBundle(error?: Error): Promise<void> {
        if (error) return;
        const cfWorkerEntry = path.resolve(__dirname, 'cloudflare-worker.ts');
        const cfOutDir = path.resolve(__dirname, 'dist-cf');
        if (fs.existsSync(cfWorkerEntry)) {
          fs.mkdirSync(cfOutDir, {recursive: true});
          await esbuild({
            entryPoints: [cfWorkerEntry],
            outfile: path.join(cfOutDir, '_worker.js'),
            bundle: true,
            format: 'esm',
            platform: 'browser',
            target: 'es2022',
            minify: true,
          });
        }
      },
    },
  ],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, '.'),
    },
  },
});
