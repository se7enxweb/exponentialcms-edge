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

const BASE = { siteaccess: '', request: null };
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
  const first = await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache, ttlSeconds: 60 });
  assert.equal(first.cache, 'MISS');
  assert.deepEqual(first.cacheTags, ['ez-all', 'c1', 'l2']);
  const second = await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache, ttlSeconds: 60 });
  assert.equal(second.cache, 'HIT');
  assert.deepEqual(second.data, first.data);
  assert.deepEqual(second.cacheTags, ['ez-all', 'c1', 'l2']);
  assert.equal(calls.length, 1);
  const stored = [...cache.entries.values()][0];
  assert.equal(stored?.headers.get('Cache-Tag'), 'ez-all,c1,l2', 'Cloudflare can purge the entry by tag');
  assert.equal(stored?.headers.get('Cache-Control'), 'public, max-age=60');

  assert.equal((await cachedQuery(client, DOC, { id: 3 }, { ...BASE, cache })).cache, 'MISS', 'other variables, other key');
  assert.equal((await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache, siteaccess: 'de' })).cache, 'MISS', 'other siteaccess, other key');
  assert.equal((await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache, cacheKeyUrl: 'https://www.example.com/_q' })).cache, 'MISS');
  assert.equal((await cachedQuery(client, `${DOC} `, { id: 2 }, { ...BASE, cache })).cache, 'MISS', 'another document');
  assert.equal(calls.length, 5);
  // key order of the variables does not matter
  const a = await queryCacheKey('e', 'd', { a: 1, b: { c: 2, d: 3 } }, { siteaccess: '' });
  const b = await queryCacheKey('e', 'd', { b: { d: 3, c: 2 }, a: 1 }, { siteaccess: '' });
  assert.equal(a.url, b.url);
  assert.match(a.url, /^https:\/\/exponential-cache\.invalid\/q\/[0-9a-f]{64}$/);
  assert.notEqual((await queryCacheKey('e2', 'd', {}, { siteaccess: '' })).url, (await queryCacheKey('e', 'd', {}, { siteaccess: '' })).url, 'the endpoint is part of the key');
  await assert.rejects(queryCacheKey('e', 'd', {}, { siteaccess: '', cacheKeyUrl: 'javascript:x' }), TypeError);
});

test('cachedQuery never caches previews or signed-in requests, nor answers with errors', async () => {
  const cache = new FakeCache();
  const { client, calls } = siteClient();
  await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache }); // stored
  for (const headers of [{ Cookie: 'exp_preview=tok' }, { Authorization: 'Bearer x' }, { Cookie: 'a=1; eZSESSID98d=abc' }]) {
    const request = new Request('https://www.example.com/', { headers });
    const r = await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache, request });
    assert.equal(r.cache, 'BYPASS', JSON.stringify(headers));
  }
  assert.equal((await cachedQuery(client, DOC, { id: 2 }, { ...BASE, cache, bypass: true })).cache, 'BYPASS');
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
  await cachedQuery(partial, DOC, { id: 9 }, { ...BASE, cache });
  assert.equal(cache.puts, 1, 'an answer with errors is not stored');
});

test('cachedQuery: expiry by the stored time, waitUntil, damaged entries, bad ttl', async () => {
  const cache = new FakeCache();
  const { client, calls } = siteClient();
  const pending: Promise<unknown>[] = [];
  await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, ttlSeconds: 1, waitUntil: (p) => void pending.push(p) });
  assert.equal(pending.length, 1);
  await Promise.all(pending);
  const [url, stored] = [...cache.entries.entries()][0] ?? [];
  assert.ok(url && stored);
  const old = new Headers(stored.headers);
  old.set('X-Exponential-Stored-At', String(Date.now() - 5000));
  cache.entries.set(url, new Response(await stored.clone().text(), { headers: old }));
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, ttlSeconds: 1 })).cache, 'MISS', 'older than the ttl');
  cache.entries.set(url, new Response('{not json', { headers: { 'X-Exponential-Stored-At': String(Date.now()) } }));
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, ttlSeconds: 60 })).cache, 'MISS', 'a damaged entry');
  assert.equal(calls.length, 3);
  await assert.rejects(cachedQuery(client, DOC, {}, { ...BASE, cache, ttlSeconds: 0 }), TypeError);
  // a failing cache write does not fail the query
  const broken: CacheLike = { match: async () => undefined, put: async () => { throw new Error('quota'); } };
  assert.equal((await cachedQuery(client, DOC, { id: 4 }, { ...BASE, cache: broken })).cache, 'MISS');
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

test('netlifyPurge wraps purgeCache({ tags }) with a prefix', async () => {
  const calls: unknown[] = [];
  const purge = netlifyPurge(async (o) => void calls.push(o), { prefix: 's_', extra: { siteID: 'site' } });
  await purge(['ez-all', 'c1', 'c1', 'no good']);
  await purge([]);
  assert.deepEqual(calls, [{ siteID: 'site', tags: ['s_ez-all', 's_c1'] }]);
  assert.throws(() => netlifyPurge('x' as never), TypeError);
  assert.throws(() => netlifyPurge(async () => undefined, { prefix: 'a b' }), TypeError);
});

