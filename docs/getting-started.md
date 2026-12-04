# Getting started

**What this is.** A guided first hour with `@exponentialcms/edge`: from an empty edge function to cached queries,
webhook purges, tagged pages and previews. **When to use it.** You render or proxy an Exponential site on Cloudflare
Workers, Vercel or Netlify edge functions, or Deno Deploy. Each step builds on the previous; stop when you have what
you need.

Quick example, a Worker that caches one query:

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery } from '@exponentialcms/edge';

export default {
  async fetch(incoming: Request): Promise<Response> {
    const site = createClient({ url: 'https://cms.example.com', siteaccess: 'site' });
    const { data, cache } = await cachedQuery(site, '{ siteaccess { name } }', undefined, {
      cache: edgeCache, // caches.default in a real Worker
      siteaccess: 'site',
      request: incoming,
    });
    return Response.json(data, { headers: { 'X-Cache': cache } });
  },
};
```

## What the package is

Four building blocks, each usable on its own, all on Web `Request` and `Response`:

| Block | Export | Does |
|---|---|---|
| cached queries | `cachedQuery`, `queryCacheKey`, `isPrivateRequest` | keeps query answers in the platform's Cache API, with their purge tags; never for previews or signed-in visitors |
| webhook end point | `exponentialWebhookFetch` | receives Exponential's signed webhooks and hands the event's cache tags to an `invalidate` function |
| purging | `cloudflarePurgeTags`, `netlifyPurge` | `invalidate` functions that purge tags in a Cloudflare zone or on Netlify |
| page headers | `withCdnTags` | tags a page for the CDN, or makes it private |
| router | `createEdgeHandler` | puts the webhook route, the preview routes and your routes in one `fetch` handler |

It builds on `@exponentialcms/client` (a peer dependency): the client sends the queries; this package caches,
purges and routes.

## Before you start

| You need | Why |
|---|---|
| an Exponential 6 site with the GraphQL API on in a siteaccess | the queries go to `/api/graphql` |
| an edge platform account | Cloudflare (a zone for the Cache API), Vercel, Netlify or Deno Deploy |
| for purging on Cloudflare: a zone id and an API token with *Zone > Cache Purge* | `cloudflarePurgeTags` |
| for revalidation: a webhook end point on the site, and its signing secret | `exponentialWebhookFetch` |

No site at hand? `npm run build && npm run examples` runs 12 examples against a mock site and in-memory stand-ins of
the platform.

## Step 1: install

```bash
npm install @exponentialcms/client @exponentialcms/edge
```

Other tools and runtimes: [installation.md](installation.md).

## Step 2: an anonymous client

```ts
import { createClient } from '@exponentialcms/client';

const site = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
```

**Anonymous** on purpose: cached answers are shared by every visitor, so they must be what every visitor may see. A
client with an API key would store an editor's view as public.

## Step 3: cache a query

```ts
import { cachedQuery } from '@exponentialcms/edge';

const PAGE = 'query Page($alias: String!) { node(urlAlias: $alias) { name } }';

export async function page(incoming: Request): Promise<Response> {
  const alias = new URL(incoming.url).pathname.slice(1);
  const { data } = await cachedQuery<{ node: { name: string } | null }>(client, PAGE, { alias }, {
    cache: edgeCache,          // caches.default on Cloudflare
    siteaccess: 'site',        // required: part of the key
    request: incoming,         // required: previews and sessions bypass the cache
    ttlSeconds: 300,           // default 60
    waitUntil: (p) => ctx.waitUntil(p),
  });
  return new Response(data.node?.name ?? 'Not found', { status: data.node ? 200 : 404 });
}
```

The first request is a `MISS` (asks the CMS, stores the answer); the next ones within 300 s are `HIT`s.

## Step 4: purge on change

On the CMS, add a webhook end point that points at your edge function:

```bash
./console exp:graphql:webhooks --add=edge --url=https://www.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --apply
```

Store the secret it prints once as a platform secret, then:

```ts
import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';

const revalidate = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
});
```

When an editor publishes, Cloudflare drops every stored answer tagged with the event's object, node and parent.

## Step 5: one handler for everything

```ts
import { cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';

export default {
  fetch: createEdgeHandler({
    client,
    webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }) },
    preview: {},                              // GET /api/preview, /api/preview/exit
    fallback: (incoming) => fetch(incoming),  // everything else: the origin
  }),
};
```

## Step 6: tag pages for the CDN

When a CDN keeps your pages (an origin behind Cloudflare, a platform that caches function responses), tag them:

```ts
import { withCdnTags } from '@exponentialcms/edge';

declare const cacheTags: string[];
const tagged = withCdnTags(new Response('<h1>News</h1>', { headers: { 'Cache-Control': 'public, s-maxage=300' } }), cacheTags, 'cloudflare', { request });
```

## Where next

| You want to | Read |
|---|---|
| your platform in detail | [platforms.md](platforms.md) |
| understand keys, TTLs, purges | [caching.md](caching.md) |
| every option | [configuration.md](configuration.md) |
| the webhook end point in depth | [webhooks.md](webhooks.md) |
| the router in depth | [router.md](router.md) |
| test without a site | [testing.md](testing.md) |
| keep drafts out of caches | [security.md](security.md) |
| copy a program | [examples](../examples/README.md) |
