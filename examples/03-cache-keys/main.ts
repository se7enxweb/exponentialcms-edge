// queryCacheKey(): what makes two queries share an entry, and what keeps them apart.
import assert from 'node:assert/strict';
import { queryCacheKey } from '@exponentialcms/edge';
import { show } from '../_mock/site.js';

const endpoint = 'https://cms.example.com/api/graphql';
const DOC = 'query Page($id: Int, $lang: String) { node(id: $id, language: $lang) { name } }';

const key = await queryCacheKey(endpoint, DOC, { id: 2, lang: 'eng-US' }, { siteaccess: 'site' });
show(key.method, key.url);
assert.equal(key.method, 'GET', 'Cache API keys are GET requests');
assert.match(key.url, /^https:\/\/exponential-cache\.invalid\/q\/[0-9a-f]{64}$/);

// the order of variables does not matter
const reordered = await queryCacheKey(endpoint, DOC, { lang: 'eng-US', id: 2 }, { siteaccess: 'site' });
assert.equal(reordered.url, key.url);

// everything else does: variables, siteaccess, key parts, the document, the end point
const differs = async (other: Request) => assert.notEqual(other.url, key.url);
await differs(await queryCacheKey(endpoint, DOC, { id: 3, lang: 'eng-US' }, { siteaccess: 'site' }));
await differs(await queryCacheKey(endpoint, DOC, { id: 2, lang: 'eng-US' }, { siteaccess: 'ger' }));
await differs(await queryCacheKey(endpoint, DOC, { id: 2, lang: 'eng-US' }, { siteaccess: '' }));
await differs(await queryCacheKey(endpoint, DOC, { id: 2, lang: 'eng-US' }, { siteaccess: 'site', keyParts: { 'Accept-Language': 'de-DE' } }));
await differs(await queryCacheKey('https://other.example.com/api/graphql', DOC, { id: 2, lang: 'eng-US' }, { siteaccess: 'site' }));

// key part names are lower-cased: these two are the same key
const a = await queryCacheKey(endpoint, DOC, undefined, { siteaccess: 'site', keyParts: { 'X-Tenant': 'a' } });
const b = await queryCacheKey(endpoint, DOC, undefined, { siteaccess: 'site', keyParts: { 'x-tenant': 'a' } });
assert.equal(a.url, b.url);
// no variables is the same as {}
assert.equal((await queryCacheKey(endpoint, DOC, undefined, { siteaccess: 'site' })).url, (await queryCacheKey(endpoint, DOC, {}, { siteaccess: 'site' })).url);

// a base address of your zone (so a purge by URL reaches the entries), one per site in a shared cache
const own = await queryCacheKey(endpoint, DOC, undefined, { siteaccess: 'site', cacheKeyUrl: 'https://www.example.com/_exp-cache' });
assert.match(own.url, /^https:\/\/www\.example\.com\/_exp-cache\/[0-9a-f]{64}$/);

// guards
await assert.rejects(queryCacheKey(endpoint, DOC, undefined, { siteaccess: 'site', cacheKeyUrl: 'ftp://x.example/' }), TypeError);
await assert.rejects(queryCacheKey(endpoint, DOC, undefined, {} as { siteaccess: string }), TypeError);
