# Examples

**What this is.** Runnable programs that cover every public export of `@exponentialcms/edge`. Each runs on Node
against the mock CMS of [`_mock/site.ts`](_mock/site.ts) and the platform stand-ins of [`_mock/cache.ts`](_mock/cache.ts)
(an in-memory Cache API, the Cloudflare purge API, Netlify's `purgeCache`, a Worker's `ctx`), asserts what it does,
and runs in CI. **When to use it.** Copy the one closest to your need.

Quick example, run them all:

```bash
npm ci && npm run build && npm run examples
```

One by number: `npm run examples -- 06`.

| # | Example | Shows |
|---|---|---|
| 01 | [quickstart-worker](01-quickstart-worker/) | a Worker: `createEdgeHandler`, `cachedQuery`, `cloudflarePurgeTags`; MISS, HIT, purge, MISS |
| 02 | [cached-query](02-cached-query/) | `cachedQuery`, `CachedQueryOptions`, `CachedQueryResult`, `CacheLike`; what is stored; `waitUntil`; guards |
| 03 | [cache-keys](03-cache-keys/) | `queryCacheKey`: what shares an entry and what does not |
| 04 | [private-requests](04-private-requests/) | `isPrivateRequest`; previews and sessions bypass the cache |
| 05 | [webhook-fetch](05-webhook-fetch/) | `exponentialWebhookFetch`, `WebhookFetchOptions`, `DEFAULT_BODY_LIMIT`; every status |
| 06 | [cloudflare-purge](06-cloudflare-purge/) | `cloudflarePurgeTags`, `CloudflarePurgeOptions`, `CdnPurgeError`; batches, 429, refusals |
| 07 | [netlify-purge](07-netlify-purge/) | `netlifyPurge`, `NetlifyPurgeCacheLike`; prefix, extra |
| 08 | [cdn-tags](08-cdn-tags/) | `withCdnTags`, `CdnTagOptions`; each CDN; private, non-2xx, overflow |
| 09 | [edge-router](09-edge-router/) | `createEdgeHandler`, `EdgeHandlerOptions`, `EdgeRouteHandler`, `ExecutionContextLike`; routes, 405, previews, fallback |
| 10 | [deno-deploy](10-deno-deploy/) | the package on Deno Deploy |
| 11 | [vercel-and-netlify-edge](11-vercel-and-netlify-edge/) | edge functions of Vercel and Netlify |
| 12 | [multi-site-prefixes](12-multi-site-prefixes/) | several sites in one zone: prefixes and key bases |

## On a real platform

Each example marks the stand-ins: replace `MemoryCache` with `caches.default` (Cloudflare) or
`await caches.open('exponential')` (Deno), drop `fetch: cloudflare.fetch` from `cloudflarePurgeTags`, drop
`fetch: site.fetch` from `createClient`, and read secrets from the platform (`env.*`).

## How they are checked

`npm run examples` compiles `examples/**/*.ts` (strict) and runs each `main.js`; a pass is exit code 0. The code
blocks of these READMEs are type-checked by `npm run docs:check`.
