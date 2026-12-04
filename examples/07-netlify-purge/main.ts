// netlifyPurge(): the invalidate function on purgeCache of @netlify/functions.
import assert from 'node:assert/strict';
import { netlifyPurge, type NetlifyPurgeCacheLike } from '@exponentialcms/edge';
import { fakeNetlify } from '../_mock/cache.js';
import { show } from '../_mock/site.js';

// inside Netlify: import { purgeCache } from '@netlify/functions';
const netlify = fakeNetlify();
const purgeCache: NetlifyPurgeCacheLike = netlify.purgeCache;

const invalidate = netlifyPurge(purgeCache);
await invalidate(['c312', 'l868', 'c312', 'not a tag']);
assert.deepEqual(netlify.calls[0], { tags: ['c312', 'l868'] });

// with a prefix, and outside Netlify (a Worker, CI) with the site id and a token
const elsewhere = netlifyPurge(purgeCache, { prefix: 'blog_', extra: { siteID: 'site-id', token: 'netlify-token' } });
await elsewhere(['c1']);
assert.deepEqual(netlify.calls[1], { siteID: 'site-id', token: 'netlify-token', tags: ['blog_c1'] });

// nothing to purge: no call
await invalidate([]);
assert.equal(netlify.calls.length, 2);

assert.throws(() => netlifyPurge(undefined as unknown as NetlifyPurgeCacheLike), TypeError);
assert.throws(() => netlifyPurge(purgeCache, { prefix: 'a b' }), TypeError);
show(netlify.calls);
