// Vite settings. Vite is the tool that serves the game while we work on it
// and packs it into a folder (dist/) that can be put on a web server.
import { defineConfig } from 'vite';

export default defineConfig({
  // './' makes the built files use relative paths, so the game also works
  // when it lives in a sub-folder (GitHub Pages does this).
  base: './',

  server: {
    port: 5173,
    strictPort: true, // fail instead of silently picking another port
    host: true, // also reachable from a phone on the same Wi-Fi
  },
});
