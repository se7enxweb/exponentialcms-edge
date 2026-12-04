// cloudflarePurgeTags(): purge by tag in a Cloudflare zone, in batches, with bounded 429 retries.
import assert from 'node:assert/strict';
import { CdnPurgeError, cloudflarePurgeTags, type CloudflarePurgeOptions } from '@exponentialcms/edge';
import { fakeCloudflare } from '../_mock/cache.js';
import { show } from '../_mock/site.js';

const zoneId = '0123456789abcdef0123456789abcdef';
const api = fakeCloudflare();
const waits: number[] = [];
const options: CloudflarePurgeOptions = {
  zoneId,
  apiToken: 'cf-token',
  fetch: api.fetch,
  prefix: 'blog_',
  batchSize: 2,
  maxRetries: 3,
  maxRetryDelayMs: 10_000,
  sleep: async (ms) => {
    waits.push(ms);
  },
};
const purge = cloudflarePurgeTags(options);

await purge(['c1', 'l2', 'c1', 'pl3', 'bad tag']);
show(api.calls.map((c) => c.tags));
assert.equal(api.calls[0]?.url, `https://api.cloudflare.com/client/v4/zones/${zoneId}/purge_cache`);
assert.equal(api.calls[0]?.authorization, 'Bearer cf-token');
assert.deepEqual(api.calls.map((c) => c.tags), [['blog_c1', 'blog_l2'], ['blog_pl3']], 'deduplicated, prefixed, invalid left out, batched');

// a 429 is retried after its Retry-After
const busy = fakeCloudflare(undefined, [429]);
await cloudflarePurgeTags({ ...options, fetch: busy.fetch })(['c1']);
assert.equal(busy.calls.length, 2);
assert.deepEqual(waits, [1000]);

// a refusal throws CdnPurgeError (the webhook answers 500 and is sent again); the token is never in the message
const refused = fakeCloudflare(undefined, [403]);
await assert.rejects(cloudflarePurgeTags({ ...options, fetch: refused.fetch })(['c1']), (error) => {
  assert.ok(error instanceof CdnPurgeError);
  assert.equal(error.status, 403);
  assert.match(error.message, /10000 Authentication error/);
  assert.doesNotMatch(error.message, /cf-token/);
  return true;
});

// a Retry-After beyond maxRetryDelayMs is not waited for
const slow = fakeCloudflare(undefined, [429]);
await assert.rejects(cloudflarePurgeTags({ ...options, fetch: slow.fetch, maxRetryDelayMs: 500 })(['c1']), CdnPurgeError);

// guards, checked when the function is made
assert.throws(() => cloudflarePurgeTags({ ...options, zoneId: 'my-zone' }), TypeError);
assert.throws(() => cloudflarePurgeTags({ ...options, apiToken: '' }), TypeError);
assert.throws(() => cloudflarePurgeTags({ ...options, batchSize: 31 }), TypeError);
assert.throws(() => cloudflarePurgeTags({ ...options, maxRetries: -1 }), TypeError);
