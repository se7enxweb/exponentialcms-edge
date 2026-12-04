/** cachedQuery against a real Exponential: EXPONENTIAL_CONTRACT_URL (a demo or test site, never production). Read only. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClient } from '@exponentialcms/client';
import { cachedQuery, type CacheLike } from '../src/index.js';

const url = process.env['EXPONENTIAL_CONTRACT_URL'];

class MemoryCache implements CacheLike {
  readonly entries = new Map<string, Response>();
  async match(request: Request) {
    return this.entries.get(request.url)?.clone();
  }
  async put(request: Request, response: Response) {
    this.entries.set(request.url, response.clone());
  }
}

test('cachedQuery stores a real answer with its purge tags and reads it back', { skip: url ? false : 'EXPONENTIAL_CONTRACT_URL is not set' }, async () => {
  const client = createClient({ url: url ?? '' });
  const cache = new MemoryCache();
  const document = 'query ($id: Int) { node(id: $id) { id name } }';
  const root = await client.request<{ siteaccess: { rootNodeId: number } }>('{ siteaccess { rootNodeId } }');
  const first = await cachedQuery<{ node: { id: number; name: string } | null }>(client, document, { id: root.siteaccess.rootNodeId }, { cache, ttlSeconds: 30, siteaccess: '', request: null });
  assert.equal(first.cache, 'MISS');
  assert.equal(typeof first.data.node?.name, 'string', 'the root node answers');
  assert.ok(first.cacheTags.includes('ez-all'), `tags: ${first.cacheTags.join(' ')}`);
  assert.equal(cache.entries.size, 1);
  const second = await cachedQuery<{ node: { id: number; name: string } | null }>(client, document, { id: root.siteaccess.rootNodeId }, { cache, ttlSeconds: 30, siteaccess: '', request: null });
  assert.equal(second.cache, 'HIT');
  assert.deepEqual(second.data, first.data);
  assert.deepEqual(second.cacheTags, first.cacheTags);
});
