# 01: Quick start, a Cloudflare Worker

A Worker that renders pages from **cached queries** and **purges** them when Exponential sends a webhook.

**Shows:** `createEdgeHandler()`, `cachedQuery()`, `cloudflarePurgeTags()`, `exponentialWebhookFetch()` (inside the
router), `ExecutionContextLike.waitUntil`.

```bash
npm run build && npm run examples -- 01
```

The example replaces the platform with stand-ins from [`../_mock`](../_mock): `MemoryCache` for `caches.default`,
`fakeCloudflare` for the Cloudflare purge API, `fakeContext` for `ctx`, and `mockSite` for the CMS. In a real Worker:

- `cache: caches.default`
- `cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN })` without `fetch`
- `createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' })` without `fetch`

The flow it asserts: first visit `MISS` (asks the CMS, stores the answer), second `HIT` (no CMS request), webhook
`204` purges `c58 l60 pl2 l2`, next visit `MISS` with the new title.
