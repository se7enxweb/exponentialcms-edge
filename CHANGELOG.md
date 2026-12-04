# Changelog

## 1.0.0 (not released yet)

- Added: `exponentialWebhookFetch()`, the webhook end point as a fetch handler (raw body with a 1 MB limit).
- Added: `cachedQuery()`, `queryCacheKey()` and `isPrivateRequest()`: query answers in the Cache API with their purge
  tags, keyed by endpoint, siteaccess, document and variables; previews and signed-in requests are never cached.
- Added: `cloudflarePurgeTags()` (30 tags per call, success checked, zone id validated) and `netlifyPurge()`.
- Added: `withCdnTags()` and `createEdgeHandler()`.
