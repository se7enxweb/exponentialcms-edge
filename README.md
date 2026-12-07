# @exponentialcms/edge

[![CI](https://github.com/se7enxweb/exponentialcms-edge/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-edge/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md)

[Exponential](https://github.com/se7enxweb/exponential) on edge runtimes, for developers who serve an Exponential site
from **Cloudflare Workers**, **Vercel** or **Netlify** edge functions or **Deno Deploy**, all on Web `Request` and
`Response`: query answers cached in the Cache API with their purge tags, the webhook end point as a `fetch` handler,
tag purges for Cloudflare and Netlify, tag headers for pages, and a small router. TypeScript, ESM and CommonJS, no
runtime dependencies (`@exponentialcms/client` is a peer).

> New here? The [5-minute Hello World](https://github.com/se7enxweb/create-exponentialcms/blob/main/docs/getting-started.md) runs Exponential 6 in a container and puts a typed query on a page.

## Install

> Not on npm yet: until the first release, install both packages from GitHub:
> `npm i github:se7enxweb/exponentialcms-client github:se7enxweb/exponentialcms-edge` (see [installation](docs/installation.md)).

```bash
npm i @exponentialcms/edge @exponentialcms/client
```

`@exponentialcms/client` `^1.0.0` is a peer dependency: install it once, so your code and this package share one
copy. Node.js 20 or later for tooling and tests; pnpm, Yarn, Bun and Deno (`npm:@exponentialcms/edge`) in
[installation](docs/installation.md).

## Quick start

A Cloudflare Worker that receives the webhooks, purges their tags in the zone, and serves pages from cached query
answers (`env`, `ctx` and `edgeCache` are the Worker's bindings, context and `caches.default`):

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery, cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';

const PAGE = 'query Page($alias: String!) { node(urlAlias: $alias) { name } }';

export default {
  async fetch(incoming: Request): Promise<Response> {
    const site = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' }); // anonymous
    return createEdgeHandler({
      client: site,
      webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }) },
      preview: {},
      fallback: async (req) => {
        const { data } = await cachedQuery<{ node: { name: string } | null }>(site, PAGE, { alias: new URL(req.url).pathname.slice(1) }, {
          cache: edgeCache,   // caches.default
          siteaccess: 'site', // part of the key
          request: req,       // previews and sessions bypass the cache
          ttlSeconds: 300,
          waitUntil: (p) => ctx.waitUntil(p),
        });
        return new Response(data.node?.name ?? 'Not found', { status: data.node ? 200 : 404 });
      },
    })(incoming, ctx);
  },
};
```

No platform at hand? `npm run build && npm run examples` runs 12 examples on Node against a mock CMS and in-memory
stand-ins of the platforms.

## Features

- **Cached queries** (`cachedQuery`): answers in the Cache API, keyed by end point, siteaccess, key parts, document
  and variables (`queryCacheKey`), stored with their purge tags; `HIT`, `MISS`, `BYPASS`; `waitUntil` support.
- **Drafts never cached**: `request` is required; previews, `Authorization` and session cookies bypass the cache
  (`isPrivateRequest`); answers with errors or too many tags are never stored.
- **Webhook end point** (`exponentialWebhookFetch`): raw body with a limit, signature over the bytes, duplicate
  deliveries dropped, 500 on a failed purge so the CMS retries.
- **Purges**: `cloudflarePurgeTags` (30 tags per call, `success` checked, 429 retried after `Retry-After`, the token
  never in errors) and `netlifyPurge`.
- **Page tags** (`withCdnTags`): Cloudflare, Fastly, Netlify, Akamai; private requests made private; overflow made
  `no-store`.
- **Router** (`createEdgeHandler`): the webhook route, the preview routes, your routes, 405 with `Allow`, a fallback.

## API reference

Every export with its signature, options and an example: **[docs/api-reference.md](docs/api-reference.md)**
(generated from the TSDoc of the source by `npm run docs:api`). The main exports:

| Export | What it does |
|---|---|
| `cachedQuery(client, document, variables, options)` | a query answer from the Cache API, or from the site and then stored with its tags |
| `queryCacheKey()`, `isPrivateRequest()` | the cache key of a query; whether a request must bypass the cache |
| `exponentialWebhookFetch(options)` | the webhook end point as a `(request) => Promise<Response>` handler |
| `cloudflarePurgeTags(options)`, `netlifyPurge(purgeCache, options)` | `invalidate` functions that purge tags in the CDN |
| `withCdnTags(response, tags, cdn, options)` | the tag header of a page; private requests made private |
| `createEdgeHandler(options)` | a `fetch(request, ctx)` router for the routes above |
| `CdnPurgeError`, `DEFAULT_BODY_LIMIT` | the purge error; the default webhook body limit (1 MiB) |

## Configuration

The package reads no environment variable itself; you pass every value in. Every option of every function, with
the platform bindings, is in [docs/configuration.md](docs/configuration.md). The ones most setups touch:

| Option | Of | Type | Default |
|---|---|---|---|
| `cache` | `cachedQuery` | `CacheLike` (`caches.default`, `await caches.open(name)`, or any `{ match, put }`) | required |
| `siteaccess` | `cachedQuery` | `string` (part of every key) | required |
| `request` | `cachedQuery` | `Request \| null` (private requests bypass the cache) | required unless `bypass` is given |
| `ttlSeconds` | `cachedQuery` | `number` | `60` |
| `prefix` | `cachedQuery`, `withCdnTags`, the purges | `string` (sites sharing one zone) | `''` |
| `waitUntil` | `cachedQuery` | `(promise) => void` | none: the cache write is awaited |
| `secret` | `exponentialWebhookFetch` | `string` (the webhook end point's signing secret) | required |
| `invalidate` | `exponentialWebhookFetch` | `(tags: string[]) => void \| Promise<void>` | required |
| `limitBytes` | `exponentialWebhookFetch` | `number` | `1_048_576` (1 MiB) |
| `zoneId`, `apiToken` | `cloudflarePurgeTags` | `string` | required |
| `batchSize` | `cloudflarePurgeTags` | `number`, 1 to 30 | `30` |
| `maxRetries`, `maxRetryDelayMs` | `cloudflarePurgeTags` | `number` | `3`, `10_000` |
| `route` | `createEdgeHandler` `webhook` / `preview` | `string` | `/api/revalidate`, `/api/preview` |

## Errors

| Error | Thrown by | When |
|---|---|---|
| `TypeError` | every factory and `cachedQuery` | a programming mistake at setup: no `request` or `bypass`, `ttlSeconds` below 1, an invalid `prefix`, `siteaccess` not a string, a zone id that is not 32 hexadecimal characters, an empty token, `batchSize` outside 1 to 30, `limitBytes` not a positive integer, a malformed route, `preview` without `client` |
| `CdnPurgeError` (`status`) | `cloudflarePurgeTags` | Cloudflare answered non-2xx or without `success: true` (a 429 only after its retries); the message names Cloudflare's codes, never the token |
| `ExponentialError` and subclasses | `@exponentialcms/client`, through `cachedQuery` | the site refused, failed or did not answer |

The handlers answer with statuses instead of throwing: the webhook 204, 200 (duplicate), 400, 401, 405, 413, and
500 when `invalidate` failed (so Exponential sends the event again); the router 405 with `Allow`. Details:
[errors and retries](docs/errors-and-retries.md).

## Runtime compatibility

| Runtime | Supported | Tested in CI |
|---|---|---|
| Node.js 20, 22, 24 | yes | yes (unit tests, examples, docs) |
| Node.js 22 | yes | yes (runtime cases against a real HTTP server) |
| Bun 1.x | yes | yes (runtime cases) |
| Deno 2 (and Deno Deploy) | yes | not tested in CI: Deno cannot resolve the GitHub development pin of the client peer, so the runtime cases join after the first npm release; the package uses only Web APIs |
| Cloudflare Workers (workerd) | yes | yes (runtime cases in workerd through Miniflare, including `caches.default`) |
| Vercel and Netlify edge functions | yes | not tested in CI (standard Web APIs only; see [platforms](docs/platforms.md)) |
| TypeScript | 5.x | yes |
| Module formats | ESM and CommonJS, typed | yes (`check:cjs`, publint, Are the types wrong?) |
| Exponential | 6.0.15 or later (main), GraphQL API and webhooks switched on | contract test against a demo site |

The runtime cases ([test/runtime/cases.mjs](test/runtime/cases.mjs)) run cached queries, the webhook handler, the
Cloudflare purge with a real 429 and the router with each runtime's own `fetch`, `Request`, `Response`, streams and
Web Crypto, in Node.js, Bun and workerd.

## Security

- **The webhook secret and the Cloudflare API token are server-side secrets**: keep them in the platform's secret
  store (`wrangler secret put`, project settings) and never in a browser bundle or in `[vars]`. Give the token only
  *Zone > Cache Purge* on one zone.
- **Cache only anonymous answers**: use an anonymous client (no API key) for `cachedQuery`; the cache cannot see
  credentials, so an answer fetched with a key would be served to everybody. Always pass the visitor's `request`, so
  previews and signed-in visitors bypass the cache.
- The webhook end point verifies an HMAC-SHA-256 signature over the raw bytes with a 300 s window and drops replays;
  oversized bodies answer 413 unread.
- Nothing of this package belongs in a browser bundle: it runs on the edge, next to your secrets.

The whole model, and what remains your job: [docs/security.md](docs/security.md).

## Related packages

- [@exponentialcms/client](https://github.com/se7enxweb/exponentialcms-client): the GraphQL client (the peer
  dependency): queries, webhooks verification, preview handlers, cache tags.
- [@exponentialcms/codegen](https://github.com/se7enxweb/exponentialcms-codegen): types for the content classes of a
  siteaccess.
- [@exponentialcms/next](https://github.com/se7enxweb/exponentialcms-next),
  [@exponentialcms/nuxt](https://github.com/se7enxweb/exponentialcms-nuxt),
  [@exponentialcms/sveltekit](https://github.com/se7enxweb/exponentialcms-sveltekit),
  [@exponentialcms/deno-fresh](https://github.com/se7enxweb/exponentialcms-deno-fresh): framework integrations that
  run on the same edge platforms.

## Documentation

Start at **[docs/README.md](docs/README.md)**: reading paths for beginners, platform developers, operations and
maintainers.

| | |
|---|---|
| [Getting started](docs/getting-started.md), [Installation](docs/installation.md), [Configuration](docs/configuration.md) | setting up |
| [API reference](docs/api-reference.md) | every export, generated from the source |
| [Caching](docs/caching.md), [Platforms](docs/platforms.md), [Webhooks](docs/webhooks.md), [Router](docs/router.md) | the core topics |
| [Authentication](docs/authentication.md), [Errors and retries](docs/errors-and-retries.md), [SSR, SSG and the edge](docs/rendering-ssr-ssg-edge.md), [Languages](docs/i18n.md) | guides |
| [Testing](docs/testing.md), [Security](docs/security.md), [Performance](docs/performance.md) | quality |
| [Troubleshooting](docs/troubleshooting.md), [FAQ](docs/faq.md), [Glossary](docs/glossary.md) | help |
| [Exponential background](docs/exponential-background.md), [Upgrading](docs/upgrading.md), [Maintainers](docs/maintainers.md) | background and policy |
| [Examples](examples/README.md) | 12 runnable programs |

Exponential itself: [doc.exponential.earth](https://doc.exponential.earth/) and
[github.com/se7enxweb/exponential](https://github.com/se7enxweb/exponential).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md); development commands and the release checklist are in
[docs/maintainers.md](docs/maintainers.md).

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).
