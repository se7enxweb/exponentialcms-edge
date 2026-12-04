# 05: The webhook fetch handler

**Shows:** `exponentialWebhookFetch()`, `WebhookFetchOptions` (`limitBytes`, `onError` and every option of the
client's webhook receiver), `DEFAULT_BODY_LIMIT`.

```bash
npm run build && npm run examples -- 05
```

| Status | When |
|---|---|
| 204 | verified, new delivery, `invalidate` done |
| 200 | a delivery id handled before (in this isolate) |
| 400 | not JSON, or no `data.contentEvent` (`Payload=event` is needed) |
| 401 | `missing`, `stale_timestamp` or `bad_signature` |
| 405 | not `POST` (with `Allow: POST`) |
| 413 | body above `limitBytes` (1 MiB by default) |
| 500 | `invalidate` or `onEvent` threw (Exponential retries), or the body was already read |

The 405 and 500 answers of the handler itself carry `Cache-Control: no-store`.
