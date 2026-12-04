// Two sites in one Cloudflare zone and one cache: one prefix per site, set once on each side.
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { cachedQuery, cloudflarePurgeTags, queryCacheKey } from '@exponentialcms/edge';
import { MemoryCache, fakeCloudflare } from '../_mock/cache.js';
import { mockSite, show } from '../_mock/site.js';

const cache = new MemoryCache(); // the zone's one cache
const cloudflare = fakeCloudflare(cache);
const zoneId = '0123456789abcdef0123456789abcdef';

const site = mockSite({ operations: { Home: () => ({ data: { node: { name: 'Home' } }, cacheTags: ['c58', 'l60'] }) } });
const blog = createClient({ url: 'https://cms.example.com', siteaccess: 'blog', fetch: site.fetch });
const shop = createClient({ url: 'https://cms.example.com', siteaccess: 'shop', fetch: site.fetch });
const HOME = 'query Home { node(urlAlias: "/") { name } }';

// stored side: prefix and a key base per site
await cachedQuery(blog, HOME, undefined, { cache, siteaccess: 'blog', request: null, prefix: 'blog_', cacheKeyUrl: 'https://blog.example.com/_q/' });
await cachedQuery(shop, HOME, undefined, { cache, siteaccess: 'shop', request: null, prefix: 'shop_', cacheKeyUrl: 'https://shop.example.com/_q/' });
assert.equal(cache.entries.size, 2);
const blogKey = await queryCacheKey(blog.endpoint, HOME, undefined, { siteaccess: 'blog', cacheKeyUrl: 'https://blog.example.com/_q/' });
assert.equal((await cache.match(blogKey))?.headers.get('Cache-Tag'), 'blog_c58,blog_l60');

// purge side: the same prefix on the purge function; the receiver's tagPrefix stays empty
await cloudflarePurgeTags({ zoneId, apiToken: 'cf-token', fetch: cloudflare.fetch, prefix: 'blog_' })(['c58']);
show([...cache.entries.keys()]);
assert.equal(cache.entries.size, 1, 'only the blog entry is gone');
assert.equal(await cache.match(blogKey), undefined);
