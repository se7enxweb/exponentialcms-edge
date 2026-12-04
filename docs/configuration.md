# Configuration reference

**What this is.** Every option of every function of `@exponentialcms/edge`, with its type, default and an example,
and the platform bindings and secrets the package expects you to provide. **When to use it.** Whenever you set an
option and want to know exactly what it does.

Quick example, every function with its options:

```ts
import { cachedQuery, cloudflarePurgeTags, createEdgeHandler, withCdnTags } from '@exponentialcms/edge';

const purge = cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN, prefix: 'site_' });
const handler = createEdgeHandler({
  client,
  webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: purge, limitBytes: 262_144 },
  preview: { maxAgeSeconds: 600 },
  fallback: async (incoming) => {
    const { data, cacheTags } = await cachedQuery(client, '{ siteaccess { name } }', undefined, {
      cache: edgeCache, siteaccess: 'site', request: incoming, prefix: 'site_', ttlSeconds: 300,
    });
    return withCdnTags(Response.json(data), cacheTags, 'cloudflare', { request: incoming, prefix: 'site_' });
  },
});
```

## Platform bindings and secrets

The package reads **no** environment variable itself: pass values in. These names are the convention of the
examples and these documents:

| Name | Holds | Where it comes from | Secret? |
|---|---|---|---|
| `EXPONENTIAL_URL` | the CMS address, `https://cms.example.com` | you | no |
| `EXPONENTIAL_SITEACCESS` | the siteaccess, `site` | you | no |
| `EXPONENTIAL_WEBHOOK_SECRET` | the webhook end point's signing secret | printed once by `exp:graphql:webhooks --add ... --apply` | **yes** |
| `CF_ZONE_ID` | the Cloudflare zone id (32 hexadecimal characters) | the zone's overview page | no |
| `CF_API_TOKEN` | a Cloudflare API token with *Zone > Cache Purge* for that zone | My Profile > API Tokens | **yes** |
| (Netlify) `siteID`, `token` | only when purging Netlify from outside Netlify | Netlify | the token is |

How each platform hands them to your code:

| Platform | Variables | Secrets | Cache |
|---|---|---|---|
| Cloudflare Workers | `env.NAME` (`[vars]` in `wrangler.toml`) | `wrangler secret put NAME`, read as `env.NAME` | `caches.default`; `ctx.waitUntil` |
| Deno Deploy | `Deno.env.get('NAME')` | project settings, read the same way | `await caches.open('exponential')` |
| Netlify edge functions | `Netlify.env.get('NAME')` | site settings, read the same way | none for query answers (see [platforms.md](platforms.md)) |
| Vercel edge functions | `process.env.NAME` | project settings | none for query answers |

