# 11: Vercel and Netlify edge functions

**Shows:** `exponentialWebhookFetch()` exported as an edge function, `netlifyPurge()`, `cachedQuery()` with `bypass`
where a runtime has no Cache API, `withCdnTags()` with `Netlify-Cache-Tag`.

```bash
npm run build && npm run examples -- 11
```

- **Netlify**: an edge function file exports the handler as `default` and its path in `config`. Purge with
  `netlifyPurge(purgeCache)` and tag pages with `withCdnTags(response, tags, 'netlify')`.
- **Vercel**: a route of the edge runtime (`export const runtime = 'edge'`) exports `GET`/`POST` handlers. Vercel's
  edge runtime has no Cache API to keep query answers in: let the CDN keep whole pages by `Cache-Control`, or
  `bypass` the cache. See [docs/platforms.md](../../docs/platforms.md).
