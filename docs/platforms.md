# Platforms (deep dive): Cloudflare Workers, Vercel, Netlify, Deno Deploy

**What this is.** One section per edge platform: how to wire `@exponentialcms/edge` there, which cache and purge it
has, secrets, limits and pitfalls. **When to use it.** Deploying to that platform.

Quick example, the handler shape every platform accepts:

```ts
import { createEdgeHandler } from '@exponentialcms/edge';

const handler = createEdgeHandler({ fallback: () => new Response('hello from the edge') });
// Workers:  export default { fetch: handler }
// Deno:     Deno.serve(handler)
// Vercel:   export const GET = handler
// Netlify:  export default handler
```

## Overview

| | Cloudflare Workers | Deno Deploy | Netlify edge functions | Vercel edge functions |
|---|---|---|---|---|
| handler | `export default { fetch(request, env, ctx) }` | `Deno.serve(handler)` | `export default handler` + `config.path` | `export const GET/POST` (`runtime = 'edge'`) |
| cache for `cachedQuery` | `caches.default` (routes of a zone) | `await caches.open(name)` | none: `bypass` | none: `bypass` |
| purge by tag | `cloudflarePurgeTags` | none (TTL, or delete by key) | `netlifyPurge(purgeCache)` | your CDN's API |
| page tag header | `Cache-Tag` | `X-Exponential-Cache-Tags` (for your own proxy) | `Netlify-Cache-Tag` | whatever your CDN reads |
| work after the response | `ctx.waitUntil` | none needed | platform-specific | platform-specific |
| secrets | `wrangler secret put` -> `env` | project settings -> `Deno.env` | site settings -> `Netlify.env` | project settings -> `process.env` |

Platforms change; check their current documentation for the Cache API and purge features of your plan.

## Cloudflare Workers

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery, cloudflarePurgeTags, createEdgeHandler, type CacheLike, type ExecutionContextLike } from '@exponentialcms/edge';

interface Env {
  EXPONENTIAL_URL: string;
  EXPONENTIAL_WEBHOOK_SECRET: string;
  CF_ZONE_ID: string;
  CF_API_TOKEN: string;
}
declare const caches: { default: CacheLike };

const PAGE = 'query Page($alias: String!) { node(urlAlias: $alias) { name } }';

export default {
  async fetch(incoming: Request, bindings: Env, context: ExecutionContextLike): Promise<Response> {
    const site = createClient({ url: bindings.EXPONENTIAL_URL, siteaccess: 'site' });
    return createEdgeHandler({
      client: site,
      webhook: {
        secret: bindings.EXPONENTIAL_WEBHOOK_SECRET,
        invalidate: cloudflarePurgeTags({ zoneId: bindings.CF_ZONE_ID, apiToken: bindings.CF_API_TOKEN }),
      },
      preview: {},
      fallback: async (req) => {
        const { data } = await cachedQuery<{ node: { name: string } | null }>(site, PAGE, { alias: new URL(req.url).pathname.slice(1) }, {
          cache: caches.default,
          siteaccess: 'site',
          request: req,
          ttlSeconds: 300,
          waitUntil: (p) => context.waitUntil(p),
        });
        return new Response(data.node?.name ?? 'Not found', { status: data.node ? 200 : 404 });
      },
    })(incoming, context);
  },
};
```

(`declare const caches` stands in for `@cloudflare/workers-types`.)

Set up:

```bash
wrangler secret put EXPONENTIAL_WEBHOOK_SECRET
wrangler secret put CF_API_TOKEN
# wrangler.toml: [vars] EXPONENTIAL_URL = "https://cms.example.com", CF_ZONE_ID = "<32 hex>"; a route on your zone
```

Notes:

- **The Cache API works on routes of a zone only.** On `*.workers.dev` it stores nothing; every query is a `MISS`.
- **A Worker's own responses are not edge-cached.** The cached unit is the query answer in the Cache API. Pages are
  rebuilt from cached answers on every request, which is cheap.
- **Purge token**: an API token with *Zone > Cache Purge* for this zone only, never the global API key.
- **Batches**: `cloudflarePurgeTags` sends at most 30 tags per call (lower `batchSize` if your plan allows fewer)
  and retries 429 after `Retry-After`.
- **`waitUntil`** keeps the visitor from waiting for the cache write.
- Creating the client and handler per request is fine (no connection, no state); keep them at module level if you
  prefer, built from `env` on the first request.

## Deno Deploy

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery, createEdgeHandler } from '@exponentialcms/edge';

declare const Deno: { env: { get(name: string): string | undefined }; serve(handler: (request: Request) => Promise<Response>): void };
declare const caches: { open(name: string): Promise<{ match(r: Request): Promise<Response | undefined>; put(r: Request, s: Response): Promise<void>; delete(r: Request): Promise<boolean> }> };

const cache = await caches.open('exponential');
const site = createClient({ url: Deno.env.get('EXPONENTIAL_URL') ?? '', siteaccess: 'site' });

Deno.serve(createEdgeHandler({
  client: site,
  webhook: { secret: Deno.env.get('EXPONENTIAL_WEBHOOK_SECRET') ?? '', invalidate: () => undefined },
  fallback: async (incoming) => {
    const { data } = await cachedQuery(site, '{ siteaccess { name } }', undefined, { cache, siteaccess: 'site', request: incoming, ttlSeconds: 60 });
    return Response.json(data);
  },
}));
```

