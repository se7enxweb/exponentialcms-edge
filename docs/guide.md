# Guide: Exponential on the edge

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
const { data, cacheTags, cache } = await cachedQuery(client, PAGE, { alias }, {
  cache: caches.default,           // Cloudflare; Deno: await caches.open('exponential')
  ttlSeconds: 300,                 // default 60
  siteaccess: 'site',              // part of the key
  request,                         // the visitor's request: previews and sessions bypass
  waitUntil: (p) => ctx.waitUntil(p),
});
```

- **Key**: a GET Request to `cacheKeyUrl` (default `https://exponential-cache.invalid/q/`) plus the SHA-256 of
  endpoint, siteaccess, document and variables. The variables are serialized with sorted keys, so
  `{ a: 1, b: 2 }` and `{ b: 2, a: 1 }` share an entry. Give `cacheKeyUrl` a host of your zone when you want
  Cloudflare's purge by URL to reach the entries, and a different base per site when several sites share a cache.
- **Stored**: the data as JSON with `Cache-Control: public, max-age=<ttl>`, the purge tags in
  `X-Exponential-Cache-Tags` and `Cache-Tag`, and the time it was stored. The stored time is checked on every read,
  so runtimes whose Cache API ignores max-age still expire entries.
- **HIT / MISS / BYPASS**: `cache` says where the data came from. A preview cookie, an `Authorization` header or a
  session cookie (names starting with `eZSESSID`, or your `sessionCookie` pattern) on `request`, or `bypass: true`,
  give BYPASS: the site is asked and nothing is read from or written to the cache.
- Answers with GraphQL errors (with `allowPartial`) are not stored; a failing cache write does not fail the query.
- Two requests that miss at the same time both ask the site and both store the same answer; nothing is lost.

## Revalidation via webhooks

In the admin of Exponential, add a webhook end point with `Payload=event` that points to
`https://www.example.com/api/revalidate`, and keep its signing secret in the environment.

```ts
const webhook = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
});
```

The handler reads the body raw (1 MB by default, `limitBytes`; 413 beyond), checks the signature and timestamp
(401), drops a repeated delivery, and calls `invalidate` with the purge tags of the event (`c<object>`, `l<node>`,
`pl<parent>`; `ez-all` for a whole cache clear). An error of `invalidate` is thrown, so the platform answers 500 and
Exponential sends the event again.

### Cloudflare

`cloudflarePurgeTags` posts `{"tags": [...]}` to `https://api.cloudflare.com/client/v4/zones/<zone>/purge_cache`,
30 tags per call, and checks that every answer says `"success": true`; otherwise it throws `CdnPurgeError` with the
API's error codes (never the token). Create an API token with **Zone, Cache Purge** for the zone only. `prefix`
purges the same prefixed tags that `withCdnTags(..., { prefix })` wrote. Cloudflare purges both the pages tagged
with `Cache-Tag` and the Cache API entries of `cachedQuery` that carry the tag.

### Netlify

```ts
import { purgeCache } from '@netlify/functions';
invalidate: netlifyPurge(purgeCache)                         // inside Netlify
invalidate: netlifyPurge(purgeCache, { siteID, token })      // elsewhere
```

Pages are tagged for Netlify with `withCdnTags(response, tags, 'netlify')` (`Netlify-Cache-Tag`).

## Tagging pages

```ts
return withCdnTags(new Response(html, { headers: { 'Content-Type': 'text/html' } }), cacheTags, 'cloudflare', { request });
```

- `cdn`: `cloudflare` (`Cache-Tag`), `fastly` (`Surrogate-Key`), `netlify`, `akamai`, `exponential`.
- Tags already on the response are joined with the new ones.
- With the preview cookie on `request`: `Cache-Control: private, no-store`, no tag header.
- A response that is private or no-store already is returned unchanged.
- Too many tags for one header: no tag header, `Cache-Control: public, max-age=60` (`fallbackMaxAge`).

## Previews

`createEdgeHandler({ client, preview: {} })` adds `GET /api/preview?token=<token>&to=/path` (checks the token with
the site, sets an `HttpOnly; SameSite=Lax; Secure` cookie, redirects to a path of this site only) and
`GET /api/preview/exit`. Without the router, use `createPreviewHandler({ client })` and `createPreviewExitHandler()`
of `@exponentialcms/client` directly; they are fetch handlers. A page asks for the draft with the token of
`previewTokenFromRequest(request)` and must not be cached: `cachedQuery` bypasses on its own when you pass `request`.

## The router

`createEdgeHandler` matches exact paths: `"GET /path"`, `"POST /path"` or `"/path"` for any method. A known path
with another method answers 405; everything else goes to `fallback` (default 404), e.g. `(request) => fetch(request)`
to pass it to the origin. Route names: `webhook.route`, `preview.route`, `preview.exitRoute`.

## Troubleshooting

- **Always MISS.** The runtime has no persistent Cache API (workers.dev, local tests): Cloudflare's Cache API works on
  routes of a zone only. Check that `request` carries no session cookie (BYPASS) and that `ttlSeconds` is not tiny.
- **Purges do not reach the pages.** The tag header is missing (`withCdnTags`), the prefixes differ between the page
  and the purge, or the token lacks the Cache Purge permission (`CdnPurgeError` with code 10000).
- **Every webhook answers 401.** Wrong secret, or the clock is off by more than 5 minutes (`toleranceSeconds`).
- **500 "the request body was read before the webhook handler".** Something read `request.text()` or `json()` before;
  hand the untouched request to the handler.
