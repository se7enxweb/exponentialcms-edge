// The 30-second start: a Cloudflare Worker that serves pages from cached queries and purges them by webhook.
import assert from 'node:assert/strict';
import { createClient, signWebhook } from '@exponentialcms/client';
import { cachedQuery, cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';
import { MemoryCache, fakeCloudflare, fakeContext } from '../_mock/cache.js';
import { mockSite, show } from '../_mock/site.js';

// The platform: in a real Worker these are caches.default, env and ctx.
const cache = new MemoryCache();
const cloudflare = fakeCloudflare(cache);
const env = { EXPONENTIAL_URL: 'https://cms.example.com', EXPONENTIAL_WEBHOOK_SECRET: 'whsec', CF_ZONE_ID: '0123456789abcdef0123456789abcdef', CF_API_TOKEN: 'cf-token' };
let title = 'About us';
const site = mockSite({ operations: { Page: () => ({ data: { node: { name: title } }, cacheTags: ['ez-all', 'c58', 'l60', 'pl2'] }) } });

const PAGE = 'query Page($alias: String!) { node(urlAlias: $alias) { name } }';

const worker = {
  async fetch(request: Request, ctx: ReturnType<typeof fakeContext>): Promise<Response> {
    const client = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site', fetch: site.fetch });
    const handler = createEdgeHandler({
      client,
      webhook: {
        secret: env.EXPONENTIAL_WEBHOOK_SECRET,
        invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN, fetch: cloudflare.fetch }),
      },
      fallback: async (req) => {
        const alias = new URL(req.url).pathname.slice(1);
        const { data, cache: state } = await cachedQuery<{ node: { name: string } | null }>(client, PAGE, { alias }, {
          cache,
          siteaccess: 'site',
          request: req,
          ttlSeconds: 300,
          waitUntil: (p) => ctx.waitUntil(p),
        });
        return new Response(`<h1>${data.node?.name ?? 'Not found'}</h1>`, { headers: { 'Content-Type': 'text/html', 'X-Cache': state } });
      },
    });
    return handler(request, ctx);
  },
};

async function visit(): Promise<Response> {
  const ctx = fakeContext();
  const response = await worker.fetch(new Request('https://www.example.com/about'), ctx);
  await ctx.settle(); // the cache write ran after the response, as ctx.waitUntil lets it
  return response;
}

const first = await visit();
assert.equal(first.headers.get('X-Cache'), 'MISS');
const second = await visit();
assert.equal(second.headers.get('X-Cache'), 'HIT');
assert.equal(site.requests.length, 1, 'the second visit did not reach the CMS');

// an editor publishes; Exponential sends the webhook; the Worker purges c58, l60 ...
title = 'About the team';
const body = JSON.stringify({ data: { contentEvent: { id: 'e1', event: 'update', time: '2026-12-01T10:00:00Z', objectId: 58, nodeIds: [60], parentNodeIds: [2] } }, extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery: 'd1', attempt: 1 } });
const ts = String(Math.floor(Date.now() / 1000));
const hook = await worker.fetch(
  new Request('https://www.example.com/api/revalidate', { method: 'POST', body, headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook(env.EXPONENTIAL_WEBHOOK_SECRET, ts, body), 'X-Exponential-Delivery': 'd1' } }),
  fakeContext(),
);
assert.equal(hook.status, 204);
assert.deepEqual(cloudflare.calls[0]?.tags, ['c58', 'l60', 'pl2', 'l2', 'p2', 'dq']);

const third = await visit();
show(await third.text(), third.headers.get('X-Cache'));
assert.equal(third.headers.get('X-Cache'), 'MISS');
assert.match(await (await visit()).text(), /About the team/);
