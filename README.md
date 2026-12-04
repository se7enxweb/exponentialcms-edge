# @exponentialcms/edge

The [Exponential CMS](https://github.com/se7enxweb/exponential) on edge runtimes: **Cloudflare Workers**,
**Vercel** and **Netlify** edge functions and **Deno Deploy**, all on Web Request and Response. The webhook end point
as a `fetch` handler, query answers kept in the Cache API with their purge tags, tag purges for Cloudflare and
Netlify, and the tag header of a page. TypeScript, ESM and CommonJS, no runtime dependencies
(`@exponentialcms/client` is a peer).

> Status: 1.0.0, not published yet. Peer: `@exponentialcms/client` ^1.0.0.

```sh
npm install @exponentialcms/client @exponentialcms/edge
```

## Cloudflare Workers

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery, cloudflarePurgeTags, createEdgeHandler, withCdnTags } from '@exponentialcms/edge';

const PAGE = 'query ($alias: String!) { node(urlAlias: $alias) { name } }';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const client = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
    const handler = createEdgeHandler({
      client,
      webhook: {
        secret: env.EXPONENTIAL_WEBHOOK_SECRET,
        invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
      }, // POST /api/revalidate
      preview: {}, // GET /api/preview, /api/preview/exit
      fallback: async (req) => {
        const alias = new URL(req.url).pathname.slice(1);
        const { data, cacheTags } = await cachedQuery(client, PAGE, { alias }, {
          cache: caches.default, ttlSeconds: 300, siteaccess: 'site', request: req, waitUntil: (p) => ctx.waitUntil(p),
        });
        return withCdnTags(new Response(render(data), { headers: { 'Content-Type': 'text/html' } }), cacheTags, 'cloudflare', { request: req });
      },
    });
    return handler(request, ctx);
  },
};
```

## Netlify edge functions and Deno Deploy

```ts
// netlify/edge-functions/revalidate.ts
import { purgeCache } from '@netlify/functions';
import { exponentialWebhookFetch, netlifyPurge } from '@exponentialcms/edge';

export default exponentialWebhookFetch({ secret: Netlify.env.get('EXPONENTIAL_WEBHOOK_SECRET')!, invalidate: netlifyPurge(purgeCache) });
export const config = { path: '/api/revalidate' };

// Deno Deploy
import { cachedQuery } from 'npm:@exponentialcms/edge';
const cache = await caches.open('exponential');
Deno.serve((request) => /* cachedQuery(client, PAGE, vars, { cache, request }) ... */);
```

On Vercel, export the handlers from a route of the edge runtime (`export const runtime = 'edge'`), e.g.
`export const POST = exponentialWebhookFetch({ secret, invalidate })`.

## API

| Export | What it does |
| --- | --- |
| `exponentialWebhookFetch(options)` | `fetch(request)` handler of the webhook: raw body (1 MB, 413 beyond), signature, `invalidate(tags)` |
| `cachedQuery(client, document, variables, { cache, ttlSeconds, cacheKeyUrl, siteaccess, request, waitUntil })` | an answer from the Cache API (HIT), or from the site and stored with its tags (MISS); previews and signed-in requests BYPASS |
| `queryCacheKey(endpoint, document, variables, options)` | the GET Request used as cache key (SHA-256 of endpoint, siteaccess, document, sorted variables) |
| `isPrivateRequest(request)` | true with a preview cookie, an Authorization header or a session cookie |
| `cloudflarePurgeTags({ zoneId, apiToken, fetch, prefix })` | `invalidate` for Cloudflare: 30 tags per purge call, `success` checked |
| `netlifyPurge(purgeCache, extra?)` | `invalidate` on `purgeCache({ tags })` of `@netlify/functions` |
| `withCdnTags(response, tags, cdn, { request, prefix, fallbackMaxAge })` | a copy of the response with the tag header of the CDN |
| `createEdgeHandler({ client, webhook, preview, routes, fallback })` | a small router for the routes above and your own |
| `readBodyLimited(request, limit)` | a body up to `limit` bytes, or null |

## Security notes

- **Drafts and signed-in answers never reach a shared cache.** `cachedQuery` neither reads nor writes the cache for
  a request with the preview cookie, an `Authorization` header or a session cookie (`eZSESSID...`), nor with
  `bypass: true`; use an anonymous client for cached queries (the cache cannot see the client's credentials).
  `withCdnTags` gives a preview `Cache-Control: private, no-store` and no tags.
- **Cache keys** hash the endpoint, the siteaccess, the document and the variables (keys sorted), so two queries
  never share an entry. Answers with GraphQL errors are not stored.
- **Webhook bodies are read raw**, with a size limit, and the signature is checked before anything is purged.
- **Cloudflare**: the zone id is validated (32 hexadecimal characters) before it goes into the API address; the token
  is sent only in the Authorization header and never appears in an error message. Use a token with the Cache Purge
  permission of one zone only.
- **Tags are never cut**: when the tags of a page do not fit into one header, the page gets a short max-age instead.

See [docs/guide.md](docs/guide.md) for the longer how-to.

## License

GNU General Public License v2.0 or (at your option) any later version. Copyright (C) Exponential Foundation and 7x.
