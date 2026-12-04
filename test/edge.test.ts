import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient, signWebhook, type ExponentialClient } from '@exponentialcms/client';
import {
  CdnPurgeError,
  cachedQuery,
  cloudflarePurgeTags,
  createEdgeHandler,
  exponentialWebhookFetch,
  isPrivateRequest,
  netlifyPurge,
  queryCacheKey,
  readBodyLimited,
  withCdnTags,
  type CacheLike,
} from '../src/index.js';

/** A Cache of the Cache API in memory: match/put/delete by URL, like caches.default. */
class FakeCache implements CacheLike {
  readonly entries = new Map<string, Response>();
  puts = 0;
  async match(request: Request): Promise<Response | undefined> {
    return this.entries.get(request.url)?.clone();
  }
  async put(request: Request, response: Response): Promise<void> {
    assert.equal(request.method, 'GET', 'the Cache API keys are GET requests');
    this.puts++;
    this.entries.set(request.url, response.clone());
  }
  async delete(request: Request): Promise<boolean> {
    return this.entries.delete(request.url);
  }
}

/** A client whose fetch answers like the site, counting calls. */
function siteClient(tags = 'ez-all, c1, l2', siteaccess?: string) {
  const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
  const client = createClient({
    url: 'https://cms.example.com',
    ...(siteaccess ? { siteaccess } : {}),
    retry: false,
    fetch: async (url, init) => {
      calls.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
      const body = JSON.parse(String(init.body)) as { variables?: { id?: number } };
      return new Response(JSON.stringify({ data: { node: { id: body.variables?.id ?? 0, n: calls.length } } }), {
        headers: { 'Content-Type': 'application/json', 'X-Exponential-Cache-Tags': tags },
      });
    },
  });
  return { client, calls };
}

const DOC = 'query ($id: Int) { node(id: $id) { id } }';

async function signedRequest(event: Record<string, unknown>, secret = 's', url = 'https://edge.example/api/revalidate') {
  const body = JSON.stringify({ data: { contentEvent: event }, extensions: {} });
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request(url, {
    method: 'POST',
    body,
    headers: { 'Content-Type': 'application/json', 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook(secret, ts, body) },
  });
}

test('cachedQuery: a miss stores the answer with its tags, a hit reads it, the key holds variables and site', async () => {
  const cache = new FakeCache();
  const { client, calls } = siteClient();
  const first = await cachedQuery(client, DOC, { id: 2 }, { cache, ttlSeconds: 60 });
  assert.equal(first.cache, 'MISS');
  assert.deepEqual(first.cacheTags, ['ez-all', 'c1', 'l2']);
  const second = await cachedQuery(client, DOC, { id: 2 }, { cache, ttlSeconds: 60 });
  assert.equal(second.cache, 'HIT');
  assert.deepEqual(second.data, first.data);
  assert.deepEqual(second.cacheTags, ['ez-all', 'c1', 'l2']);
  assert.equal(calls.length, 1);
  const stored = [...cache.entries.values()][0];
  assert.equal(stored?.headers.get('Cache-Tag'), 'ez-all,c1,l2', 'Cloudflare can purge the entry by tag');
  assert.equal(stored?.headers.get('Cache-Control'), 'public, max-age=60');

  assert.equal((await cachedQuery(client, DOC, { id: 3 }, { cache })).cache, 'MISS', 'other variables, other key');
  assert.equal((await cachedQuery(client, DOC, { id: 2 }, { cache, siteaccess: 'de' })).cache, 'MISS', 'other siteaccess, other key');
  assert.equal((await cachedQuery(client, DOC, { id: 2 }, { cache, cacheKeyUrl: 'https://www.example.com/_q' })).cache, 'MISS');
  assert.equal((await cachedQuery(client, `${DOC} `, { id: 2 }, { cache })).cache, 'MISS', 'another document');
  assert.equal(calls.length, 5);
  // key order of the variables does not matter
  const a = await queryCacheKey('e', 'd', { a: 1, b: { c: 2, d: 3 } });
  const b = await queryCacheKey('e', 'd', { b: { d: 3, c: 2 }, a: 1 });
  assert.equal(a.url, b.url);
  assert.match(a.url, /^https:\/\/exponential-cache\.invalid\/q\/[0-9a-f]{64}$/);
  assert.notEqual((await queryCacheKey('e2', 'd', {})).url, (await queryCacheKey('e', 'd', {})).url, 'the endpoint is part of the key');
  await assert.rejects(queryCacheKey('e', 'd', {}, { cacheKeyUrl: 'javascript:x' }), TypeError);
});

