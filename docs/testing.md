# Testing with the mock

**What this is.** How to test edge code that uses `@exponentialcms/edge` on Node, without a platform and without a
site: a mock CMS, an in-memory Cache API, a fake Cloudflare API, a fake `purgeCache`, a fake execution context.
**When to use it.** Unit tests, CI, and trying the package before deploying.

Quick example:

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery, type CacheLike } from '@exponentialcms/edge';

const entries = new Map<string, Response>();
const memory: CacheLike = { match: async (k) => entries.get(k.url)?.clone(), put: async (k, r) => void entries.set(k.url, r.clone()) };
const site = createClient({
  url: 'https://cms.test',
  fetch: async () => new Response(JSON.stringify({ data: { ok: true } }), { headers: { 'Content-Type': 'application/json', 'X-Exponential-Cache-Tags': 'ez-all c1' } }),
});
const first = await cachedQuery(site, '{ ok }', undefined, { cache: memory, siteaccess: '', request: null });
const second = await cachedQuery(site, '{ ok }', undefined, { cache: memory, siteaccess: '', request: null });
// first.cache === 'MISS', second.cache === 'HIT'
```

## Why it works on Node

Everything in this package runs on Web `Request`, `Response`, `Headers`, `fetch` and Web Crypto, which Node 20+ has.
Every platform piece is a parameter: the cache (`cache`), the purge API (`fetch` of `cloudflarePurgeTags`,
`purgeCache` of `netlifyPurge`), waiting (`sleep`), work after the response (`waitUntil`, the context of the router).
Tests pass stand-ins; nothing global is patched.

## The stand-ins of the examples

Copy them from [`examples/_mock`](../examples/_mock) (they are part of the examples, not of the package):

| File | Export | Stands for |
|---|---|---|
| `site.ts` | `mockSite({ operations })` | the CMS: answers by operation name with data, errors, statuses and cache tags; records requests |
| `cache.ts` | `MemoryCache` | `caches.default` / `caches.open()`; `purgeTags(tags)` does what a Cloudflare tag purge does |
| `cache.ts` | `fakeCloudflare(cache?, script?)` | `api.cloudflare.com`'s purge end point; `script` makes calls answer 429 or 403 in turn |
| `cache.ts` | `fakeNetlify()` | `purgeCache` of `@netlify/functions`, recording calls |
| `cache.ts` | `fakeContext()` | a Worker's `ctx`: `waitUntil` collects, `settle()` awaits |

## What to test

| Concern | How |
|---|---|
| a second request is a `HIT` | two calls of `cachedQuery`; `mockSite().requests.length` stays 1 |
| previews are never cached | a request with `Cookie: exp_preview=...`: `BYPASS`, `cache.entries.size === 0` |
| keys separate what they must | `queryCacheKey` with different siteaccesses or key parts gives different URLs |
| a webhook purges the right tags | sign a body with `signWebhook` of the client, send it to the handler, check `fakeCloudflare().calls` |
| a failed purge makes a retry | `fakeCloudflare(undefined, [403])`: the handler answers 500 and `onError` was called |
| 429 handling | `fakeCloudflare(undefined, [429])` with `sleep` recording waits |
| private pages | `withCdnTags` with a session cookie: `private, no-store`, no `Cache-Tag` |

A signed webhook request in a test:

```ts
import { signWebhook } from '@exponentialcms/client';

async function signed(event: Record<string, unknown>, secret: string): Promise<Request> {
  const body = JSON.stringify({ data: { contentEvent: { id: 'e1', time: new Date().toISOString(), ...event } }, extensions: { schema: 'exp-graphql-webhook/1', webhook: 'test', delivery: crypto.randomUUID(), attempt: 1 } });
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request('https://edge.test/api/revalidate', {
    method: 'POST',
    body,
    headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook(secret, ts, body) },
  });
}
```

## Local platform runs

For a run on the real runtime: `wrangler dev` (Cloudflare; note that `caches.default` behaves like on
`workers.dev`, so expect `MISS`es), `deno run` / `deno serve` (Deno), `netlify dev` (Netlify), `vercel dev`
(Vercel).

## Contract tests

`npm run test:contract` runs `cachedQuery` against a real demo or test site (`EXPONENTIAL_CONTRACT_URL`; never
production), read-only: a `MISS` with real tags, then a `HIT` with the same data and tags.
