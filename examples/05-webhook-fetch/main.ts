// exponentialWebhookFetch(): the webhook end point as a fetch handler, with every answer it gives.
import assert from 'node:assert/strict';
import { signWebhook } from '@exponentialcms/client';
import { DEFAULT_BODY_LIMIT, exponentialWebhookFetch, type WebhookFetchOptions } from '@exponentialcms/edge';
import { show } from '../_mock/site.js';

const secret = 'whsec';
const purged: string[][] = [];
const errors: unknown[] = [];
let failNext = false;
const options: WebhookFetchOptions = {
  secret,
  invalidate: async (tags) => {
    if (failNext) {
      failNext = false;
      throw new Error('the purge API is down');
    }
    purged.push(tags);
  },
  onError: (error) => errors.push(error),
  limitBytes: 4096,
};
const handler = exponentialWebhookFetch(options);

async function delivery(delivery: string, extra = ''): Promise<Request> {
  const body = JSON.stringify({ data: { contentEvent: { id: `e-${delivery}`, event: 'publish', time: '2026-12-01T10:00:00Z', objectId: 312, nodeIds: [868], parentNodeIds: [556] } }, extensions: { schema: 'exp-graphql-webhook/1', webhook: 'front', delivery, attempt: 1 }, pad: extra });
  const ts = String(Math.floor(Date.now() / 1000));
  return new Request('https://www.example.com/api/revalidate', {
    method: 'POST',
    body,
    headers: { 'X-Exponential-Timestamp': ts, 'X-Exponential-Signature': await signWebhook(secret, ts, body), 'X-Exponential-Delivery': delivery },
  });
}

assert.equal(DEFAULT_BODY_LIMIT, 1_048_576);

const ok = await handler(await delivery('d1'));
assert.equal(ok.status, 204);
assert.deepEqual(purged[0], ['c312', 'l868', 'pl556', 'l556', 'p556', 'dq']);

assert.equal((await handler(await delivery('d1'))).status, 200, 'a repeated delivery');

const get = await handler(new Request('https://www.example.com/api/revalidate'));
assert.equal(get.status, 405);
assert.equal(get.headers.get('Allow'), 'POST');

const forged = await handler(new Request('https://www.example.com/api/revalidate', { method: 'POST', body: '{}' }));
assert.equal(forged.status, 401);

const big = await handler(await delivery('d2', 'x'.repeat(5000)));
assert.equal(big.status, 413);

// invalidate failed: 500, onError told, and the retry of the same delivery is processed
failNext = true;
const failed = await handler(await delivery('d3'));
assert.equal(failed.status, 500);
assert.equal(failed.headers.get('Cache-Control'), 'no-store');
assert.equal(errors.length, 1);
assert.equal((await handler(await delivery('d3'))).status, 204);

// a body somebody read before the handler
const used = await delivery('d4');
await used.text();
assert.equal((await handler(used)).status, 500);

assert.throws(() => exponentialWebhookFetch({ ...options, limitBytes: 0 }), TypeError);
show('statuses ok', purged.length, 'purges');
