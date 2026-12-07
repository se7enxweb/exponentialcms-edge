# @exponentialcms/edge

[![CI](https://github.com/se7enxweb/exponentialcms-edge/actions/workflows/ci.yml/badge.svg)](https://github.com/se7enxweb/exponentialcms-edge/actions/workflows/ci.yml) [![License: MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later](https://img.shields.io/badge/license-MIT%20OR%20LGPL--2.1--or--later%20OR%20GPL--2.0--or--later-blue)](LICENSING.md) ![npm: not published yet](https://img.shields.io/badge/npm-not%20published%20yet-lightgrey)

[Exponential](https://github.com/se7enxweb/exponential) on edge runtimes: **Cloudflare Workers**, **Vercel** and
**Netlify** edge functions and **Deno Deploy**, all on Web `Request` and `Response`. Query answers cached in the Cache
API with their purge tags, the webhook end point as a `fetch` handler, tag purges for Cloudflare and Netlify, tag
headers for pages, and a small router. TypeScript, ESM and CommonJS, no runtime dependencies
(`@exponentialcms/client` is a peer).

> Status: 1.0.0, not published to npm yet. Install from GitHub until then (see [installation](docs/installation.md)).

> New here? The [5-minute Hello World](https://github.com/se7enxweb/create-exponentialcms/blob/main/docs/getting-started.md) runs Exponential 6 in a container and puts a typed query on a page.

## 30-second quick start

```bash
npm install @exponentialcms/client @exponentialcms/edge
```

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

## Compatibility

| | Supported | Tested in CI |
|---|---|---|
| Node.js (tests, tooling) | 20, 22, 24 | yes |
| Cloudflare Workers, Deno Deploy, Netlify and Vercel edge functions | current | no (standard Web APIs only; see [platforms](docs/platforms.md)) |
| `@exponentialcms/client` (peer) | ^1.0.0 | yes (pinned commit) |
| TypeScript | 5.x | yes |
| Module formats | ESM and CommonJS, typed | yes (`check:cjs`, `npm pack --dry-run`) |
| Exponential | 6.0 and later, GraphQL API and webhooks on | contract test against a demo site |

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

## License

Available under the MIT License, the GNU Lesser General Public License v2.1 or later, or the GNU General Public
License v2.0 or later, at your choice: `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`.

Copyright (c) 2026 7x (se7enx.com); Copyright (C) Exponential Foundation and 7x. See [LICENSING.md](LICENSING.md)
and the license texts [LICENSE-MIT](LICENSE-MIT), [LICENSE-LGPL-2.1-or-later](LICENSE-LGPL-2.1-or-later) and
[LICENSE-GPL-2.0-or-later](LICENSE-GPL-2.0-or-later).
