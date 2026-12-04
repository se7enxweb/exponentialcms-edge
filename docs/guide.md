# Guide: Exponential on the edge

**What this is.** The compact how-to of every feature on one page. **When to use it.** A refresher; the topic pages
([caching.md](caching.md), [webhooks.md](webhooks.md), [platforms.md](platforms.md), [router.md](router.md)) go
deeper.

Quick example:

```ts
import { withCdnTags } from '@exponentialcms/edge';

declare const html: string;
declare const cacheTags: string[];
export const tagged = withCdnTags(new Response(html, { headers: { 'Content-Type': 'text/html' } }), cacheTags, 'cloudflare', { request });
```

## Setup

Edge functions get their settings from the platform's environment (`env` of a Worker, `Netlify.env`,
`Deno.env`). One anonymous client per site and siteaccess:

```ts
import { createClient } from '@exponentialcms/client';
const client = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
```

Keep API keys out of edge code that renders cached pages: an answer for a signed-in client would be stored as
public. Every runtime here has `fetch`, `crypto.subtle` and Web streams; Cloudflare and Deno have the Cache API.

## Cached queries

```ts
import { cachedQuery } from '@exponentialcms/edge';

const PAGE = 'query Page($alias: String!) { node(urlAlias: $alias) { name } }';
const alias = 'about';
const { data, cacheTags, cache } = await cachedQuery(client, PAGE, { alias }, {
  cache: edgeCache,                // Cloudflare: caches.default; Deno: await caches.open('exponential')
  siteaccess: 'site',              // required: the client's siteaccess ('' for the site's own)
  request,                         // required: the visitor's request (null without a visitor), or bypass
  keyParts: { language: 'en' },    // the client's acceptLanguage, custom headers, the content language
  prefix: 'site_',                 // the prefix of the purge, when several sites share a zone
  ttlSeconds: 300,                 // default 60
  waitUntil: (p) => ctx.waitUntil(p),
});
```

- **Key**: a GET Request to `cacheKeyUrl` (default `https://exponential-cache.invalid/q/`) plus the SHA-256 of
  endpoint, siteaccess, key parts (names lower-cased), document and variables (keys sorted, so `{ a: 1, b: 2 }` and
  `{ b: 2, a: 1 }` share an entry). The client keeps its options private, so the cache cannot read the siteaccess,
  the language or custom headers itself: **everything the client sends that changes an answer belongs in
  `siteaccess` or `keyParts`**, or two different answers share an entry. Give `cacheKeyUrl` a host of your zone when
  you want Cloudflare's purge by URL to reach the entries, and a different base per site when several sites share a
  cache.
- **Request**: `request` (or `null` for work without a visitor, such as a cron job) or `bypass` is required; a call
  with neither throws, because a forgotten request would cache a draft as public.
- **Stored**: the data as JSON with `Cache-Control: public, max-age=<ttl>`, the purge tags in
  `X-Exponential-Cache-Tags` (as the API named them; returned on a HIT) and `Cache-Tag` (with `prefix`; what a purge
  names), and the time it was stored. The stored time is checked on every read, so runtimes whose Cache API ignores
  max-age still expire entries.
- **HIT / MISS / BYPASS**: `cache` says where the data came from. A preview cookie, an `Authorization` header or a
  session cookie (names starting with `eZSESSID`, or your `sessionCookie` pattern) on `request`, or `bypass: true`,
  give BYPASS: the site is asked and nothing is read from or written to the cache.
- Answers with GraphQL errors (with `allowPartial`) are not stored, and neither are answers whose tags do not fit into
  one header (BYPASS): no purge could reach them. A failing cache write does not fail the query.
- Two requests that miss at the same time both ask the site and both store the same answer; nothing is lost.

## Revalidation via webhooks

In the admin of Exponential, add a webhook end point with `Payload=event` that points to
`https://www.example.com/api/revalidate`, and keep its signing secret in the environment.

```ts
import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';

const webhook = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
});
```

The handler reads the body raw (1 MB by default, `limitBytes`, a positive integer checked when the handler is built;
413 beyond), checks the signature over those bytes and the timestamp (401), drops a repeated delivery, and calls
`invalidate` with the purge tags of the event (`c<object>`, `l<node>`, `pl<parent>`; `ez-all` for a whole cache
clear). Anything but POST answers 405 with `Allow: POST`. When `invalidate` throws, the error goes to `onError`
(default `console.error`) and the handler answers 500, so Exponential sends the event again.

### Prefixes

With several sites in one zone, put the prefix in one place on each side: the `prefix` of `cachedQuery` and
`withCdnTags` for what is stored and tagged, and the same `prefix` of the purge function (`cloudflarePurgeTags`,
`netlifyPurge`). Leave the receiver's `tagPrefix` empty; with both, the purge names `site_site_c1`.

