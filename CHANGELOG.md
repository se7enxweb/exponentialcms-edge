# Changelog

## 1.0.0 (not released yet)

- Updated: documentation: a guide per topic (getting started, installation, configuration with every option and the
  platform bindings, authentication, errors and retries, caching, platforms, SSR/SSG/edge, webhooks, router,
  languages, testing, security, performance, troubleshooting, FAQ, upgrading, maintainers, glossary), an API reference
  generated from TSDoc with an example for every export, and 12 runnable examples against a mock CMS and platform
  stand-ins; CI type-checks every code block of the documentation and runs the examples.
- Added: `exponentialWebhookFetch()`, the webhook end point as a fetch handler (raw body with a 1 MB limit).
- Added: `cachedQuery()`, `queryCacheKey()` and `isPrivateRequest()`: query answers in the Cache API with their purge
  tags, keyed by endpoint, siteaccess, document and variables; previews and signed-in requests are never cached.
- Added: `cloudflarePurgeTags()` (30 tags per call, success checked, zone id validated) and `netlifyPurge()`.
- Added: `withCdnTags()` and `createEdgeHandler()`.
- Updated: built on the shared helpers of the client: the receiver verifies over the exact bytes
  (`maxBodyBytes`), `withCdnTags` follows `applyCacheTags`/`makePrivate` (private requests include Authorization and
  session cookies; tags that do not fit give `no-store`, `overflowCacheControl` opts in to public caching).
- Updated: `cachedQuery` requires `siteaccess` and `request` (or `bypass`), takes `keyParts` (language, custom headers)
  and `prefix` for the stored tags, and does not store answers no purge could reach; `readBodyLimited` comes from the
  client.
- Updated: `cloudflarePurgeTags` retries 429 after Retry-After (bounded); `netlifyPurge(purgeCache, { prefix, extra })`;
  the router answers HEAD on the preview routes and 405 with Allow; `exponentialWebhookFetch` answers 500 when
  `invalidate` fails (`onError`).
