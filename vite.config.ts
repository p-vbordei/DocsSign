import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { api } from './src/api/routes';
import { initDatabase } from './src/db/init';

// Auto-seed/ensure local database on dev startup
initDatabase().catch(console.error);

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'hono-edge-api-dev',
      configureServer(server) {
        server.middlewares.use(async (req, res, next) => {
          if (req.url && (req.url.startsWith('/api/') || req.url === '/api')) {
            const host = req.headers.host || 'localhost:3000';
            const fullUrl = `http://${host}${req.url}`;
            const apiPath = req.url.replace(/^\/api/, '') || '/';

            const chunks: Buffer[] = [];
            req.on('data', (chunk) => chunks.push(Buffer.from(chunk)));
            req.on('end', async () => {
              const body = (req.method !== 'GET' && req.method !== 'HEAD' && chunks.length > 0)
                ? Buffer.concat(chunks)
                : undefined;

              const headers = new Headers();
              for (const [k, v] of Object.entries(req.headers)) {
                if (v) {
                  if (Array.isArray(v)) {
                    v.forEach((val) => headers.append(k, val));
                  } else {
                    headers.set(k, v);
                  }
                }
              }

              const webReq = new Request(new URL(apiPath, fullUrl), {
                method: req.method,
                headers,
                body,
              });

              try {
                const webRes = await api.fetch(webReq);
                res.statusCode = webRes.status;
                webRes.headers.forEach((v, k) => {
                  res.setHeader(k, v);
                });
                const arrayBuffer = await webRes.arrayBuffer();
                res.end(Buffer.from(arrayBuffer));
              } catch (err) {
                console.error('API Error:', err);
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json');
                res.end(JSON.stringify({ error: (err as Error).message }));
              }
            });
            return;
          }
          next();
        });
      },
    },
  ],
  server: {
    port: 3333,
    host: '0.0.0.0',
  },
  build: {
    outDir: 'dist',
  },
});
