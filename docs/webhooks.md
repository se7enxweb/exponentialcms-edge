# The webhook end point (deep dive)

**What this is.** `exponentialWebhookFetch()` in detail: setting up the CMS side, every answer it gives, how a
failed purge becomes a retry, de-duplication at the edge, and recipes. **When to use it.** Purging edge caches when
content changes.

Quick example:

```ts
import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';

export const revalidate = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
});
```

## On the CMS

```bash
./console exp:graphql:webhooks --add=edge --url=https://www.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --siteaccess=site
./console exp:graphql:webhooks --add=edge --url=https://www.example.com/api/revalidate \
    --events=publish,update,move,hide,reveal,trash,delete,clear --siteaccess=site --apply
./console exp:graphql:webhooks --test=edge --apply
```

The `--apply` run prints the signing secret **once**. The end point must send `Payload=event` (the default). The CMS
sends deliveries from a cronjob, retries non-2xx answers after 30 s doubling up to an hour, at most 8 times, and does
not follow redirects.

## What the handler does

1. Not `POST`: **405** `POST only`, `Allow: POST`, `Cache-Control: no-store`.
2. The body was already read by something before: **500**.
3. Reads the body raw, at most `limitBytes` (1 MiB): a declared or streamed body above it is **413**.
4. Checks `X-Exponential-Timestamp` (within `toleranceSeconds`, 300) and `X-Exponential-Signature` (HMAC-SHA-256 over
   `<timestamp>.<raw body>`, constant time): **401** with `missing`, `stale_timestamp` or `bad_signature`.
5. Parses JSON and finds `data.contentEvent`: else **400**.
6. A delivery id (`X-Exponential-Delivery`) handled in this isolate before: **200** `duplicate`.
7. Computes the tags (`c<object>`, `l<node>`, `pl`/`l` of parents; `ez-all` for an event without ids; none for
   `ping`), adds `tagPrefix`, calls `invalidate(tags, event)`, then `onEvent`.
8. **204**. If step 7 threw: `onError(error)` and **500**, so the CMS retries; the delivery is not remembered.

| Status | Body | Retried by the CMS |
|---|---|---|
| 204 | none | no |
| 200 | `duplicate` | no |
| 400 | reason | yes (fix the end point: `Payload=event`) |
| 401 | `missing` / `stale_timestamp` / `bad_signature` | yes |
| 405 | `POST only` | yes |
| 413 | reason | yes |
| 500 | `the event could not be handled` | yes |

## Failed purges become retries

`cloudflarePurgeTags` and `netlifyPurge` throw when the CDN refuses. The handler turns that into a 500, and the CMS
sends the same delivery again later, for hours. A purge that fails because of a wrong token keeps failing: watch
`onError` and the CMS's delivery log (`./console exp:graphql:webhooks --log`).

## De-duplication at the edge

The receiver remembers delivery ids **per isolate** (Workers) or process. Isolates are many and short-lived, so a
repeated delivery may reach a fresh isolate and be purged twice. Purging is idempotent, so this is harmless. If your
`invalidate` does something that must happen once, de-duplicate by `event.id` in shared storage (KV, Durable
Objects, a database).

## Recipes

Purge the search tag too:

```ts
import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';

const purge = cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN });
export const withSearch = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: (tags) => purge(tags.includes('ez-all') ? tags : [...tags, 'dq']),
});
```

Purge two CDNs:

```ts
import { cloudflarePurgeTags, exponentialWebhookFetch, netlifyPurge } from '@exponentialcms/edge';

const cloudflare = cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN });
const netlify = netlifyPurge(purgeCache);
export const both = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: async (tags) => {
    await Promise.all([cloudflare(tags), netlify(tags)]); // one failure: 500, both retried (purging twice is harmless)
  },
});
```

Log what was purged:

```ts
import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';

export const logged = exponentialWebhookFetch({
  secret: env.EXPONENTIAL_WEBHOOK_SECRET,
  invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
  onEvent: (event, info) => console.log(info.name, event.objectId, info.tags.join(' '), info.delivery),
  onError: (error) => console.error('purge failed; the CMS will retry', error),
});
```

## Do not

- read the body before the handler (`await request.json()` in a middleware): the signature needs the raw bytes, and
  the handler answers 500;
- set both `tagPrefix` and the purge function's `prefix`;
- answer 2xx yourself before the purge finished: the CMS would not retry a failure.
