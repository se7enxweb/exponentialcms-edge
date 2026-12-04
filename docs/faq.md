# FAQ

**What this is.** Short answers about `@exponentialcms/edge`. **When to use it.** Before opening an issue.

Quick example: *Can I use only the webhook handler?* Yes, every export works alone:

```ts
import { exponentialWebhookFetch } from '@exponentialcms/edge';

export default exponentialWebhookFetch({ secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: (tags) => console.log(tags) });
```

**Does it cache whole pages?**
No. It caches query answers (`cachedQuery`) and tags pages for a CDN that caches them (`withCdnTags`). On Cloudflare
a Worker's own responses are not edge-cached anyway.

**Why must I pass `siteaccess` when the client already has it?**
The client keeps its options private; the cache cannot read them, and two siteaccesses must never share an entry.

**Why must I pass `request`?**
So previews and signed-in visitors are never cached. Forgetting it would cache drafts; so it is required.

**Can I cache queries made with an API key?**
Not safely with `cachedQuery`: the key does not change the cache key. Use `bypass: true` for such queries.

**Why is everything a MISS in `wrangler dev`?**
Cloudflare's Cache API stores entries only on routes of a zone, not on `workers.dev` or locally.

**Does Deno Deploy purge by tag?**
No; its Cache API has no tag purge. Use TTLs or delete known keys.

**Why 30 tags per Cloudflare call?**
It is the per-request limit this package was written against; lower `batchSize` if your plan allows fewer.

**Is the KV store supported?**
Any object with `match(request)` and `put(request, response)` is a cache (`CacheLike`); write a small adapter over KV
if you prefer it. Purging by tag is then your `invalidate`'s job.

**Does it work without Cloudflare or Netlify?**
Yes: `cachedQuery`, `withCdnTags` (Fastly, Akamai, `exponential`), the webhook handler and the router work anywhere
with Web APIs; write `invalidate` for your CDN.

**Where are the client's options documented?**
In `@exponentialcms/client`'s documentation. The essentials of the CMS are in
[exponential-background.md](exponential-background.md).
