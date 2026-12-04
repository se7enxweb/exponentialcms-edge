# Errors and retries

**What this is.** Every error `@exponentialcms/edge` throws or answers with, which come from the client underneath,
and what is retried where. **When to use it.** Writing error handling, or reading an error in a platform log.

Quick example:

```ts
import { ExponentialError } from '@exponentialcms/client';
import { cachedQuery } from '@exponentialcms/edge';

export async function page(incoming: Request): Promise<Response> {
  try {
    const { data } = await cachedQuery(client, '{ siteaccess { name } }', undefined, { cache: edgeCache, siteaccess: 'site', request: incoming });
    return Response.json(data);
  } catch (error) {
    if (error instanceof ExponentialError) return new Response('The CMS is not available', { status: 503, headers: { 'Retry-After': '30' } });
    throw error;
  }
}
```

## Errors thrown when you set things up (programming mistakes)

All are `TypeError`, thrown synchronously (or by the first call of `cachedQuery`/`queryCacheKey`):

| Function | When |
|---|---|
| `cachedQuery` | neither `request` nor `bypass` given; `ttlSeconds` below 1 or not finite; an invalid `prefix` |
| `queryCacheKey` (and `cachedQuery`) | `siteaccess` not a string; `cacheKeyUrl` not `http(s)` |
| `exponentialWebhookFetch` | `limitBytes` not a positive integer; an empty `secret` |
| `cloudflarePurgeTags` | `zoneId` not 32 hexadecimal characters; empty or spaced `apiToken`; `batchSize` outside 1 to 30; negative `maxRetries` or `maxRetryDelayMs`; invalid `prefix`; no `fetch` |
| `netlifyPurge` | `purgeCache` not a function; invalid `prefix` |
| `createEdgeHandler` | a malformed route key; `preview` without `client` |
| `withCdnTags` | an invalid `prefix` (from the client's `applyCacheTags`) |

## Errors at run time

| Error | From | When | What to do |
|---|---|---|---|
| `ExponentialError` and subclasses | `@exponentialcms/client`, through `cachedQuery` | the CMS refused, failed or did not answer | answer 503, serve a fallback; see the client's errors guide |
| `CdnPurgeError` (`status`, `message`) | `cloudflarePurgeTags` | Cloudflare answered non-2xx or without `success: true` | inside the webhook: nothing, the CMS retries; check the token's permission |
| whatever `purgeCache` throws | `netlifyPurge` | Netlify refused | as above |
| `CacheTagOverflowError` | never thrown out of this package | too many tags: `cachedQuery` returns `BYPASS`, `withCdnTags` sets `no-store` | nothing |

`cachedQuery` never fails because of the cache: a failing `match` would throw, but a failing `put` is swallowed (the
answer is still returned).

## Retries

| Where | Retried | By whom |
|---|---|---|
| a query (`cachedQuery` -> `client.execute`) | network errors, timeouts, 502/503/504, short 429s | the client (`retry` option of `createClient`) |
| a Cloudflare purge call answered 429 | yes: after `Retry-After` (or 1, 2, 4 s), at most `maxRetries` (3), only when the wait is at most `maxRetryDelayMs` (10 s) | `cloudflarePurgeTags` |
| any other purge failure | no; the webhook answers 500 | the CMS resends the delivery (30 s, doubling to an hour, 8 times) |
| a webhook answered non-2xx | yes | the CMS |

Edge platforms limit how long a request may run. Keep the client's retries modest at the edge
(`retry: { attempts: 2, maxDelayMs: 2_000 }`) and `maxRetryDelayMs` below your platform's limit; the CMS's own
webhook retries are the safety net for purges.

## Answers of the handlers

| Handler | Status | Meaning |
|---|---|---|
| `exponentialWebhookFetch` | 204, 200, 400, 401, 405, 413, 500 | see [webhooks.md](webhooks.md) |
| preview routes | 307, 400, 401, 405, 503 | see [router.md](router.md) |
| `createEdgeHandler` | 405 with `Allow`, 404 (default fallback) | see [router.md](router.md) |