test('cachedQuery never caches previews or signed-in requests, nor answers with errors', async () => {
  const cache = new FakeCache();
  const { client, calls } = siteClient();
  await cachedQuery(client, DOC, { id: 2 }, { cache }); // stored
  for (const headers of [{ Cookie: 'exp_preview=tok' }, { Authorization: 'Bearer x' }, { Cookie: 'a=1; eZSESSID98d=abc' }]) {
    const request = new Request('https://www.example.com/', { headers });
    const r = await cachedQuery(client, DOC, { id: 2 }, { cache, request });
    assert.equal(r.cache, 'BYPASS', JSON.stringify(headers));
  }
  assert.equal((await cachedQuery(client, DOC, { id: 2 }, { cache, bypass: true })).cache, 'BYPASS');
  assert.equal(cache.puts, 1);
  assert.equal(calls.length, 5, 'a bypass never reads the cache either');
  assert.equal(isPrivateRequest(new Request('https://x/', { headers: { Cookie: 'theme=dark' } })), false);
  assert.equal(isPrivateRequest(new Request('https://x/', { headers: { Cookie: 'sid=1' } }), { sessionCookie: /^sid$/ }), true);
  assert.equal(isPrivateRequest(undefined), false);

  const errors = createClient({
    url: 'https://cms.example.com',
    retry: false,
    fetch: async () => new Response(JSON.stringify({ data: { node: null }, errors: [{ message: 'denied' }] }), { headers: { 'Content-Type': 'application/json' } }),
  });
  const execute = (<T,>(d: string, v?: Record<string, unknown>) => errors.execute<T>(d, v, { allowPartial: true })) as ExponentialClient['execute'];
  const partial = { execute, endpoint: errors.endpoint };
  await cachedQuery(partial, DOC, { id: 9 }, { cache });
  assert.equal(cache.puts, 1, 'an answer with errors is not stored');
});

test('cachedQuery: expiry by the stored time, waitUntil, damaged entries, bad ttl', async () => {
  const cache = new FakeCache();
  const { client, calls } = siteClient();
  const pending: Promise<unknown>[] = [];
  await cachedQuery(client, DOC, { id: 1 }, { cache, ttlSeconds: 1, waitUntil: (p) => void pending.push(p) });
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  const [url, stored] = [...cache.entries.entries()][0] ?? [];
  assert.ok(url && stored);
  const old = new Headers(stored.headers);
  old.set('X-Exponential-Stored-At', String(Date.now() - 5000));
  cache.entries.set(url, new Response(await stored.clone().text(), { headers: old }));
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { cache, ttlSeconds: 1 })).cache, 'MISS', 'older than the ttl');
  cache.entries.set(url, new Response('{not json', { headers: { 'X-Exponential-Stored-At': String(Date.now()) } }));
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { cache, ttlSeconds: 60 })).cache, 'MISS', 'a damaged entry');
  assert.equal(calls.length, 3);
  await assert.rejects(cachedQuery(client, DOC, {}, { cache, ttlSeconds: 0 }), TypeError);
  // a failing cache write does not fail the query
  const broken: CacheLike = { match: async () => undefined, put: async () => { throw new Error('quota'); } };
  assert.equal((await cachedQuery(client, DOC, { id: 4 }, { cache: broken })).cache, 'MISS');
});