(The two `declare` lines stand in for Deno's own types; in Deno, import with `npm:` specifiers.)

Notes:

- Deno's Cache API has **no purge by tag**. Keep `ttlSeconds` at what editors accept, or delete known keys in
  `invalidate` (`cache.delete(await queryCacheKey(...))`) for the few queries that matter.
- An empty webhook secret throws when the handler is made: set the secret before deploying the route.

## Netlify edge functions

```ts
import { exponentialWebhookFetch, netlifyPurge } from '@exponentialcms/edge';

// netlify/edge-functions/revalidate.ts, with: import { purgeCache } from '@netlify/functions';
export default exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET, // Netlify.env.get('EXPONENTIAL_WEBHOOK_SECRET') on Netlify
  invalidate: netlifyPurge(purgeCache),
});
export const config = { path: '/api/revalidate' };
```

- Tag pages with `withCdnTags(response, tags, 'netlify')` (`Netlify-Cache-Tag`); `netlifyPurge` purges those tags.
- All tags of one event go in one `purgeCache` call. Outside Netlify, pass `extra: { siteID, token }`.
- There is no Cache API for query answers: use `cachedQuery` with `bypass: true` (or call the client directly) and
  let Netlify's CDN keep whole pages by `Cache-Control` and tags.

## Vercel edge functions

```ts
import { exponentialWebhookFetch, withCdnTags } from '@exponentialcms/edge';

export const runtime = 'edge';
declare function revalidateTag(tag: string): void; // next/cache, or your CDN's purge

export const POST = exponentialWebhookFetch({
  secret: process.env['EXPONENTIAL_WEBHOOK_SECRET'] ?? 'set-me',
  invalidate: async (tags) => {
    // call your CDN's purge API, or revalidateTag() of Next.js for each tag
    tags.forEach(revalidateTag);
  },
});

export async function GET(incoming: Request): Promise<Response> {
  const { data, cacheTags } = await client.execute('{ siteaccess { name } }');
  return withCdnTags(Response.json(data, { headers: { 'Cache-Control': 'public, s-maxage=300' } }), cacheTags, 'exponential', { request: incoming });
}
```

- There is no Cache API for query answers: call the client directly, or `cachedQuery` with `bypass: true`.
- With Next.js on Vercel, `@exponentialcms/next` integrates with Next's own cache and `revalidateTag`.

## Choosing a platform

| You need | Choose |
|---|---|
| query answers cached at the edge with exact tag purges | Cloudflare Workers on a zone |
| simple edge rendering with short TTLs | Deno Deploy |
| a static or hybrid site on Netlify with tag purges of pages | Netlify edge functions + `withCdnTags(..., 'netlify')` |
| Next.js | Vercel with `@exponentialcms/next`; this package for the webhook route |
