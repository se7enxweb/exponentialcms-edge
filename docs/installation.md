# Installation

**What this is.** How to add `@exponentialcms/edge` and its peer `@exponentialcms/client` to a project, with each
package manager and on each edge platform. **When to use it.** Setting up a project.

Quick example:

```bash
npm install @exponentialcms/client @exponentialcms/edge
```

## Package managers

| Tool | Command |
|---|---|
| npm | `npm install @exponentialcms/client @exponentialcms/edge` |
| pnpm | `pnpm add @exponentialcms/client @exponentialcms/edge` |
| Yarn | `yarn add @exponentialcms/client @exponentialcms/edge` |
| Bun | `bun add @exponentialcms/client @exponentialcms/edge` |
| Deno | `import { cachedQuery } from 'npm:@exponentialcms/edge'` (and `npm:@exponentialcms/client`), or `deno add npm:@exponentialcms/edge npm:@exponentialcms/client` |

`@exponentialcms/client` is a **peer dependency** (`^1.0.0`): install it yourself, once, so your code and this
package share one copy. The package has no other runtime dependency.

### Before the first npm release

Until 1.0.0 is on the npm registry, install both from GitHub (they build themselves on install):

```bash
npm install github:se7enxweb/exponentialcms-client github:se7enxweb/exponentialcms-edge
pnpm add github:se7enxweb/exponentialcms-client github:se7enxweb/exponentialcms-edge
yarn add @exponentialcms/client@github:se7enxweb/exponentialcms-client @exponentialcms/edge@github:se7enxweb/exponentialcms-edge
bun add github:se7enxweb/exponentialcms-client github:se7enxweb/exponentialcms-edge
```

Pin commits (`#<commit>`) for reproducible builds.

## Platforms

| Platform | What the package uses there | Tested in CI | Notes |
|---|---|---|---|
| Node.js 20, 22, 24 | everything, with an in-memory cache in tests | yes, every push | the test and example suites run here |
| Cloudflare Workers | `caches.default`, `ctx.waitUntil`, `fetch`, Web Crypto | no | the Cache API keeps entries on routes of a zone only, not on `workers.dev` |
| Deno Deploy | `caches.open()`, `Deno.serve` | no | no purge by tag in Deno's cache: rely on `ttlSeconds` |
| Netlify edge functions | `fetch` handlers, `purgeCache` of `@netlify/functions` | no | tag pages with `Netlify-Cache-Tag` |
| Vercel edge functions | `fetch` handlers | no | without a Cache API, use `bypass` or let the CDN keep pages |
| Bun, browsers' service workers | standard Web APIs | no | any object with `match`/`put` is a cache |

"No" means: the package uses only standard Web APIs these platforms provide, but CI does not run there. Report a
problem on one of them as a bug. The platform notes are in [platforms.md](platforms.md).

## Bundling

Edge platforms bundle your code (Wrangler, Vercel, Netlify, Deno). The package is ESM, has `sideEffects: false`, and
uses no Node built-ins, so it bundles without polyfills or `nodejs_compat`. Import only what you use.

| Import | Resolves to |
|---|---|
| `import { ... } from '@exponentialcms/edge'` | `dist/esm/index.js` with types |
| `require('@exponentialcms/edge')` | `dist/cjs/index.js` with types (Node tooling, tests) |

## TypeScript

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "strict": true
  }
}
```

On Cloudflare, add `@cloudflare/workers-types` (or the types Wrangler generates) for `caches.default`,
`ExecutionContext` and `env`. The package's own types need only the DOM `Request`, `Response` and `Headers`.

## Checking the installation

```bash
node --input-type=module -e "import('@exponentialcms/edge').then(m => console.log(Object.keys(m).join(' ')))"
```
