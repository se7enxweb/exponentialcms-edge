# Security

**What this is.** The security model of `@exponentialcms/edge`: what it guarantees about drafts, private answers,
webhooks and purge tokens, and what remains your job. **When to use it.** Before production, and in reviews of edge
code.

Quick example, the three rules:

```ts
import { createClient } from '@exponentialcms/client';
import { cachedQuery } from '@exponentialcms/edge';

// 1. an anonymous client for everything cached
const site = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
// 2. always pass the visitor's request (previews and sessions then bypass the cache)
await cachedQuery(site, '{ siteaccess { name } }', undefined, { cache: edgeCache, siteaccess: 'site', request });
// 3. secrets only from the platform's secret store: env.EXPONENTIAL_WEBHOOK_SECRET, env.CF_API_TOKEN
```

## What the package guarantees

| Risk | Guarantee |
|---|---|
| a draft cached as public | `cachedQuery` refuses to run without `request` (or `null`) or `bypass`; a request with the preview cookie, an `Authorization` header or a session cookie is never read from or written to the cache |
| a private page tagged or kept by a CDN | `withCdnTags` makes it `private, no-store`, removes tag and CDN cache headers, adds `Vary: Cookie` |
| one siteaccess's answer served in another | `siteaccess` is required and part of every key |
| an entry no purge can reach | answers whose tags do not fit one header are not stored; pages get `no-store` |
| an answer with errors cached | never stored |
| forged or replayed webhooks | HMAC-SHA-256 over the raw bytes, constant-time compare, 300 s timestamp window |
| oversized webhook bodies | read at most `limitBytes` (1 MiB), 413 beyond, without reading the rest |
| a purge token leaking | sent only in `Authorization`; never in error messages (`CdnPurgeError` names Cloudflare's codes only) |
| a malformed zone id reaching the API address | validated (32 hexadecimal characters) before use |
| header injection through tags | only tags of letters, digits, `_ . -` are written or purged |
| open redirects in previews | the preview routes redirect only to paths of this site |
| a preview token read by scripts | the cookie is `HttpOnly`, `SameSite=Lax`, `Secure` on https |

## What remains your job

- **Anonymous clients for cached queries.** The cache cannot see credentials. A client with an API key stores what
  the key's owner may see, for everybody.
- **Everything that changes an answer in the key.** A custom header or `acceptLanguage` the key does not know merges
  different answers into one entry. See [caching.md](caching.md#keys).
- **Your own session cookies.** If your front end has its own sign-in cookie, pass its name as `sessionCookie`, or
  signed-in pages will be cached.
- **Secrets.** Webhook secret and Cloudflare token as platform secrets (`wrangler secret put`), never in
  `wrangler.toml` `[vars]`, the bundle or logs. A Cloudflare token with *Zone > Cache Purge* for one zone only.
- **The raw body.** Hand the untouched request to the webhook handler.
- **Escaping.** `cachedQuery` returns data, never escaped HTML; escape names and titles, sanitize rich text
  (`@exponentialcms/richtext`).
- **`__Host-` cookie** on shared parent domains: `preview: { cookieName: '__Host-exp_preview' }` and
  `previewCookie: '__Host-exp_preview'` everywhere.

## Reporting a vulnerability

Report privately to the maintainers (the repository's security policy, or info@se7enx.com), not in a public issue.