test('cloudflarePurgeTags: 30 tags per call, success checked, zone validated, token never in a message', async () => {
  const sent: { url: string; auth: string; tags: string[] }[] = [];
  const fetch = async (url: string, init: RequestInit): Promise<Response> => {
    sent.push({ url, auth: (init.headers as Record<string, string>)['Authorization'] ?? '', tags: (JSON.parse(String(init.body)) as { tags: string[] }).tags });
    return Response.json({ success: true, errors: [], result: { id: 'x' } });
  };
  const zoneId = '0123456789abcdef0123456789abcdef';
  const purge = cloudflarePurgeTags({ zoneId, apiToken: 'tok-123', fetch, prefix: 's_' });
  const tags = Array.from({ length: 65 }, (_, i) => `c${i}`);
  await purge([...tags, 'c1', 'bad tag']);
  assert.equal(sent.length, 3);
  assert.deepEqual(sent.map((s) => s.tags.length), [30, 30, 5]);
  assert.equal(sent[0]?.url, `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`);
  assert.equal(sent[0]?.auth, 'Bearer tok-123');
  assert.equal(sent[0]?.tags[0], 's_c0');
  await purge([]);
  assert.equal(sent.length, 3, 'nothing to purge, no call');

  const refused = cloudflarePurgeTags({
    zoneId,
    apiToken: 'secret-token-value',
    fetch: async () => Response.json({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }, { status: 403 }),
  });
  await assert.rejects(refused(['c1']), (error: unknown) => {
    assert.ok(error instanceof CdnPurgeError);
    assert.equal(error.status, 403);
    assert.match(error.message, /10000 Authentication error/);
    assert.doesNotMatch(error.message, /secret-token-value/);
    return true;
  });
  const notJson = cloudflarePurgeTags({ zoneId, apiToken: 't', fetch: async () => new Response('bad gateway', { status: 502 }) });
  await assert.rejects(notJson(['c1']), CdnPurgeError);
  const okFalse = cloudflarePurgeTags({ zoneId, apiToken: 't', fetch: async () => Response.json({ success: false }) });
  await assert.rejects(okFalse(['c1']), CdnPurgeError, 'HTTP 200 with success false is a failure');

  assert.throws(() => cloudflarePurgeTags({ zoneId: 'abc', apiToken: 't', fetch }), TypeError);
  assert.throws(() => cloudflarePurgeTags({ zoneId: `${zoneId}/../x`, apiToken: 't', fetch }), TypeError);
  assert.throws(() => cloudflarePurgeTags({ zoneId, apiToken: '', fetch }), TypeError);
  assert.throws(() => cloudflarePurgeTags({ zoneId, apiToken: 't', fetch, batchSize: 31 }), TypeError);
  assert.throws(() => cloudflarePurgeTags({ zoneId, apiToken: 't', fetch, prefix: 'a b' }), TypeError);
});

test('netlifyPurge wraps purgeCache({ tags })', async () => {
  const calls: unknown[] = [];
  const purge = netlifyPurge(async (o) => void calls.push(o), { siteID: 'site' });
  await purge(['ez-all', 'c1', 'c1', 'no good']);
  await purge([]);
  assert.deepEqual(calls, [{ siteID: 'site', tags: ['ez-all', 'c1'] }]);
  assert.throws(() => netlifyPurge('x' as never), TypeError);
});