test('cloudflarePurgeTags retries 429 after Retry-After, bounded', async () => {
  const zoneId = '0123456789abcdef0123456789abcdef';
  const waits: number[] = [];
  let calls = 0;
  const answers = [
    new Response('{}', { status: 429, headers: { 'Retry-After': '2' } }),
    new Response('{}', { status: 429 }),
    Response.json({ success: true }),
  ];
  const purge = cloudflarePurgeTags({ zoneId, apiToken: 't', fetch: async () => answers[calls++] ?? Response.json({ success: true }), sleep: async (ms) => void waits.push(ms) });
  await purge(['c1']);
  assert.equal(calls, 3);
  assert.deepEqual(waits, [2000, 2000], 'Retry-After, then the backoff of the second attempt');
  // a Retry-After above the bound fails at once; so does a 429 after the last retry
  const long = cloudflarePurgeTags({ zoneId, apiToken: 't', fetch: async () => new Response('{}', { status: 429, headers: { 'Retry-After': '3600' } }), sleep: async () => undefined });
  await assert.rejects(long(['c1']), (e: unknown) => e instanceof CdnPurgeError && e.status === 429);
  let n = 0;
  const always = cloudflarePurgeTags({ zoneId, apiToken: 't', maxRetries: 2, fetch: async () => (n++, new Response('{}', { status: 429, headers: { 'Retry-After': '0' } })), sleep: async () => undefined });
  await assert.rejects(always(['c1']), CdnPurgeError);
  assert.equal(n, 3);
  assert.throws(() => cloudflarePurgeTags({ zoneId, apiToken: 't', maxRetries: -1 }), TypeError);
  assert.throws(() => cloudflarePurgeTags({ zoneId, apiToken: 't', batchSize: 2.5 }), TypeError);
});

test('withCdnTags: tags, join, private requests and responses, overflow no-store, non-2xx untagged', async () => {
  const page = withCdnTags(new Response('x', { headers: { 'Cache-Tag': 'ez-all' } }), ['c1'], 'cloudflare');
  assert.equal(page.headers.get('Cache-Tag'), 'ez-all,c1');
  assert.equal(await page.text(), 'x');
  assert.equal(withCdnTags(new Response('x'), ['c1', 'l2'], 'fastly').headers.get('Surrogate-Key'), 'c1 l2');
  for (const headers of [{ Cookie: 'exp_preview=t' }, { Authorization: 'Bearer x' }, { Cookie: 'eZSESSID1=a' }]) {
    const priv = withCdnTags(
      new Response('x', { headers: { 'Cache-Tag': 'old', 'CDN-Cache-Control': 'max-age=600', 'Cloudflare-CDN-Cache-Control': 'max-age=600', 'Cache-Control': 'public, max-age=60' } }),
      ['c1'],
      'cloudflare',
      { request: new Request('https://x/', { headers }) },
    );
    assert.equal(priv.headers.get('Cache-Tag'), null, JSON.stringify(headers));
    assert.equal(priv.headers.get('Cache-Control'), 'private, no-store');
    assert.equal(priv.headers.get('CDN-Cache-Control'), null);
    assert.equal(priv.headers.get('Cloudflare-CDN-Cache-Control'), null);
    assert.match(priv.headers.get('Vary') ?? '', /Cookie/);
  }
  const privateResponse = withCdnTags(new Response('x', { headers: { 'Cache-Control': 'private', 'CDN-Cache-Control': 'max-age=60' } }), ['c1']);
  assert.equal(privateResponse.headers.get('Cache-Tag'), null);
  assert.equal(privateResponse.headers.get('CDN-Cache-Control'), null);
  const cookie = withCdnTags(new Response('x', { headers: { 'Set-Cookie': 'a=1' } }), ['c1']);
  assert.equal(cookie.headers.get('Cache-Control'), 'private, no-store', 'an answer that sets a cookie is private');
  const many = withCdnTags(new Response('x', { headers: { 'CDN-Cache-Control': 'max-age=600' } }), Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare');
  assert.equal(many.headers.get('Cache-Tag'), null);
  assert.equal(many.headers.get('Cache-Control'), 'no-store');
  assert.equal(many.headers.get('CDN-Cache-Control'), null);
  const optIn = withCdnTags(new Response('x'), Array.from({ length: 3000 }, (_, i) => `c${i}`), 'cloudflare', { overflowCacheControl: 'public, max-age=30' });
  assert.equal(optIn.headers.get('Cache-Control'), 'public, max-age=30');
  const redirect = withCdnTags(Response.redirect('https://x/a', 302), ['c1']);
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('Cache-Tag'), null, 'a non-2xx answer is not tagged');
  assert.equal(withCdnTags(new Response('x'), ['c1'], 'netlify', { prefix: 'p_' }).headers.get('Netlify-Cache-Tag'), 'p_c1');
});

