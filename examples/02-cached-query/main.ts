// cachedQuery(): HIT, MISS and BYPASS, ttlSeconds, answers with errors never stored, waitUntil.
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { cachedQuery, type CachedQueryOptions, type CachedQueryResult } from '@exponentialcms/edge';
import { MemoryCache, fakeContext } from '../_mock/cache.js';
import { mockSite, show } from '../_mock/site.js';

const site = mockSite({
  operations: {
    Menu: () => ({ data: { children: { nodes: [{ name: 'Fitness' }, { name: 'Recipes' }] } }, cacheTags: ['ez-all', 'pl2'] }),
    Broken: () => ({ data: { a: { name: 'Home' }, b: null }, errors: [{ message: 'Not allowed', path: ['b'], extensions: { code: 'FORBIDDEN' } }] }),
  },
});
const client = createClient({ url: 'https://cms.example.com', siteaccess: 'site', fetch: site.fetch });
const cache = new MemoryCache();
const MENU = 'query Menu { children(parentId: 2) { nodes { name } } }';
type Menu = { children: { nodes: { name: string }[] } };

const visitor = new Request('https://www.example.com/');
const options: CachedQueryOptions = { cache, siteaccess: 'site', request: visitor, ttlSeconds: 60 };

const miss: CachedQueryResult<Menu> = await cachedQuery<Menu>(client, MENU, undefined, options);
const hit = await cachedQuery<Menu>(client, MENU, undefined, options);
show(miss.cache, hit.cache, hit.cacheTags);
assert.equal(miss.cache, 'MISS');
assert.equal(hit.cache, 'HIT');
assert.deepEqual(hit.data, miss.data);
assert.deepEqual(hit.cacheTags, ['ez-all', 'pl2'], 'the tags come back with the stored copy');
assert.equal(site.requests.length, 1);

// what is stored: the data, max-age, the tags as named and the Cache-Tag a purge reaches, the time stored
const [entry] = [...cache.entries.values()];
assert.equal(entry?.headers.get('Cache-Control'), 'public, max-age=60');
assert.equal(entry?.headers.get('X-Exponential-Cache-Tags'), 'ez-all pl2');
assert.equal(entry?.headers.get('Cache-Tag'), 'ez-all,pl2');
assert.match(entry?.headers.get('X-Exponential-Stored-At') ?? '', /^\d+$/);

// bypass: always the network, nothing read or stored
const fresh = await cachedQuery<Menu>(client, MENU, undefined, { ...options, bypass: true });
assert.equal(fresh.cache, 'BYPASS');
assert.equal(site.requests.length, 2);

// work without a visitor (a cron job, a build): request: null
const cron = await cachedQuery<Menu>(client, MENU, undefined, { cache, siteaccess: 'site', request: null });
assert.equal(cron.cache, 'HIT');

// an answer with errors (allowPartial is not used here, so the client throws) is never stored
await assert.rejects(cachedQuery(client, 'query Broken { a: node(id: 2) { name } b: node(id: 5) { name } }', undefined, options));
assert.equal(cache.entries.size, 1);

// waitUntil: the write runs after the response (Workers' ctx.waitUntil)
const ctx = fakeContext();
const other = new MemoryCache();
const later = await cachedQuery<Menu>(client, MENU, undefined, { ...options, cache: other, waitUntil: (p) => ctx.waitUntil(p) });
assert.equal(later.cache, 'MISS');
assert.equal(ctx.pending, 1);
await ctx.settle();
assert.equal(other.entries.size, 1);

// the guards: no request and no bypass, a ttl below 1 second, a bad prefix
await assert.rejects(cachedQuery(client, MENU, undefined, { cache, siteaccess: 'site' }), TypeError);
await assert.rejects(cachedQuery(client, MENU, undefined, { ...options, ttlSeconds: 0 }), TypeError);
await assert.rejects(cachedQuery(client, MENU, undefined, { ...options, prefix: 'a b' }), TypeError);
