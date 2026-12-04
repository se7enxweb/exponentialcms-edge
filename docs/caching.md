# Caching: keys, tags, purges and drafts

**What this is.** How `@exponentialcms/edge` caches query answers at the edge, how keys are made, what is stored,
how entries are purged, and how drafts and signed-in views are kept out. **When to use it.** Before you rely on
`cachedQuery` in production, and whenever a page shows stale or wrong content.

Quick example:

```ts
import { cachedQuery } from '@exponentialcms/edge';

const result = await cachedQuery(client, '{ siteaccess { name } }', undefined, {
  cache: edgeCache, siteaccess: 'site', request, ttlSeconds: 300,
});
result.cache;     // 'HIT' | 'MISS' | 'BYPASS'
result.cacheTags; // ['ez-all', ...]: the tags of the answer, also on a HIT
```

## What is cached where

| Layer | Holds | Purged by | This package |
|---|---|---|---|
| Exponential's response cache | persisted query answers | the CMS itself, on every publish | nothing to do |
| the edge Cache API | query answers, one entry per key | `cloudflarePurgeTags` (by `Cache-Tag`), or the TTL | `cachedQuery` |
| the CDN in front of pages | whole pages from an origin or a caching platform | `cloudflarePurgeTags`, `netlifyPurge` | `withCdnTags` tags them |

On Cloudflare, a response a Worker builds itself is **not** kept by the edge cache in front of the zone: that cache
keeps what an origin answers. What a Worker caches is the Cache API entry of each query. Tag headers on a page
(`withCdnTags`) matter for pages a CDN does keep: a proxied origin, or a platform that caches function responses.

## The decision of `cachedQuery`

```text
bypass: true, or request is private ─────────────> ask the site, store nothing        BYPASS
otherwise: key = queryCacheKey(...)
  entry found and younger than ttlSeconds ───────> return it                           HIT
  else ask the site
    answer has errors ──────────────────────────> (the client throws; nothing stored)
    tags do not fit one header ─────────────────> return it, store nothing             BYPASS
    else store it (awaited, or via waitUntil) ──> return it                            MISS
```

A damaged entry (not JSON) counts as a miss and is replaced. A failing cache write never fails the query. Two
requests that miss at the same moment both ask the site and both store the same answer: nothing is lost, but there is
no request coalescing.

## Keys

`queryCacheKey()` makes a `GET` Request: `cacheKeyUrl` + the SHA-256 of a stable JSON of

| Part | From | Why |
|---|---|---|
| `e` | `client.endpoint` | two CMSs never share |
| `s` | `options.siteaccess` | the client keeps its options private, so the cache cannot read them; required |
| `p` | `options.keyParts`, names lower-cased | language, custom headers, tenant |
| `d` | the document text | the exact query |
| `v` | the variables, keys sorted at every depth, `undefined` left out | `{ a, b }` and `{ b, a }` share an entry |

**The rule:** everything the client sends that changes an answer must be in `siteaccess` or `keyParts`, or two
different answers share one entry. Typical key parts:

| The client sends | Put in `keyParts` |
|---|---|
| `acceptLanguage: 'de-DE'` | `{ 'accept-language': 'de-DE' }` (error messages only, but cheap to include) |
| `headers: { 'X-Tenant': 'a' }` | `{ 'x-tenant': 'a' }` |
| a `language` variable | nothing: variables are in the key already |
| `auth` with a key or token | do not cache: use an anonymous client, or `bypass` |

`cacheKeyUrl`: the default host (`exponential-cache.invalid`) can never be fetched. Give a host of your Cloudflare
zone when you want a purge **by URL** to reach entries too, and a different base per site when several sites share a
cache.

## What an entry holds

| Header | Value |
|---|---|
| body | the answer's `data` as JSON |
| `Content-Type` | `application/json` |
| `Cache-Control` | `public, max-age=<ttlSeconds>` (Cloudflare's Cache API expires by it) |
| `X-Exponential-Stored-At` | milliseconds since 1970; checked on every read, so runtimes that ignore `max-age` still expire entries |
| `X-Exponential-Cache-Tags` | the tags as the API named them, returned as `cacheTags` on a HIT |
| `Cache-Tag` | the tags with `prefix`, comma-separated: what a Cloudflare purge by tag matches |

## TTL

`ttlSeconds` (default 60) is the upper bound of staleness when a purge is missed (a webhook not configured, a purge
that failed for longer than the CMS retries). With working purges you can set it high (hours); without, keep it at
what your editors accept.

## Purging

```text
editor publishes ─> event journal ─> webhook ─> exponentialWebhookFetch ─> invalidate(tags) ─> CDN purge by tag
```

The tags of an event: `c<objectId>`, `l<nodeId>`, `pl<parent>` and `l<parent>` (old and new parent of a move);
`ez-all` for a whole cache clear or an event without ids. They match the tags the API put on every answer that
showed that content.

| Platform | `invalidate` | Reaches |
|---|---|---|
| Cloudflare | `cloudflarePurgeTags({ zoneId, apiToken })` | Cache API entries of `cachedQuery` on routes of the zone, and origin answers with `Cache-Tag` |
| Netlify | `netlifyPurge(purgeCache)` | pages tagged `Netlify-Cache-Tag` |
| Deno Deploy, Vercel | your own function | Deno's cache has no tag purge: drop entries yourself (keys from `queryCacheKey`) or rely on the TTL |

What a tag purge does **not** catch: pages built from a search (`dq` tag), and relations the event does not name.
Tag such entries `dq` and purge `dq` in your `invalidate`, or keep their TTL short:

```ts
import { cloudflarePurgeTags } from '@exponentialcms/edge';

const purge = cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN });
const invalidate = (tags: string[]) => purge(tags.includes('ez-all') ? tags : [...tags, 'dq']);
```

## Prefixes: several sites in one zone

One prefix per site, set **once on each side**:

| Side | Option |
|---|---|
| stored answers | `cachedQuery({ prefix })` |
| pages | `withCdnTags(..., { prefix })` |
| purge | `cloudflarePurgeTags({ prefix })` / `netlifyPurge(purgeCache, { prefix })` |
| webhook receiver | leave `tagPrefix` empty (both would give `site_site_c1`) |

## Drafts and signed-in visitors

A shared cache must never hold an answer one visitor may see and another may not. The package enforces it in three
places:

1. `cachedQuery` **requires** `request` (or `null`) or `bypass`: forgetting the request is a `TypeError`, not a
   silently cached draft.
2. A private request (preview cookie, `Authorization`, a session cookie) is answered `BYPASS`: nothing read, nothing
   stored.
3. `withCdnTags` makes the response of a private request `private, no-store`, without tags or CDN cache headers,
   with `Vary: Cookie`.

What you must do: use an **anonymous** client for `cachedQuery` (the cache cannot see the client's credentials), and
pass the visitor's request everywhere.

## Limits and edge cases

| Case | Behavior |
|---|---|
| more than 16 000 characters of tags | not stored (`BYPASS`): no purge could reach the entry |
| an answer with GraphQL errors | the client throws (unless you made a client that allows partial answers); never stored |
| Cloudflare `workers.dev` | the Cache API stores nothing: always `MISS` |
| the CMS is down | a `MISS` fails with the client's error; a fresh entry still answers `HIT` (no stale-if-error) |
| an entry older than the TTL | treated as a miss and replaced |
| the schema changed | old entries may hold fields of the old schema until purged or expired |
