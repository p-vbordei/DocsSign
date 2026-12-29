import { api } from '../api/routes';
import type { CloudflareEnv } from '../db/index';

export default {
  async fetch(request: Request, env: CloudflareEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url);

    // 1. API routes
    if (url.pathname.startsWith('/api/') || url.pathname === '/api') {
      // Strip /api prefix for the router
      const apiPath = url.pathname.replace(/^\/api/, '') || '/';
      const apiRequest = new Request(new URL(apiPath + url.search, request.url), request);
      return api.fetch(apiRequest, env, ctx);
    }

    // 2. Static Assets (React Vite single-page application)
    if (env.ASSETS) {
      try {
        const response = await env.ASSETS.fetch(request);
        if (response.status === 404 && !url.pathname.includes('.')) {
          // SPA fallback to index.html
          return env.ASSETS.fetch(new Request(new URL('/index.html', request.url), request));
        }
        return response;
      } catch (e) {
        return new Response('Assets handler error: ' + (e as Error).message, { status: 500 });
      }
    }

    return new Response('DocsSign Edge Worker is Running. Visit /api/health for status.', {
      headers: { 'Content-Type': 'text/plain' },
    });
  },
};
