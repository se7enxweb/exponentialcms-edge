# 07: Purging Netlify by tag

**Shows:** `netlifyPurge()` and `NetlifyPurgeCacheLike`, with the options `prefix` and `extra`.

```bash
npm run build && npm run examples -- 07
```

<!-- doc-check: skip -->
```ts
import { purgeCache } from '@netlify/functions';
import { exponentialWebhookFetch, netlifyPurge } from '@exponentialcms/edge';

export default exponentialWebhookFetch({ secret: Netlify.env.get('EXPONENTIAL_WEBHOOK_SECRET') ?? '', invalidate: netlifyPurge(purgeCache) });
```

The block above needs Netlify's runtime types (`Netlify.env`) and `@netlify/functions`, which this package does not
install, so it is not compiled; `main.ts` runs the same calls against a stand-in.

All tags of one event go in **one** call. Tags are prefixed, de-duplicated and filtered to plain names; an empty list
makes no call. Pages are tagged for Netlify with `withCdnTags(response, tags, 'netlify')`.