test('cachedQuery: request or bypass required, key parts and siteaccess in the key, prefixed stored tags, overflow not stored', async () => {
  const cache = new FakeCache();
  const { client, calls } = siteClient();
  await assert.rejects(cachedQuery(client, DOC, { id: 1 }, { cache, siteaccess: '' }), /request/);
  await assert.rejects(cachedQuery(client, DOC, { id: 1 }, { cache, siteaccess: undefined as unknown as string, request: null }), TypeError);
  await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, keyParts: { language: 'en' } });
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, keyParts: { Language: 'en' } })).cache, 'HIT', 'names are case-insensitive');
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, keyParts: { language: 'de' } })).cache, 'MISS', 'another language');
  assert.equal((await cachedQuery(client, DOC, { id: 1 }, { ...BASE, cache, keyParts: { 'x-tenant': 'a' } })).cache, 'MISS', 'a custom header');
  assert.equal(calls.length, 3);
  const prefixed = new FakeCache();
  await cachedQuery(client, DOC, { id: 5 }, { ...BASE, cache: prefixed, prefix: 's_' });
  const entry = [...prefixed.entries.values()][0];
  assert.equal(entry?.headers.get('Cache-Tag'), 's_ez-all,s_c1,s_l2', 'the purge names the prefixed tags');
  const hit = await cachedQuery(client, DOC, { id: 5 }, { ...BASE, cache: prefixed, prefix: 's_' });
  assert.deepEqual(hit.cacheTags, ['ez-all', 'c1', 'l2'], 'the result carries the tags as the API named them');
  await assert.rejects(cachedQuery(client, DOC, {}, { ...BASE, cache, prefix: 'a b' }), TypeError);
  const big = siteClient(Array.from({ length: 3000 }, (_, i) => `c${i}`).join(' '));
  const none = new FakeCache();
  assert.equal((await cachedQuery(big.client, DOC, { id: 1 }, { ...BASE, cache: none })).cache, 'BYPASS');
  assert.equal(none.puts, 0, 'an answer no purge could reach is not stored');
});

test('exponentialWebhookFetch: signature, limit, method, invalidate errors', async () => {
  const dropped: string[] = [];
  const handle = exponentialWebhookFetch({ secret: 's', invalidate: (tags) => void dropped.push(...tags), limitBytes: 1000 });
  assert.equal((await handle(await signedRequest({ id: '1', time: 't', event: 'publish', objectId: 4 }))).status, 204);
  assert.deepEqual(dropped, ['c4', 'dq'], 'a publish also purges the search answers (dq)');
  assert.equal((await handle(await signedRequest({ id: '1', time: 't', event: 'publish', objectId: 4 }, 'other'))).status, 401);
  const get = await handle(new Request('https://x/'));
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('Allow'), 'POST');
  assert.equal((await handle(new Request('https://x/', { method: 'POST', body: 'x'.repeat(2000) }))).status, 413);
  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      for (let i = 0; i < 4; i++) c.enqueue(new Uint8Array(400));
      c.close();
    },
  });
  assert.equal((await handle(new Request('https://x/', { method: 'POST', body: stream, duplex: 'half' } as RequestInit))).status, 413);
  const used = await signedRequest({ id: '1', time: 't', event: 'clear' });
  await used.text();
  assert.equal((await handle(used)).status, 500);
  const errors: unknown[] = [];
  const failing = exponentialWebhookFetch({ secret: 's', invalidate: () => { throw new Error('cdn down'); }, onError: (e) => void errors.push(e) });
  assert.equal((await failing(await signedRequest({ id: '2', time: 't', event: 'clear' }))).status, 500);
  assert.match(String(errors[0]), /cdn down/);
  for (const bad of [Number.NaN, 0, -1]) {
    assert.throws(() => exponentialWebhookFetch({ secret: 's', invalidate: () => undefined, limitBytes: bad }), TypeError);
  }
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

test('createEdgeHandler: HEAD on the preview routes, Allow on 405, invalidate errors as 500', async () => {
  const client = { request: async <T>() => ({ preview: { id: 1 } }) as T };
  const handler = createEdgeHandler({
    client,
    webhook: { secret: 's', invalidate: () => Promise.reject(new Error('down')), onError: () => undefined },
    preview: {},
  });
  const head = await handler(new Request('https://edge.example/api/preview?token=good', { method: 'HEAD' }));
  assert.equal(head.status, 307);
  const del = await handler(new Request('https://edge.example/api/preview', { method: 'DELETE' }));
  assert.equal(del.status, 405);
  assert.equal(del.headers.get('Allow'), 'GET, HEAD');
  const get = await handler(new Request('https://edge.example/api/revalidate'));
  assert.equal(get.headers.get('Allow'), 'POST');
  assert.equal((await handler(await signedRequest({ id: '9', time: 't', event: 'clear' }))).status, 500);
});
