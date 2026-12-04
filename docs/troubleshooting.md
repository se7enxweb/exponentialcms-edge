# Troubleshooting

**What this is.** Symptoms, causes and fixes for `@exponentialcms/edge`. **When to use it.** Something does not
behave as expected at the edge.

Quick example, make the cache state visible:

```ts
import { cachedQuery } from '@exponentialcms/edge';

const result = await cachedQuery(client, '{ siteaccess { name } }', undefined, { cache: edgeCache, siteaccess: 'site', request });
const debug = new Response(JSON.stringify(result.data), { headers: { 'X-Cache': result.cache, 'X-Cache-Tags': result.cacheTags.join(' ') } });
```

## Caching

| Symptom | Cause | Fix |
|---|---|---|
| `TypeError: cachedQuery needs the visitor's request` | neither `request` nor `bypass` | pass `request` (or `null` in a cron job) |
| always `MISS` | no persistent Cache API (`workers.dev`, `wrangler dev`, Vercel, Netlify) | run on a route of a zone; or accept it |
| always `BYPASS` | the visitor has a session cookie (`eZSESSID...`), `Authorization`, or the preview cookie | expected; check that public visitors do not carry a session cookie of the CMS |
| always `BYPASS` for one query | its tags do not fit one header (very large lists) | split the query, or accept no caching for it |
| a page shows another language or siteaccess | the difference is not in the key | `siteaccess` and `keyParts` (see [caching.md](caching.md#keys)) |
| stale content after publishing | no webhook, a failing purge, or prefixes that differ | see below |
| stale content only for search pages | searches are tagged `dq`, which events do not name | purge `dq` on every event, or a short TTL |

## Purging

| Symptom | Cause | Fix |
|---|---|---|
| `CdnPurgeError` 403, code 10000 | the token lacks *Cache Purge* for this zone | a new token with *Zone > Cache Purge* |
| `CdnPurgeError` 429 | Cloudflare's purge rate limit, `Retry-After` beyond `maxRetryDelayMs` | the CMS retries the webhook; raise `maxRetryDelayMs` within your platform's time limit |
| purges succeed but entries stay | prefixes differ between `cachedQuery`/`withCdnTags` and the purge, or `tagPrefix` doubles them | one prefix per side (see [caching.md](caching.md#prefixes-several-sites-in-one-zone)) |
| `TypeError: zoneId is the 32 hexadecimal characters` | a zone name or an account id instead of the zone id | copy the zone id from the zone's overview page |

## Webhooks

| Symptom | Cause | Fix |
|---|---|---|
| every delivery 401 `bad_signature` | wrong secret, or something changed the body | the secret printed by `--apply`; nothing may read the body before the handler |
| every delivery 401 `stale_timestamp` | clock skew over 5 minutes | rare at the edge; check the CMS server's clock |
| 500 `the request body was read before the webhook handler` | a middleware read `request.text()`/`json()` | hand the untouched request to the handler |
| 500 `the event could not be handled` | `invalidate` threw | see `onError` (default `console.error`) in the platform's logs |
| 400 | the end point sends `Payload=query` | `Payload=event` |
| 405 | the CMS calls the wrong route, or a proxy changed the method | the URL of `--add` must be the `webhook.route` |
| deliveries pile up on the CMS | the edge keeps answering non-2xx | `./console exp:graphql:webhooks --log` on the CMS |

## Router

| Symptom | Cause | Fix |
|---|---|---|
| 404 for a route you added | paths match exactly (trailing slash, case) | add the exact path |
| 405 where you expected the fallback | the path is a known route with another method | expected; use another path |
| `TypeError: a route is "METHOD /path"` | lower-case method or missing `/` | `"GET /path"` |
| `TypeError: the preview routes need the client` | `preview` without `client` | pass `client` |
