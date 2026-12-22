import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths, so the build works from the site's sub-path
  // (aziel118.github.io/Void-Monument-WebXR/) as well as anywhere else.
  base: './',
  server: {
    // Allows the dev server to be reached through a Cloudflare quick tunnel
    // (a random *.trycloudflare.com hostname each time) for sharing outside
    // the local network. Vite otherwise rejects requests whose Host header
    // isn't localhost, as a DNS-rebinding protection.
    allowedHosts: ['.trycloudflare.com'],
  },
  build: {
    // three.js alone is over Vite's default 500 kB warning size.
    chunkSizeWarningLimit: 1200,
  },
});
