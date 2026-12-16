import { defineConfig } from 'vite';
import { apiMiddleware } from './server/api.js';

// Port is fixed so .claude/launch.json (the Claude app's browser preview) can find it.
// The /api routes (parsing + compute port) run inside the same server, so one `npm run dev` starts everything.
// `npm run build:standalone` makes the hosted demo in dist-standalone/: no server, rules parser, mock engine.
export default defineConfig(({ mode }) => {
  const standalone = mode === 'standalone';
  return {
    base: standalone ? './' : '/',
    define: { __STANDALONE__: JSON.stringify(standalone) },
    build: { outDir: standalone ? 'dist-standalone' : 'dist' },
    server: { port: 5174, strictPort: true },
    preview: { port: 5174 },
    plugins: [{
      name: 'drone-api',
      configureServer: (server) => { server.middlewares.use(apiMiddleware()); },
      configurePreviewServer: (server) => { server.middlewares.use(apiMiddleware()); },
    }],
  };
});
