# 10: Deno Deploy

**Shows:** the package on Deno Deploy: `createEdgeHandler()` as the `Deno.serve` handler, `cachedQuery()` with
`caches.open()`, `withCdnTags()` with the `exponential` header.

```bash
npm run build && npm run examples -- 10
```

On Deno:

<!-- doc-check: skip -->
```ts
import { createClient } from 'npm:@exponentialcms/client';
import { cachedQuery, createEdgeHandler } from 'npm:@exponentialcms/edge';

const cache = await caches.open('exponential');
const client = createClient({ url: Deno.env.get('EXPONENTIAL_URL') ?? '', siteaccess: 'site' });
Deno.serve(createEdgeHandler({ client, fallback: async (request) => {
  const { data } = await cachedQuery(client, '{ siteaccess { name } }', undefined, { cache, siteaccess: 'site', request });
  return Response.json(data);
} }));
```

That block uses Deno's globals and `npm:` specifiers, so it is not compiled here; `main.ts` runs the same code with
stand-ins.

Deno's Cache API has no purge by tag. Keep `ttlSeconds` short, or drop entries yourself in `invalidate`. See
[docs/platforms.md](../../docs/platforms.md#deno-deploy).
