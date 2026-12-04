# 12: Several sites in one zone

**Shows:** the `prefix` of `cachedQuery()`, `withCdnTags()` and `cloudflarePurgeTags()`, and `cacheKeyUrl` per site.

```bash
npm run build && npm run examples -- 12
```

The rule: **one prefix per site, set in one place on each side.**

| Side | Where the prefix goes |
|---|---|
| stored answers | `cachedQuery({ prefix })` |
| pages | `withCdnTags(response, tags, cdn, { prefix })` |
| purge | `cloudflarePurgeTags({ prefix })` or `netlifyPurge(purgeCache, { prefix })` |
| the webhook receiver | **nothing**: leave `tagPrefix` empty, or the purge names `blog_blog_c58` |

Give each site its own `cacheKeyUrl` too, so their entries cannot share keys even when the documents match.
