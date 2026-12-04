# Performance

**What this is.** What `@exponentialcms/edge` costs, what it saves, and how to tune TTLs, keys, writes and purges.
**When to use it.** Pages are slow, the CMS is busy, or you plan capacity.

Quick example, a write that does not delay the visitor:

```ts
import { cachedQuery } from '@exponentialcms/edge';

await cachedQuery(client, '{ siteaccess { name } }', undefined, {
  cache: edgeCache, siteaccess: 'site', request, ttlSeconds: 3600,
  waitUntil: (p) => ctx.waitUntil(p), // the cache write runs after the response
});
```

## Costs per request

| Step | Cost |
|---|---|
| key | one SHA-256 of a small JSON (Web Crypto), microseconds |
| `HIT` | one `cache.match` and a JSON parse; no request to the CMS |
| `MISS` | the CMS request (milliseconds to tens of milliseconds, see the CMS's own numbers) plus one `cache.put` |
| `BYPASS` | the CMS request only |

The CMS answers an ad-hoc query in about 50 ms and a cached persisted query in about 1 ms (its own benchmark). A `HIT`
at the edge costs the CMS nothing and saves the round trip from the edge to the CMS, often the largest part.

## Tuning

1. **TTL**: with working webhook purges, set `ttlSeconds` high (an hour or a day); the purge keeps entries correct.
   Without purges, it is your staleness budget.
2. **`waitUntil`**: always on Workers, so a `MISS` does not wait for the write.
3. **Few, stable keys**: put only what changes the answer in `keyParts`. A raw `Accept-Language` or a timestamp in a
   key gives every visitor their own entry and a hit rate of zero.
4. **Persisted queries**: a `MISS` that the CMS answers from its own response cache is cheap; see the client's
   documentation on `persisted()`. (`cachedQuery` calls `execute()`, so pass the query text.)
5. **One query per page fragment**: the menu and footer, shared by every page, are separate entries with long TTLs.
6. **Retries at the edge**: platforms limit request time; give the client short retries
   (`retry: { attempts: 2, maxDelayMs: 2_000 }`, `timeoutMs` a few seconds).
7. **Purge batches**: `cloudflarePurgeTags` sends at most 30 tags per call; an event usually has 4 to 8, so one call.
   A mass change (a migration) sends one webhook per event; the CMS spaces them out.

## Hit rate

Measure it: log `result.cache` (`HIT`/`MISS`/`BYPASS`) or put it in a response header (`X-Cache`). Low hit rates
come from: `workers.dev` (no Cache API), private requests (session cookies on every request), too many key parts,
a TTL shorter than the time between visits, or frequent `ez-all` purges (a cache clear on the CMS).

## No request coalescing

Concurrent `MISS`es for the same key each ask the CMS. For a very hot page right after a purge this means a short
burst; the CMS batches and caches internally. If it matters, keep a small in-isolate map of pending promises in front
of `cachedQuery`.
