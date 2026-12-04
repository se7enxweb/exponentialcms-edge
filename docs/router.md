# The router (deep dive)

**What this is.** `createEdgeHandler()`: a small, exact-path router that puts the webhook route, the preview routes
and your own routes into one `fetch(request, ctx)` handler. **When to use it.** An edge function that serves these
routes and passes everything else to your app or origin.

Quick example:

```ts
import { createEdgeHandler } from '@exponentialcms/edge';

export default {
  fetch: createEdgeHandler({
    routes: { 'GET /health': () => new Response('ok') },
    fallback: (incoming) => fetch(incoming),
  }),
};
```

## Routes

| Source | Key | Methods |
|---|---|---|
| `webhook` | `POST <webhook.route ?? '/api/revalidate'>` | POST |
| `preview` | `<preview.route ?? '/api/preview'>` | GET, HEAD |
| `preview` | `<preview.exitRoute ?? '/api/preview/exit'>` | GET, HEAD |
| `routes` | `"GET /path"`, `"POST /path"`, any upper-case method, or `"/path"` for every method | as given |

Matching, in order:

1. the exact `METHOD path` key;
2. the any-method key `/path`;
3. a key with the same path but another method: **405** with `Allow: <methods>` and `Cache-Control: no-store`;
4. `fallback(request, ctx)` (default: **404** `not found`).

Paths are compared exactly as `new URL(request.url).pathname`: no patterns, no parameters, no trailing-slash
folding, case-sensitive. The query string is ignored for matching. Routes of `routes` are added after the built-in
ones, so a key in `routes` replaces a built-in route with the same key.

## The preview routes

They are `createPreviewHandler` and `createPreviewExitHandler` of `@exponentialcms/client`:

| Route | Answers |
|---|---|
| `/api/preview?token=<t>&to=/path` | 307 with an `HttpOnly; SameSite=Lax` cookie (`Secure` on https) when the CMS accepts the token; 400 without a well-formed token; 401 when refused; 503 when the CMS cannot be asked |
| `/api/preview/exit?to=/path` | 307, cookie dropped |

`to` is reduced to a path of this site (`safeRedirectPath`). `client` is required with `preview` (a `TypeError`
otherwise); it needs no credentials, since a preview token is its own permission.

## Errors at construction

| Mistake | Result |
|---|---|
| `preview` without `client` | `TypeError` |
| a route key like `get /x`, `GET x`, `GET  /x` | `TypeError: a route is "METHOD /path" or "/path"` |
| `webhook` with an empty secret or a bad `limitBytes` | `TypeError` from `exponentialWebhookFetch` |

Build the handler once per isolate (module level) when the options do not depend on the request.

## Beyond this router

It is deliberately small. For path parameters, middleware chains or many routes, use your framework's router (Hono,
itty-router, the platform's file routing) and mount the handlers of this package on it:

```ts
import { exponentialWebhookFetch } from '@exponentialcms/edge';

const webhook = exponentialWebhookFetch({ secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: () => undefined });
// app.post('/api/revalidate', (c) => webhook(c.req.raw))   // Hono
```
