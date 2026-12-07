// Runtime cases of @exponentialcms/edge: run by exponentialcms-ci's runtime matrix in Node.js, Bun, Deno and workerd
// against its echo server. They use the built package, a real client of @exponentialcms/client, and nothing but each
// runtime's own fetch, Request, Response, Headers, streams, Web Crypto and (where the runtime has one) Cache API.
/* global fetch, caches, Headers, ReadableStream, Request, Response */
import { createClient, signWebhook } from '@exponentialcms/client';
import {
  CdnPurgeError,
  cachedQuery,
  cloudflarePurgeTags,
  createEdgeHandler,
  exponentialWebhookFetch,
  withCdnTags,
} from '../../dist/esm/index.js';

const ZONE = '0123456789abcdef0123456789abcdef';
const DOC = 'query ($id: Int) { node(id: $id) { name } }';

const site = (base) => createClient({ url: base, siteaccess: 'site', retry: false });

/** A Cache API stand-in on Request and Response only, for runtimes without one (Node.js, Bun). */
class MemoryCache {
  constructor() {
    this.entries = new Map();
    this.puts = 0;
  }
  async match(request) {
    const hit = this.entries.get(request.url);
    return hit ? hit.clone() : undefined;
  }
  async put(request, response) {
    this.puts++;
    this.entries.set(request.url, response.clone());
  }
}

async function log(base) {
  return (await fetch(`${base}/log`)).json();
}

async function signed(event, secret = 'runtime-secret', url = 'https://edge.example/api/revalidate', delivery = String(event.id)) {
  const body = JSON.stringify({ data: { contentEvent: event }, extensions: {} });
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request(url, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json', 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook(secret, ts, body), 'X-Exponential-Delivery': delivery },
  });
}

/** A fetch for cloudflarePurgeTags that sends each purge call to the echo server instead of Cloudflare. */
function purgeThroughEcho(base, calls, extraHeaders = {}) {
  return async (url, init) => {
    const purge = JSON.parse(String(init.body));
    calls.push({ url, tags: purge.tags, authorization: new Headers(init.headers).get('Authorization') });
    const response = await fetch(`${base}/api/graphql`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      body: JSON.stringify({ query: 'purge', variables: purge }),
    });
    if (response.status !== 200) return response;
    const { data } = await response.json();
    return Response.json({ success: true, errors: [], result: { tags: data.echo.variables.tags } });
  };
}

