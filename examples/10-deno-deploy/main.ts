// Deno Deploy: one handler for Deno.serve, with caches.open() as the cache.
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { cachedQuery, createEdgeHandler, withCdnTags, type CacheLike } from '@exponentialcms/edge';
import { MemoryCache } from '../_mock/cache.js';
import { mockSite, show } from '../_mock/site.js';

// On Deno Deploy:
//   const cache = await caches.open('exponential');
//   const env = (name: string) => Deno.env.get(name) ?? '';
//   Deno.serve(handler);
const cache: CacheLike = new MemoryCache();
const env = (name: string): string => ({ EXPONENTIAL_URL: 'https://cms.example.com', EXPONENTIAL_WEBHOOK_SECRET: 'whsec' })[name] ?? '';

const site = mockSite({ operations: { Article: () => ({ data: { node: { name: 'Green lentil soup' } }, cacheTags: ['ez-all', 'c314', 'l870'] }) } });
const client = createClient({ url: env('EXPONENTIAL_URL'), siteaccess: 'site', fetch: site.fetch });

const handler = createEdgeHandler({
  client,
  webhook: {
    secret: env('EXPONENTIAL_WEBHOOK_SECRET'),
    // Deno's Cache API has no purge by tag: drop the whole cache, or keep entries short (ttlSeconds)
    invalidate: async () => {
      (cache as MemoryCache).entries.clear();
    },
  },
  fallback: async (request) => {
    const { data, cacheTags, cache: state } = await cachedQuery<{ node: { name: string } | null }>(
      client,
      'query Article($alias: String!) { node(urlAlias: $alias) { name } }',
      { alias: new URL(request.url).pathname.slice(1) },
      { cache, siteaccess: 'site', request, ttlSeconds: 60 },
    );
    const response = new Response(`<h1>${data.node?.name ?? ''}</h1>`, { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, max-age=60', 'X-Cache': state } });
    return withCdnTags(response, cacheTags, 'exponential', { request });
  },
});

const first = await handler(new Request('https://www.example.com/recipes/green-lentil-soup'));
const second = await handler(new Request('https://www.example.com/recipes/green-lentil-soup'));
show(first.headers.get('X-Cache'), second.headers.get('X-Cache'), second.headers.get('X-Exponential-Cache-Tags'));
assert.equal(first.headers.get('X-Cache'), 'MISS');
assert.equal(second.headers.get('X-Cache'), 'HIT');
assert.equal(second.headers.get('X-Exponential-Cache-Tags'), 'ez-all c314 l870');
