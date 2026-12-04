# 03: Cache keys

**Shows:** `queryCacheKey()`: the `GET` Request that keys an entry, and what goes into it.

```bash
npm run build && npm run examples -- 03
```

The key is `cacheKeyUrl` (default `https://exponential-cache.invalid/q/`) plus the SHA-256 of:

| Part | Note |
|---|---|
| the end point | `client.endpoint` |
| `siteaccess` | required; `''` for the site's own |
| `keyParts` | names lower-cased; put the client's `acceptLanguage`, custom headers and the page language here |
| the document | the exact text |
| the variables | keys sorted at every depth; `undefined` values left out; none is `{}` |

Anything the client sends that changes an answer but is not in the key makes two different answers share one entry.
