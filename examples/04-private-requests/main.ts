// isPrivateRequest(): previews and signed-in visitors never touch the cache.
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { cachedQuery, isPrivateRequest } from '@exponentialcms/edge';
import { MemoryCache } from '../_mock/cache.js';
import { mockSite, show } from '../_mock/site.js';

const page = (headers: Record<string, string> = {}) => new Request('https://www.example.com/news', { headers });

assert.equal(isPrivateRequest(page()), false);
assert.equal(isPrivateRequest(null), false);
assert.equal(isPrivateRequest(page({ Cookie: 'theme=dark' })), false);
assert.equal(isPrivateRequest(page({ Cookie: 'exp_preview=exp1.abc' })), true, 'a preview');
assert.equal(isPrivateRequest(page({ Authorization: 'Bearer token' })), true, 'credentials');
assert.equal(isPrivateRequest(page({ Cookie: 'eZSESSIDsite=1a2b' })), true, 'an Exponential session');

// your own cookie names
assert.equal(isPrivateRequest(page({ Cookie: '__Host-exp_preview=exp1.abc' }), { previewCookie: '__Host-exp_preview' }), true);
assert.equal(isPrivateRequest(page({ Cookie: 'shop_session=1' }), { sessionCookie: /^shop_session$/ }), true);

// cachedQuery uses the same test: a preview goes to the site and is not stored
const site = mockSite({ operations: { News: () => ({ data: { node: { name: 'News' } }, cacheTags: ['c1'] }) } });
const client = createClient({ url: 'https://cms.example.com', fetch: site.fetch });
const cache = new MemoryCache();
const preview = await cachedQuery(client, 'query News { node(id: 1) { name } }', undefined, { cache, siteaccess: '', request: page({ Cookie: 'exp_preview=exp1.abc' }) });
show(preview.cache, cache.entries.size);
assert.equal(preview.cache, 'BYPASS');
assert.equal(cache.entries.size, 0);
