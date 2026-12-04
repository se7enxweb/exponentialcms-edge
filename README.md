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
import { cachedQuery, cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';

const PAGE = 'query ($alias: String!) { node(urlAlias: $alias) { name } }';

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const client = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
    const handler = createEdgeHandler({
      client,
      webhook: {
        secret: env.EXPONENTIAL_WEBHOOK_SECRET,
        invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN, prefix: 'site_' }),
      }, // POST /api/revalidate
      preview: {}, // GET and HEAD /api/preview, /api/preview/exit
      fallback: async (req) => {
        const alias = new URL(req.url).pathname.slice(1);
        const { data } = await cachedQuery(client, PAGE, { alias }, {
          cache: caches.default,
          siteaccess: 'site', // required: part of the key
          request: req, // required: previews and sessions bypass the cache
          prefix: 'site_', // the same prefix as the purge
          ttlSeconds: 300,
          waitUntil: (p) => ctx.waitUntil(p),
        });
        return new Response(render(data), { headers: { 'Content-Type': 'text/html' } });
      },
    });
    return handler(request, ctx);
  },
};
```

What is cached where: a response that a Worker builds itself is **not** kept in Cloudflare's edge cache (the cache in
front of the zone keeps what the origin answers, not what a Worker returns). The cached part here is the Cache API
entry of each query, which `cloudflarePurgeTags` purges by tag. Tag headers on a page (`withCdnTags`) matter for
pages that a CDN does keep: answers of a proxied origin, or a platform that caches function responses.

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
Deno.serve((request) => /* cachedQuery(client, PAGE, vars, { cache, siteaccess: 'site', request }) ... */);
```

On Vercel, export the handlers from a route of the edge runtime (`export const runtime = 'edge'`), e.g.
`export const POST = exponentialWebhookFetch({ secret, invalidate })`.

## API

| Export | What it does |
| --- | --- |
| `exponentialWebhookFetch(options)` | `fetch(request)` handler of the webhook: raw body (1 MB, 413 beyond), signature over the bytes, `invalidate(tags)`; 500 when `invalidate` fails (`onError`) |
| `cachedQuery(client, document, variables, { cache, siteaccess, request, keyParts, prefix, ttlSeconds, cacheKeyUrl, bypass, waitUntil })` | an answer from the Cache API (HIT), or from the site and stored with its tags (MISS); previews, signed-in requests and `bypass` give BYPASS |
| `queryCacheKey(endpoint, document, variables, { siteaccess, keyParts, cacheKeyUrl })` | the GET Request used as cache key |
| `isPrivateRequest(request)` | true with a preview cookie, an Authorization header or a session cookie |
| `cloudflarePurgeTags({ zoneId, apiToken, fetch, prefix, batchSize, maxRetries, maxRetryDelayMs })` | `invalidate` for Cloudflare: 30 tags per call, `success` checked, 429 retried after Retry-After |
| `netlifyPurge(purgeCache, { prefix, extra })` | `invalidate` on `purgeCache({ tags })` of `@netlify/functions` |
| `withCdnTags(response, tags, cdn, { request, prefix, overflowCacheControl })` | a copy of the response tagged for the CDN (`applyCacheTags`), or made private (`makePrivate`) |
| `createEdgeHandler({ client, webhook, preview, routes, fallback })` | a small router for the routes above and your own |

## Security notes

- **Drafts and signed-in answers never reach a shared cache.** `cachedQuery` requires `request` (or `null` without a
  visitor) or `bypass`, so a forgotten request cannot cache a draft; it neither reads nor writes the cache for a
  request with the preview cookie, an `Authorization` header or a session cookie (`eZSESSID...`). Use an anonymous
  client for cached queries (the cache cannot see the client's credentials). `withCdnTags` makes such a request's
  response private: `private, no-store`, no tag header, no CDN cache header, `Vary: Cookie`.
- **Cache keys** hash the endpoint, the `siteaccess` (required: the client keeps it private), the `keyParts` (pass the
  client's `acceptLanguage`, custom headers and the content language), the document and the variables (keys sorted).
  Answers with GraphQL errors, and answers whose tags do not fit into one header (no purge could reach them), are not
  stored.
- **The prefix in one place**: with several sites in one zone, give the same `prefix` to `cachedQuery`,
  `withCdnTags` and the purge function (`cloudflarePurgeTags`, `netlifyPurge`), and leave the receiver's `tagPrefix`
  empty, or the purge names doubly prefixed tags.
- **Webhook bodies are read raw**, with a size limit, and the signature is checked over the exact bytes.
- **Cloudflare**: the zone id is validated (32 hexadecimal characters) before it goes into the API address; the token
  is sent only in the Authorization header and never appears in an error message. Use a token with the Cache Purge
  permission of one zone only.
- **Tags are never cut**: tags that do not fit into one header give `no-store` (opt in to a short public max-age with
  `overflowCacheControl`).

See [docs/guide.md](docs/guide.md) for the longer how-to.

## License

GNU General Public License v2.0 or (at your option) any later version. Copyright (C) Exponential Foundation and 7x.
