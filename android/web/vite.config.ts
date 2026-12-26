import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [svelte()],
  build: {
    target: 'chrome110',
    outDir: '../app/src/main/assets/web',
    emptyOutDir: true,
    chunkSizeWarningLimit: 2000,
  },
});
