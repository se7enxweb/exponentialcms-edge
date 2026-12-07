# Maintainer guide

**What this is.** How `@exponentialcms/edge` is built, tested, documented and released: architecture, build, CI, how
to add a platform or an option, how to follow the CMS's changes, and the release checklist. **When to use it.**
Before your first pull request and before every release.

Quick example, the full local check that CI runs:

```bash
npm ci
npm run lint && npm run typecheck && npm test && npm run build && npm run check:cjs && npm run docs:check && npm run examples && npm pack --dry-run
```

## Architecture

```text
src/
  index.ts     the public API: every export, nothing else
  cache.ts     cachedQuery, queryCacheKey, isPrivateRequest, CacheLike
  webhook.ts   exponentialWebhookFetch (on the client's createWebhookReceiver), DEFAULT_BODY_LIMIT
  purge.ts     cloudflarePurgeTags, netlifyPurge, CdnPurgeError
  headers.ts   withCdnTags (on the client's applyCacheTags and makePrivate)
  router.ts    createEdgeHandler (on the client's preview handlers)
test/          unit tests (node:test) with a fake cache and fake fetch functions
contract/      cachedQuery against a real demo site
examples/      runnable examples; _mock/ holds the mock CMS and the platform stand-ins
scripts/       build, test, CommonJS check, docs and examples tooling
docs/          these documents; api-reference.md is generated
```

Design rules:

- **Web APIs only.** No Node built-ins, no platform SDK imports: platform pieces are parameters (`cache`, `fetch`,
  `purgeCache`, `waitUntil`, `sleep`). That keeps the package on every edge runtime and testable on Node.
- **The client does the CMS work.** Signatures, tags, private headers, preview routes come from
  `@exponentialcms/client` (a peer); this package composes them for the edge. Fix such behavior in the client.
- **Safe by default.** Required `siteaccess` and `request`, private requests never cached, unreachable entries never
  stored, purge failures surfaced as 500 so the CMS retries.
- **No global state** except the receiver's per-isolate delivery memory.

## Build and scripts

| Script | Does |
|---|---|
| `npm run build` | cleans `dist/`, compiles ESM and CommonJS, marks `dist/cjs` as CommonJS |
| `npm run check:cjs` | requires the CommonJS build by the package name |
| `npm run typecheck`, `npm run lint` | `tsc --noEmit`; ESLint strict |
| `npm test` | unit tests on Node's test runner |
| `npm run test:contract` | against `EXPONENTIAL_CONTRACT_URL` (a demo site, never production) |
| `npm run docs:api` | regenerates `docs/api-reference.md` from TSDoc |
| `npm run docs:check` | fails on a stale reference or an export without TSDoc and `@example`; type-checks every code block of README, docs and example READMEs against the build |
| `npm run examples` | compiles and runs every example against the mock |

`docs:check` and `examples` import the package by its name, resolved to `dist/`: build first. The peer
`@exponentialcms/client` is a development dependency pinned to a commit of its repository; update the pin when the
client changes behavior this package relies on.

On a shared host run builds niced and one at a time.

## CI

`.github/workflows/ci.yml`, job `check` on Node 20, 22, 24 for every push to `main`, every pull request, and on
demand: install, lint, typecheck, test, build, CommonJS check, docs check, examples, `npm pack --dry-run`.

Job `runtimes` (the shared `runtimes.yml`) runs `test/runtime/cases.mjs` in Node.js, Bun and workerd against an
echo server: cached queries, the webhook handler, the Cloudflare purge and the router with each runtime's own
`fetch`, `Request`, `Response`, streams, Web Crypto and Cache API. A case uses only the built package, its client peer
and Web APIs. Deno is left out until the client peer's development pin is a registry version: Deno resolves a
bare import through package.json and does not accept a `github:` source there.

## Documentation rules

- Every export has a TSDoc summary and an `@example` with a ` ```ts ` block (enforced).
- `docs/api-reference.md` is generated; never edit it by hand.
- Every code block names its language; TypeScript blocks compile against the build and may use the ambient names of
  `scripts/doc-globals.d.ts` (`client`, `request`, `ctx`, `env`, `edgeCache`, `purgeCache`, `render`). Blocks that need
  a platform's own globals (`Netlify.env`, `Deno.serve`) either `declare` them in the block or are preceded by
  `<!-- doc-check: skip -->`.
- Every page opens with **What this is / When to use it** and a quick example; terms follow [glossary.md](glossary.md).
- The background, glossary and upgrade pages are shared by every `@exponentialcms/*` package: change them in all.

## Adding things

### A platform

1. Check what it offers: a Cache API (`match`/`put`), a purge API, secrets, `waitUntil`.
2. If it has a purge by tag, add an `invalidate` factory in `src/purge.ts` that takes the platform's function or a
   `fetch` (never imports its SDK), validates its options at construction, and throws on refusal.
3. Export it, document it (TSDoc, [configuration.md](configuration.md), a section of [platforms.md](platforms.md),
   the table in [installation.md](installation.md)), add an example with a stand-in in `examples/_mock/cache.ts`.
4. If its CDN reads another tag header, the header belongs in the client's `CdnName` first.

### An option

Add it to the options interface with a TSDoc comment stating the default; keep the default behavior (a minor
release); test it; add it to [configuration.md](configuration.md).

### A field or datatype of the CMS

Nothing to do here: the package caches whatever data the client returns. Generated types belong to
`@exponentialcms/codegen`, value formats to `@exponentialcms/datatypes`; update the shared datatype table of
[exponential-background.md](exponential-background.md) in every package.

### A new tag kind of the CMS

Tags pass through unchanged as long as they are plain names (`[A-Za-z0-9_.-]`). Which tags an event purges is decided
by the client's `tagsForEvent`.

## Following the CMS's schema

Nothing is generated from the schema here. When the CMS changes its cache tags, headers or webhook format, the
client changes first; then update the client pin, run the contract test against the new demo image, and update the
background page.

## Release checklist

A maintainer releases by hand. **A published version is permanent** on npm and as a git tag: never changed, moved or
re-published; a mistake is fixed by the next version.

1. Choose the version ([upgrading.md](upgrading.md)); check existing ones first: `git fetch --tags`,
   `git tag -l 'v*' --sort=version:refname | tail -5`, `npm view @exponentialcms/edge versions`.
2. The peer range of `@exponentialcms/client` must name a published client version.
3. Bump `version` and date the `CHANGELOG.md` heading in one commit; the full check green locally and in CI.
4. `npm pack` and inspect: `dist/`, `src/`, `docs/`, `README.md`, `LICENSE`, `CHANGELOG.md` only.
5. Tag `v<version>`, push the tag, publish with the maintainers' credentials, create the GitHub release.
