# 06: Purging Cloudflare by tag

**Shows:** `cloudflarePurgeTags()`, `CloudflarePurgeOptions` (every option), `CdnPurgeError`.

```bash
npm run build && npm run examples -- 06
```

- One `POST https://api.cloudflare.com/client/v4/zones/<zone>/purge_cache` with `{"tags": [...]}` per batch of
  `batchSize` (30 at most) tags, after prefixing, de-duplicating and dropping tags that are not plain names.
- Every answer must say `"success": true`; otherwise `CdnPurgeError` with the HTTP status and Cloudflare's error
  codes and messages (never the token).
- A 429 is retried after its `Retry-After` (else 1, 2, 4 ... seconds), at most `maxRetries` times, and only when the
  wait is at most `maxRetryDelayMs`.
- `zoneId` must be 32 hexadecimal characters, `apiToken` non-empty without spaces: checked when the function is made.

Use an API token with **Zone > Cache Purge** of that one zone.
