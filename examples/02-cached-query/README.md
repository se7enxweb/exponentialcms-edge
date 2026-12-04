# 02: Cached queries

**Shows:** `cachedQuery()`, `CachedQueryOptions`, `CachedQueryResult`, `CacheLike`; `HIT`, `MISS`, `BYPASS`; what is
stored with an entry; `waitUntil`; the option guards.

```bash
npm run build && npm run examples -- 02
```

| `cache` | When | Network | Cache |
|---|---|---|---|
| `HIT` | an entry younger than `ttlSeconds` exists | no | read |
| `MISS` | no entry, an old one, or a damaged one | yes | written (unless the answer has errors) |
| `BYPASS` | `bypass: true`, a private `request`, or tags too long for one header | yes | neither read nor written |

`cachedQuery` throws `TypeError` without `request` (or `null`) and without `bypass`: a forgotten request could store
a draft as public. See [docs/caching.md](../../docs/caching.md).
