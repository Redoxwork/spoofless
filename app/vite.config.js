import { defineConfig } from 'vite';
import { nodePolyfills } from 'vite-plugin-node-polyfills';

// base './' so the build works on GitHub Pages under /spoofless/.
export default defineConfig({
  base: './',
  plugins: [nodePolyfills({ include: ['buffer', 'process', 'crypto', 'stream', 'util', 'events'] })],
  build: { target: 'es2022', chunkSizeWarningLimit: 8000 },
  optimizeDeps: { esbuildOptions: { target: 'es2022' } },
});