test('withCdnTags: tags, join, preview, private, overflow, immutable responses', async () => {
  const page = withCdnTags(new Response('x', { headers: { 'Cache-Tag': 'ez-all' } }), ['c1'], 'cloudflare');
  assert.equal(page.headers.get('Cache-Tag'), 'ez-all,c1');
  assert.equal(await page.text(), 'x');
  assert.equal(withCdnTags(new Response('x'), ['c1', 'l2'], 'fastly').headers.get('Surrogate-Key'), 'c1 l2');
  const preview = withCdnTags(new Response('x', { headers: { 'Cache-Tag': 'old' } }), ['c1'], 'cloudflare', {
    request: new Request('https://x/', { headers: { Cookie: 'exp_preview=t' } }),
  });
  assert.equal(preview.headers.get('Cache-Tag'), null);
  assert.equal(preview.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(withCdnTags(new Response('x', { headers: { 'Cache-Control': 'private' } }), ['c1']).headers.get('Cache-Tag'), null);
  const many = withCdnTags(new Response('x'), Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare');
  assert.equal(many.headers.get('Cache-Tag'), null);
  assert.equal(many.headers.get('Cache-Control'), 'public, max-age=60');
  const redirect = withCdnTags(Response.redirect('https://x/a', 302), ['c1']);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('Cache-Tag'), 'c1');
  assert.equal(withCdnTags(new Response('x'), ['c1'], 'netlify', { prefix: 'p_' }).headers.get('Netlify-Cache-Tag'), 'p_c1');
});

test('exponentialWebhookFetch: signature, limit, method', async () => {
  const dropped: string[] = [];
  const handle = exponentialWebhookFetch({ secret: 's', invalidate: (tags) => void dropped.push(...tags), limitBytes: 1000 });
  assert.equal((await handle(await signedRequest({ id: '1', time: 't', event: 'publish', objectId: 4 }))).status, 204);
  assert.deepEqual(dropped, ['c4']);
  assert.equal((await handle(await signedRequest({ id: '1', time: 't', event: 'publish', objectId: 4 }, 'other'))).status, 401);
  assert.equal((await handle(new Request('https://x/'))).status, 405);
  assert.equal((await handle(new Request('https://x/', { method: 'POST', body: 'x'.repeat(2000) }))).status, 413);
  const used = await signedRequest({ id: '1', time: 't', event: 'clear' });
  await used.text();
  assert.equal((await handle(used)).status, 500);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < 4; i++) c.enqueue(new Uint8Array(400));
      c.close();
    },
  });
  assert.equal(await readBodyLimited(new Request('https://x/', { method: 'POST', body: stream, duplex: 'half' } as RequestInit), 1000), null);
  assert.equal((await readBodyLimited(new Request('https://x/')))?.byteLength, 0);
});

test('createEdgeHandler routes webhook, preview and own routes, and falls back', async () => {
  const client = { request: async <T>(_d: string, v?: Record<string, unknown>) => ({ preview: v?.['token'] === 'good' ? { id: 1 } : null }) as T };
  const handler = createEdgeHandler({
    client,
    webhook: { secret: 's', invalidate: () => undefined },
    preview: { maxAgeSeconds: 120 },
    routes: { 'GET /hello': () => new Response('hi'), '/any': (r) => new Response(r.method) },
    fallback: () => new Response('origin'),
  });
  assert.equal((await handler(await signedRequest({ id: '1', time: 't', event: 'clear' }))).status, 204);
  assert.equal((await handler(new Request('https://edge.example/api/revalidate'))).status, 405);
  const preview = await handler(new Request('https://edge.example/api/preview?token=good&to=//evil.example'));
  assert.equal(preview.status, 307);
  assert.equal(preview.headers.get('Location'), '/');
  assert.match(preview.headers.get('Set-Cookie') ?? '', /HttpOnly; SameSite=Lax; Max-Age=120; Secure/);
  assert.match((await handler(new Request('https://edge.example/api/preview/exit'))).headers.get('Set-Cookie') ?? '', /Max-Age=0/);
  assert.equal(await (await handler(new Request('https://edge.example/hello'))).text(), 'hi');
  assert.equal(await (await handler(new Request('https://edge.example/any', { method: 'DELETE' }))).text(), 'DELETE');
  assert.equal(await (await handler(new Request('https://edge.example/other'))).text(), 'origin');
  assert.equal((await createEdgeHandler({})(new Request('https://x/'))).status, 404);
  assert.throws(() => createEdgeHandler({ preview: {} }), TypeError);
  assert.throws(() => createEdgeHandler({ routes: { 'GET hello': () => new Response() } }), TypeError);
});
