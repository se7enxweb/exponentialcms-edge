# Documentation of @exponentialcms/edge

**What this is.** The map of every page about `@exponentialcms/edge`: Exponential on Cloudflare Workers, Vercel and
Netlify edge functions and Deno Deploy, with cached queries, webhook purges, tagged pages and a small router.
**When to use it.** Start here.

Quick example:

```ts
import { cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';

export default {
  fetch: createEdgeHandler({
    client,
    webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }) },
    preview: {},
    fallback: (incoming) => fetch(incoming),
  }),
};
```

## Start here

| You are | Read, in this order |
|---|---|
| **new to Exponential or to this package** | [getting-started.md](getting-started.md), [exponential-background.md](exponential-background.md), [examples 01 to 05](../examples/README.md), [glossary.md](glossary.md) |
| **a framework or platform developer** | [platforms.md](platforms.md), [caching.md](caching.md), [webhooks.md](webhooks.md), [router.md](router.md), [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md), [testing.md](testing.md) |
| **operations** | [configuration.md](configuration.md) (secrets and bindings), [security.md](security.md), [performance.md](performance.md), [troubleshooting.md](troubleshooting.md), [errors-and-retries.md](errors-and-retries.md) |
| **a maintainer** | [maintainers.md](maintainers.md), [api-reference.md](api-reference.md), [upgrading.md](upgrading.md) |

## All pages

| Page | What it covers |
|---|---|
| [getting-started.md](getting-started.md) | the first hour, step by step |
| [installation.md](installation.md) | package managers, platforms, bundling, TypeScript |
| [configuration.md](configuration.md) | every option, bindings and secrets |
| [api-reference.md](api-reference.md) | every export, generated from TSDoc |
| [authentication.md](authentication.md) | which credentials belong where |
| [errors-and-retries.md](errors-and-retries.md) | every error and status, what is retried where |
| [caching.md](caching.md) | keys, what is stored, TTLs, purges, prefixes, drafts |
| [platforms.md](platforms.md) | Cloudflare Workers, Deno Deploy, Netlify, Vercel |
| [rendering-ssr-ssg-edge.md](rendering-ssr-ssg-edge.md) | edge rendering, SSR behind a CDN, SSG |
| [webhooks.md](webhooks.md) | the webhook end point in depth |
| [router.md](router.md) | `createEdgeHandler` in depth |
| [i18n.md](i18n.md) | languages and the cache |
| [testing.md](testing.md) | the mock and platform stand-ins |
| [security.md](security.md) | guarantees and your part |
| [performance.md](performance.md) | costs, tuning, hit rate |
| [troubleshooting.md](troubleshooting.md) | symptom, cause, fix |
| [faq.md](faq.md) | short answers |
| [guide.md](guide.md) | the compact how-to of the first release |
| [exponential-background.md](exponential-background.md) | the CMS this talks to |
| [glossary.md](glossary.md) | terms |
| [upgrading.md](upgrading.md) | versions and deprecation policy |
| [maintainers.md](maintainers.md) | architecture, build, CI, releasing |

Every TypeScript block of these pages is compiled in CI against the built package. Short blocks use the ambient names
`client`, `request`, `ctx`, `env`, `edgeCache`, `purgeCache` and `render` declared in `scripts/doc-globals.d.ts`.