export default [
  {
    name: 'cachedQuery: a MISS goes to the site and stores the answer with its tags, the HIT is read without a request',
    async run({ base, assert }) {
      await fetch(`${base}/log/reset`, { method: 'POST' });
      const cache = new MemoryCache();
      const client = site(base);
      const options = { cache, siteaccess: 'site', request: new Request('https://www.example.com/about'), ttlSeconds: 60 };
      const first = await cachedQuery(client, DOC, { id: 2 }, options);
      assert.equal(first.cache, 'MISS');
      assert.deepEqual(first.data.echo.variables, { id: 2 });
      assert.deepEqual(first.cacheTags, ['ez-all', 'c1']);
      assert.equal(cache.puts, 1);
      const stored = [...cache.entries.values()][0];
      assert.equal(stored.headers.get('Cache-Tag'), 'ez-all,c1');
      const second = await cachedQuery(client, DOC, { id: 2 }, options);
      assert.equal(second.cache, 'HIT');
      assert.deepEqual(second.data, first.data);
      assert.deepEqual(second.cacheTags, ['ez-all', 'c1']);
      const third = await cachedQuery(client, DOC, { id: 3 }, options);
      assert.equal(third.cache, 'MISS', 'other variables, another key');
      assert.equal((await log(base)).filter((r) => r.path === '/api/graphql').length, 2);
    },
  },
  {
    name: 'cachedQuery: a signed-in or preview request bypasses the cache, nothing is stored',
    async run({ base, assert }) {
      const cache = new MemoryCache();
      const client = site(base);
      for (const headers of [{ Authorization: 'Bearer x' }, { Cookie: 'exp_preview=abc' }, { Cookie: 'eZSESSID=1' }]) {
        const result = await cachedQuery(client, DOC, { id: 2 }, { cache, siteaccess: 'site', request: new Request('https://www.example.com/', { headers }) });
        assert.equal(result.cache, 'BYPASS');
      }
      assert.equal(cache.puts, 0);
    },
  },
  {
    name: 'cachedQuery on the runtime\'s own Cache API (caches.default or caches.open)',
    runtimes: ['deno', 'workerd'],
    async run({ base, assert, runtime }) {
      const cache = runtime === 'workerd' ? caches.default : await caches.open(`exponential-runtime-${Date.now()}`);
      const client = site(base);
      const options = { cache, siteaccess: 'site', request: null, ttlSeconds: 60, cacheKeyUrl: `https://cache-${Date.now()}.example.com/q/` };
      const first = await cachedQuery(client, DOC, { id: 7 }, options);
      assert.equal(first.cache, 'MISS');
      const second = await cachedQuery(client, DOC, { id: 7 }, options);
      assert.equal(second.cache, 'HIT');
      assert.deepEqual(second.data.echo.variables, { id: 7 });
      assert.deepEqual(second.cacheTags, ['ez-all', 'c1']);
    },
  },
  {
    name: 'exponentialWebhookFetch: a signed event purges its tags (204), forged 401, GET 405, too large 413',
    async run({ assert }) {
      const dropped = [];
      const handle = exponentialWebhookFetch({ secret: 'runtime-secret', invalidate: (tags) => void dropped.push(...tags), limitBytes: 4096 });
      assert.equal((await handle(await signed({ id: 'r1', time: 't', event: 'publish', objectId: 4 }))).status, 204);
      assert.deepEqual(dropped, ['c4', 'dq']);
      assert.equal((await handle(await signed({ id: 'r1', time: 't', event: 'publish', objectId: 4 }))).status, 200, 'a repeated delivery');
      assert.equal((await handle(await signed({ id: 'r2', time: 't', event: 'publish', objectId: 5 }, 'forged'))).status, 401);
      const get = await handle(new Request('https://edge.example/api/revalidate'));
      assert.equal(get.status, 405);
      assert.equal(get.headers.get('Allow'), 'POST');
      const stream = new ReadableStream({
        start(controller) {
          for (let i = 0; i < 8; i++) controller.enqueue(new Uint8Array(1024));
          controller.close();
        },
      });
      const big = new Request('https://edge.example/api/revalidate', { method: 'POST', body: stream, duplex: 'half' });
      assert.equal((await handle(big)).status, 413);
    },
  },
  {
    name: 'cloudflarePurgeTags: tags prefixed, de-duplicated and sent in batches of 30, the token as a Bearer',
    async run({ base, assert }) {
      const calls = [];
      const purge = cloudflarePurgeTags({ zoneId: ZONE, apiToken: 'cf-token', prefix: 'site_', fetch: purgeThroughEcho(base, calls) });
      const tags = Array.from({ length: 35 }, (_, i) => `c${i}`);
      await purge([...tags, 'c1', 'not a tag']);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].url, `https://api.cloudflare.com/client/v4/zones/${ZONE}/purge_cache`);
      assert.equal(calls[0].authorization, 'Bearer cf-token');
      assert.equal(calls[0].tags.length, 30);
      assert.equal(calls[1].tags.length, 5);
      assert.equal(calls[0].tags[0], 'site_c0');
    },
  },
  {
    name: 'cloudflarePurgeTags: a real 429 is retried after Retry-After, then thrown as CdnPurgeError without the token',
    async run({ base, assert }) {
      await fetch(`${base}/log/reset`, { method: 'POST' });
      const calls = [];
      const purge = cloudflarePurgeTags({ zoneId: ZONE, apiToken: 'cf-secret-token', maxRetries: 2, fetch: purgeThroughEcho(base, calls, { 'X-Echo-Status': '429' }) });
      const error = await assert.rejects(() => purge(['c1']), (e) => e instanceof CdnPurgeError);
      assert.equal(error.status, 429);
      assert.ok(!error.message.includes('cf-secret-token'), 'the token is in the message');
      assert.equal(calls.length, 3, 'one call and two retries');
      assert.equal((await log(base)).filter((r) => r.path === '/api/graphql').length, 3);
    },
  },
  {
    name: 'createEdgeHandler: the webhook route, 405 with Allow, own routes and a cached fallback with page tags',
    async run({ base, assert }) {
      const dropped = [];
      const client = site(base);
      const cache = new MemoryCache();
      const handler = createEdgeHandler({
        client,
        webhook: { secret: 'runtime-secret', invalidate: (tags) => void dropped.push(...tags) },
        routes: { 'GET /hello': () => new Response('hi') },
        fallback: async (incoming) => {
          const { data, cacheTags } = await cachedQuery(client, DOC, { id: 9 }, { cache, siteaccess: 'site', request: incoming });
          return withCdnTags(Response.json(data), cacheTags, 'cloudflare', { request: incoming, prefix: 'site_' });
        },
      });
      assert.equal((await handler(await signed({ id: 'r9', time: 't', event: 'publish', objectId: 9 }))).status, 204);
      assert.deepEqual(dropped, ['c9', 'dq']);
      const wrong = await handler(new Request('https://edge.example/api/revalidate', { method: 'PUT' }));
      assert.equal(wrong.status, 405);
      assert.equal(wrong.headers.get('Allow'), 'POST');
      assert.equal(await (await handler(new Request('https://edge.example/hello'))).text(), 'hi');
      const page = await handler(new Request('https://edge.example/about'));
      assert.equal(page.status, 200);
      assert.equal(page.headers.get('Cache-Tag'), 'site_ez-all,site_c1');
      assert.deepEqual((await page.json()).echo.variables, { id: 9 });
      const signedIn = await handler(new Request('https://edge.example/about', { headers: { Cookie: 'eZSESSID=1' } }));
      assert.equal(signedIn.headers.get('Cache-Tag'), null);
      assert.match(signedIn.headers.get('Cache-Control') ?? '', /private/);
    },
  },
];