## `cachedQuery(client, document, variables, options)`: `CachedQueryOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `cache` | `CacheLike` | (required) | Where answers are kept: `caches.default`, `await caches.open(name)`, or any `{ match, put, delete? }`. |
| `siteaccess` | `string` | (required) | The siteaccess the client answers in (`''` for the host's own). Part of every key. Throws `TypeError` when not a string. |
| `request` | `Request \| null` | (required unless `bypass` is given) | The visitor's request. Private requests bypass the cache. `null` for work without a visitor (a cron job). Without both `request` and `bypass`: `TypeError`. |
| `bypass` | `boolean` | `undefined` | `true`: always the site, nothing read or stored (`BYPASS`). Counts as given even when `false`. |
| `keyParts` | `Record<string, string>` | `{}` | Everything else that changes an answer: the client's `acceptLanguage`, custom headers, the content language. Names are lower-cased. |
| `ttlSeconds` | `number` | `60` | How long a stored answer is fresh. Rounded down; below 1 throws `TypeError`. Stored as `max-age` and checked on every read. |
| `cacheKeyUrl` | `string` | `https://exponential-cache.invalid/q/` | The base of the keys. A host of your zone lets a purge by URL reach entries; one per site in a shared cache. Must be `http(s)`. |
| `prefix` | `string` | `''` | Put in front of the tags stored with an entry (`Cache-Tag`). Letters, digits, `_ . -`. Same prefix as the purge. |
| `sessionCookie` | `RegExp` | `/^eZSESSID/i` | Cookie names that mean "signed in". |
| `previewCookie` | `string` | `exp_preview` | The preview cookie's name. |
| `waitUntil` | `(promise) => void` | none (the write is awaited) | Let the cache write finish after the response (`ctx.waitUntil`). |

The `client` argument needs only `execute` and `endpoint` (`Pick<ExponentialClient, 'execute' | 'endpoint'>`).

```ts
import { cachedQuery } from '@exponentialcms/edge';

// a page in German of the siteaccess 'ger', 10 minutes, written after the response
await cachedQuery(client, 'query ($l: String) { node(urlAlias: "about", language: $l) { name } }', { l: 'ger-DE' }, {
  cache: edgeCache,
  siteaccess: 'ger',
  keyParts: { 'accept-language': 'de-DE' },
  request,
  ttlSeconds: 600,
  waitUntil: (p) => ctx.waitUntil(p),
});
```

## `queryCacheKey(endpoint, document, variables, options)`

| Option | Type | Default | Description |
|---|---|---|---|
| `siteaccess` | `string` | (required) | As above. |
| `keyParts` | `Record<string, string>` | `{}` | As above. |
| `cacheKeyUrl` | `string` | `https://exponential-cache.invalid/q/` | As above. A trailing `/` is added when missing. |

## `isPrivateRequest(request, options)`

| Option | Type | Default | Description |
|---|---|---|---|
| `sessionCookie` | `RegExp` | `/^eZSESSID/i` | Cookie names that mean "signed in". |
| `previewCookie` | `string` | `exp_preview` | The preview cookie. |

## `exponentialWebhookFetch(options)`: `WebhookFetchOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `secret` | `string` | (required) | The end point's signing secret. Empty throws `TypeError`. |
| `invalidate` | `(tags, event) => void \| Promise<void>` | (required) | Purges the tags (`cloudflarePurgeTags(...)`, `netlifyPurge(...)`, your own). Throwing makes the answer 500. |
| `limitBytes` | `number` | `1048576` (`DEFAULT_BODY_LIMIT`) | The largest body read; 413 above. A positive integer, checked when the handler is made. Replaces `maxBodyBytes`. |
| `onError` | `(error) => void` | `console.error` | Told when `invalidate` or `onEvent` threw (the answer is 500). |
| `tagPrefix` | `string` | `''` | Prefix added by the receiver. **Leave empty** and set the prefix on the purge function. |
| `onEvent` | `(event, info) => void \| Promise<void>` | none | After `invalidate`, with `{ name, tags, delivery }`. |
| `toleranceSeconds` | `number` | `300` | The timestamp window. |
| `rememberDeliveries` | `number` | `1000` | Delivery ids remembered per isolate to answer repeats with 200. |
| `maxBodyBytes` | `number` | ignored | Overridden by `limitBytes`. |

## `cloudflarePurgeTags(options)`: `CloudflarePurgeOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `zoneId` | `string` | (required) | 32 lower-case hexadecimal characters; otherwise `TypeError`. |
| `apiToken` | `string` | (required) | A token with *Zone > Cache Purge*; empty or containing whitespace throws `TypeError`. Sent only as `Authorization: Bearer`. |
| `prefix` | `string` | `''` | Put in front of every tag. Letters, digits, `_ . -`. |
| `batchSize` | `number` | `30` | Tags per API call, an integer from 1 to 30. |
| `maxRetries` | `number` | `3` | Retries of a call answered 429; an integer of 0 or more. |
| `maxRetryDelayMs` | `number` | `10000` | The longest `Retry-After` waited for; longer fails at once (`CdnPurgeError`). |
| `fetch` | `FetchLike` | `globalThis.fetch` | The fetch to call (tests, proxies). |
| `sleep` | `(ms) => Promise<void>` | `setTimeout` | How a wait is done (tests). |

## `netlifyPurge(purgeCache, options)`

| Option | Type | Default | Description |
|---|---|---|---|
| `purgeCache` (argument) | `NetlifyPurgeCacheLike` | (required) | `purgeCache` of `@netlify/functions`. |
| `prefix` | `string` | `''` | Put in front of every tag. |
| `extra` | `Record<string, unknown>` | `{}` | Passed to `purgeCache` with the tags: `siteID`, `token`, `deployAlias` outside Netlify. `tags` always wins. |

## `withCdnTags(response, tags, cdn, options)`: `CdnTagOptions`

| Argument / option | Type | Default | Description |
|---|---|---|---|
| `cdn` (argument) | `CdnName` | `cloudflare` | `cloudflare` (`Cache-Tag`), `fastly` (`Surrogate-Key`), `netlify` (`Netlify-Cache-Tag`), `akamai` (`Edge-Cache-Tag`), `exponential` (`X-Exponential-Cache-Tags`). |
| `request` | `Request` | none | A private request makes the copy private. |
| `prefix` | `string` | `''` | Put in front of every tag. |
| `previewCookie` | `string` | `exp_preview` | As for `isPrivateRequest`. |
| `sessionCookie` | `RegExp` | `/^eZSESSID/i` | As for `isPrivateRequest`. |
| `overflowCacheControl` | `string` | `no-store` | `Cache-Control` when the tags do not fit one header (16 000 characters). |

## `createEdgeHandler(options)`: `EdgeHandlerOptions`

| Option | Type | Default | Description |
|---|---|---|---|
| `client` | `Pick<ExponentialClient, 'request'>` | none | Checks preview tokens. Required with `preview`. |
| `webhook` | `WebhookFetchOptions & { route?: string }` | none (no route) | The webhook route; `route` defaults to `/api/revalidate`, `POST` only. |
| `preview` | `Omit<PreviewHandlerOptions, 'client'> & { route?: string; exitRoute?: string }` | none (no routes) | `route` `/api/preview`, `exitRoute` `/api/preview/exit`, `GET` and `HEAD`; plus `maxAgeSeconds`, `cookieName`, `secure`, `path` of the client's preview handler. |
| `routes` | `Record<string, EdgeRouteHandler>` | `{}` | `"GET /path"`, `"POST /path"` or `"/path"` (any method). Upper-case methods; exact paths. Added after the built-in routes, so the same key replaces one. |
| `fallback` | `EdgeRouteHandler` | `404 not found` | Everything no route matches. |

Preview options (from `@exponentialcms/client`):

| Option | Type | Default | Description |
|---|---|---|---|
| `maxAgeSeconds` | `number` | `600` | Cookie lifetime. |
| `cookieName` | `string` | `exp_preview` | Also used by the exit route. Use `__Host-exp_preview` on shared domains. |
| `secure` | `boolean` | when the request is `https:` | The cookie's `Secure` flag. |
| `path` | `string` | `/` | The cookie's `Path`; also used by the exit route. |

## Server-side settings

What the CMS must have (the API on, a webhook end point, CORS when browsers call it) is in
[exponential-background.md](exponential-background.md#server-settings-that-matter-to-a-client).
