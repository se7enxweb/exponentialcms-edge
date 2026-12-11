# Changelog

## 1.0.3 (2026-12-10)

- Updated: Published from GitHub Actions with npm provenance: the package page on npmjs.com links the commit
  and the workflow run that built this version. The code is the same as in 1.0.2.

## 1.0.2 (2026-12-09)

The first release on npm. The GitHub tag v1.0.0 marks an earlier state of this work and was never published
to npm; everything since the start of the package is listed here.

- Added: runtime cases (test/runtime/cases.mjs) run in CI in Node.js, Bun and workerd (Cloudflare Workers, through
  Miniflare) against a real HTTP server: cached queries (an in-memory cache, and workerd's own Cache API), the webhook handler with signed `Request`s and streamed bodies, the Cloudflare purge with
  batches and a real 429, and the router with page tags. The README's runtime table says so.
- Updated: the README follows the shared structure (install, quick start, API reference, configuration, errors,
  runtime compatibility, security, related packages, documentation, contributing) and names what Exponential needs:
  6.0.15 or later (main), with the GraphQL API and webhooks switched on.
- Updated: the development pin of `@exponentialcms/client` follows its main branch, which calls `fetch` as a plain
  function (workerd refused it as a method of the client). That client also purges the search answers (`dq`) for
  every event that changes content, so the webhook's tags of a publish or update now end in `dq`; the tests and
  examples expect it.
- Updated: CI fails on a failing release gate (gates-blocking), now that the package passes every gate.
- Updated: The license expression is `MIT OR LGPL-2.1-or-later OR GPL-2.0-or-later`, in that order everywhere.
  LICENSING.md explains the choice, the texts are in the root (LICENSE-*) and in LICENSES/ with REUSE.toml, so
  GitHub and npm both detect the licenses.
- Added: CONTRIBUTING.md, and the release workflow: a tag `v<version>` on main publishes the package to npm with
  provenance after the release gates (metadata, license, docs, npm pack contents, publint, Are the types wrong?).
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