### Cloudflare

`cloudflarePurgeTags` posts `{"tags": [...]}` to `https://api.cloudflare.com/client/v4/zones/<zone>/purge_cache`,
30 tags per call (`batchSize`, at most 30: the per-request tag limit this package was written against; lower it if
your plan allows fewer), and checks that every answer says `"success": true`; otherwise it throws `CdnPurgeError`
with the API's error codes (never the token). A 429 is retried after its `Retry-After` (or 1, 2, 4 seconds without
one), at most `maxRetries` times (3) and never for longer than `maxRetryDelayMs` (10 s) at once; beyond that the
purge fails and the webhook answers 500. Create an API token with **Zone, Cache Purge** for the zone only.

Cloudflare purges by tag what its cache keeps with that tag: Cache API entries of `cachedQuery` (on routes of a zone)
and origin answers that carry `Cache-Tag`. A response that a Worker builds itself is not in the edge cache at all.

### Netlify

```ts
import { netlifyPurge } from '@exponentialcms/edge';

// purgeCache comes from: import { purgeCache } from '@netlify/functions';
declare const netlifyToken: string; // a Netlify personal access token, from your secrets
const inside = netlifyPurge(purgeCache);                                                         // inside Netlify
const elsewhere = netlifyPurge(purgeCache, { prefix: 'site_', extra: { siteID: 'my-site-id', token: netlifyToken } }); // elsewhere
```

Pages are tagged for Netlify with `withCdnTags(response, tags, 'netlify')` (`Netlify-Cache-Tag`).

## Tagging pages

```ts
import { withCdnTags } from '@exponentialcms/edge';

declare const html: string;
declare const cacheTags: string[];
export const page = withCdnTags(new Response(html, { headers: { 'Content-Type': 'text/html' } }), cacheTags, 'cloudflare', { request });
```

`withCdnTags` follows `applyCacheTags` and `makePrivate` of the client:

- `cdn`: `cloudflare` (`Cache-Tag`, the default here), `fastly` (`Surrogate-Key`), `netlify`, `akamai`,
  `exponential`. Tags already on the response are joined with the new ones.
- A private request (preview cookie, `Authorization`, session cookie): `Cache-Control: private, no-store`, no tag
  header, no CDN cache header (`CDN-Cache-Control`, `Cloudflare-CDN-Cache-Control`, `Surrogate-Control` ...),
  `Vary: Cookie`.
- A response that is private or no-store gets no tags and loses its CDN cache headers; one that sets a cookie is made
  private; a non-2xx response (a redirect, a 404) is not tagged.
- Too many tags for one header: no tag header, no CDN cache header, `Cache-Control: no-store`. Give
  `overflowCacheControl: 'public, max-age=60'` only if a minute of stale content is acceptable.

## Previews

`createEdgeHandler({ client, preview: {} })` adds `GET` and `HEAD /api/preview?token=<token>&to=/path` (checks the
token with the site, sets an `HttpOnly; SameSite=Lax; Secure` cookie, redirects to a path of this site only) and
`/api/preview/exit`. Without the router, use `createPreviewHandler({ client })` and `createPreviewExitHandler()` of
`@exponentialcms/client` directly; they are fetch handlers. A page asks for the draft with the token of
`previewTokenFromRequest(request)` and must not be cached: `cachedQuery` bypasses on its own with `request`.

## The router

`createEdgeHandler` matches exact paths: `"GET /path"`, `"POST /path"` or `"/path"` for any method. A known path
with another method answers 405 with an `Allow` header; everything else goes to `fallback` (default 404), e.g.
`(request) => fetch(request)` to pass it to the origin. Route names: `webhook.route`, `preview.route`,
`preview.exitRoute`.

## Troubleshooting

- **"cachedQuery needs the visitor's request".** Pass `request` (or `null` in a cron job), or `bypass`.
- **Always MISS.** The runtime has no persistent Cache API (workers.dev, local tests): Cloudflare's Cache API works on
  routes of a zone only. Check that `request` carries no session cookie (BYPASS) and that `ttlSeconds` is not tiny.
- **Purges do not reach the entries.** The prefixes differ between `cachedQuery`/`withCdnTags` and the purge, the
  receiver adds a second prefix, or the token lacks the Cache Purge permission (`CdnPurgeError` with code 10000).
- **Every webhook answers 401.** Wrong secret, or the clock is off by more than 5 minutes (`toleranceSeconds`).
- **500 "the request body was read before the webhook handler".** Something read `request.text()` or `json()` before;
  hand the untouched request to the handler.
