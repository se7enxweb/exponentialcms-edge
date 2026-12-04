// createEdgeHandler(): the webhook route, the preview routes, your own routes, 405 and the fallback.
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { createEdgeHandler, type EdgeHandlerOptions, type EdgeRouteHandler, type ExecutionContextLike } from '@exponentialcms/edge';
import { fakeContext } from '../_mock/cache.js';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: { ExponentialPreviewCheck: (r) => (r.variables?.['token'] === 'exp1.ok' ? { data: { preview: { id: 1 } } } : { data: { preview: null } }) },
});
const client = createClient({ url: 'https://cms.example.com', fetch: site.fetch });

const health: EdgeRouteHandler = () => new Response('ok');
const seenContexts: (ExecutionContextLike | undefined)[] = [];
const options: EdgeHandlerOptions = {
  client,
  webhook: { secret: 'whsec', invalidate: () => undefined, route: '/hooks/exponential' },
  preview: { route: '/preview', exitRoute: '/preview/exit', maxAgeSeconds: 300 },
  routes: {
    '/health': health, // any method
    'GET /api/menu': (_request, context) => {
      seenContexts.push(context);
      return Response.json({ items: [] });
    },
  },
  fallback: (request) => new Response(`origin for ${new URL(request.url).pathname}`), // e.g. (request) => fetch(request)
};
const handle = createEdgeHandler(options);
const at = (path: string, init?: RequestInit) => handle(new Request(`https://www.example.com${path}`, init), fakeContext());

assert.equal(await (await at('/health', { method: 'DELETE' })).text(), 'ok');
assert.equal((await at('/api/menu')).status, 200);
assert.ok(seenContexts[0], 'the context reaches your route');

const wrongMethod = await at('/api/menu', { method: 'POST' });
assert.equal(wrongMethod.status, 405);
assert.equal(wrongMethod.headers.get('Allow'), 'GET');

const hookGet = await at('/hooks/exponential');
assert.equal(hookGet.status, 405);
assert.equal(hookGet.headers.get('Allow'), 'POST');
assert.equal((await at('/hooks/exponential', { method: 'POST', body: '{}' })).status, 401);

const entered = await at('/preview?token=exp1.ok&to=/news');
assert.equal(entered.status, 307);
assert.match(entered.headers.get('Set-Cookie') ?? '', /exp_preview=exp1\.ok; Path=\/; HttpOnly; SameSite=Lax; Max-Age=300; Secure/);
assert.equal((await at('/preview?token=exp1.nope')).status, 401);
assert.equal((await at('/preview', { method: 'HEAD' })).status, 400);
assert.match((await at('/preview/exit?to=/news')).headers.get('Set-Cookie') ?? '', /Max-Age=0/);

const other = await at('/about');
show(await other.text());
assert.equal(createEdgeHandler({}) instanceof Function, true);
assert.equal((await createEdgeHandler({})(new Request('https://www.example.com/x'))).status, 404, 'default fallback');

assert.throws(() => createEdgeHandler({ preview: {} }), TypeError, 'preview routes need a client');
assert.throws(() => createEdgeHandler({ routes: { 'get /x': health } }), TypeError, 'methods are upper case');
