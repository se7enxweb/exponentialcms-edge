// Vercel and Netlify edge functions: export the fetch handlers of a route.
import assert from 'node:assert/strict';
import { createClient, signWebhook } from '@exponentialcms/client';
import { cachedQuery, exponentialWebhookFetch, netlifyPurge, withCdnTags } from '@exponentialcms/edge';
import { MemoryCache, fakeNetlify } from '../_mock/cache.js';
import { mockSite } from '../_mock/site.js';

const site = mockSite({ operations: { Home: () => ({ data: { node: { name: 'Home' } }, cacheTags: ['ez-all', 'c58'] }) } });
const client = createClient({ url: 'https://cms.example.com', fetch: site.fetch });
const netlify = fakeNetlify();

// --- netlify/edge-functions/revalidate.ts --------------------------------------------------------------------------
//   export default exponentialWebhookFetch({ secret: Netlify.env.get('EXPONENTIAL_WEBHOOK_SECRET') ?? '', invalidate: netlifyPurge(purgeCache) });
//   export const config = { path: '/api/revalidate' };
const revalidate = exponentialWebhookFetch({ secret: 'whsec', invalidate: netlifyPurge(netlify.purgeCache) });

// --- app/page/route.ts on Vercel (export const runtime = 'edge') -------------------------------------------------------
const cache = new MemoryCache(); // on Vercel: no Cache API, so bypass, and let the CDN keep the page by Cache-Control
export async function GET(request: Request): Promise<Response> {
  const { data, cacheTags } = await cachedQuery<{ node: { name: string } }>(client, 'query Home { node(urlAlias: "/") { name } }', undefined, { cache, siteaccess: '', request, bypass: true });
  return withCdnTags(new Response(data.node.name, { headers: { 'Cache-Control': 'public, s-maxage=300' } }), cacheTags, 'netlify', { request });
}

const page = await GET(new Request('https://www.example.com/'));
assert.equal(page.headers.get('Netlify-Cache-Tag'), 'ez-all,c58');
assert.equal(cache.entries.size, 0, 'bypass stores nothing');

const body = JSON.stringify({ data: { contentEvent: { id: 'e', event: 'update', time: '2026-12-01T10:00:00Z', objectId: 58, nodeIds: [60] } }, extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery: 'd', attempt: 1 } });
const ts = String(Math.floor(Date.now() / 1000));
const hook = await revalidate(new Request('https://www.example.com/api/revalidate', { method: 'POST', body, headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook('whsec', ts, body) } }));
assert.equal(hook.status, 204);
assert.deepEqual(netlify.calls[0], { tags: ['c58', 'l60', 'dq'] });
