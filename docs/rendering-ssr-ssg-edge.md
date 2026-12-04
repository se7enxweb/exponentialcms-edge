# SSR, SSG and the edge

**What this is.** Where `@exponentialcms/edge` fits among the ways of rendering an Exponential front end, and how it
combines with server rendering and static builds. **When to use it.** Choosing an architecture. Per-platform detail is
in [platforms.md](platforms.md).

Quick example, edge rendering from cached answers:

```ts
import { cachedQuery, withCdnTags } from '@exponentialcms/edge';

export async function render(incoming: Request): Promise<Response> {
  const { data, cacheTags } = await cachedQuery(client, '{ siteaccess { name } }', undefined, { cache: edgeCache, siteaccess: 'site', request: incoming });
  return withCdnTags(new Response(`<h1>${JSON.stringify(data)}</h1>`, { headers: { 'Content-Type': 'text/html' } }), cacheTags, 'cloudflare', { request: incoming });
}
```

## The options

| Architecture | Where pages are built | This package |
|---|---|---|
| **edge rendering** | in the edge function, per request | `cachedQuery` for the data, `withCdnTags`, the webhook route |
| **SSR on a server** (Node) | on your server | `@exponentialcms/node`; this package only for an edge webhook in front |
| **SSR behind a CDN** | your origin; the CDN keeps pages | `withCdnTags` on the origin's pages (or the framework adapter's helper), `cloudflarePurgeTags`/`netlifyPurge` in the webhook |
| **SSG** | at build time | the webhook route can trigger a rebuild instead of a purge |
| **edge proxy** | your origin; the edge adds routes | `createEdgeHandler` with `fallback: (r) => fetch(r)` |

## Edge rendering

- Data comes from `cachedQuery`; a page is assembled from several cached answers (page, menu, footer), each with
  its own entry and tags.
- Previews and signed-in visitors pass through uncached, automatically, as long as you pass the request.
- The page itself is not cached by Cloudflare's edge (a Worker's own response); its data is.

## SSR behind a CDN

The origin (Next.js, Nuxt, Node) renders pages; the CDN keeps them. Tag each page with the tags of every query it
ran, and purge from an edge webhook route:

```ts
import { cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';

export default {
  fetch: createEdgeHandler({
    webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }) },
    fallback: (incoming) => fetch(incoming), // the origin renders the page
  }),
};
```

## SSG

A static build has no cache to purge. Point the webhook at an edge route that verifies the signature and then calls
your build hook; never expose an unsigned build hook as the webhook URL.

```ts
import { exponentialWebhookFetch } from '@exponentialcms/edge';

declare const BUILD_HOOK_URL: string;
export const rebuild = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: async () => {
    const response = await fetch(BUILD_HOOK_URL, { method: 'POST' });
    if (!response.ok) throw new Error(`build hook ${response.status}`); // 500: the CMS retries
  },
});
```
