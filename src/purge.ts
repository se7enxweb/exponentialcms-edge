/**
 * Invalidate functions for the webhook: they take the purge tags of a content event and drop the tagged pages and
 * cached answers in the CDN.
 *
 * Prefixes: when several sites share a zone, put the prefix in ONE place on the purge side, the `prefix` of the
 * purge function, and leave the receiver's `tagPrefix` empty (both would prefix twice). The pages and cached entries
 * carry the same prefix (withCdnTags and cachedQuery `prefix`).
 */

import { parseRetryAfter, type FetchLike } from '@exponentialcms/client';

/**
 * The options of {@link cloudflarePurgeTags}.
 *
 * @example
 * ```ts
 * import type { CloudflarePurgeOptions } from '@exponentialcms/edge';
 *
 * const options: CloudflarePurgeOptions = {
 *   zoneId: env.CF_ZONE_ID,     // 32 hexadecimal characters
 *   apiToken: env.CF_API_TOKEN, // Zone > Cache Purge, this zone only
 *   prefix: 'site_',
 *   batchSize: 30,
 *   maxRetries: 3,
 *   maxRetryDelayMs: 10_000,
 * };
 * ```
 */
export interface CloudflarePurgeOptions {
  /** The zone id (32 hexadecimal characters, on the zone's overview page). */
  zoneId: string;
  /** An API token with the permission Zone, Cache Purge (never an account-wide global key). */
  apiToken: string;
  /** The fetch to use (default: globalThis.fetch). */
  fetch?: FetchLike;
  /** Put in front of every tag (the prefix of the page tags, when several sites share the zone). */
  prefix?: string;
  /**
   * Tags per call (default and maximum 30). Cloudflare documents a per-request limit on the tags of a purge; 30 is the
   * figure this package was written against. Lower it if your plan allows fewer.
   */
  batchSize?: number;
  /** Retries of a call answered 429 (rate limited), after its Retry-After (default 3; 0: none). */
  maxRetries?: number;
  /** The longest Retry-After waited for, in milliseconds (default 10 000); a longer one fails at once. */
  maxRetryDelayMs?: number;
  /** How a wait is done (default setTimeout); for tests. */
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Cloudflare refused a purge: a non-2xx answer, or one without `"success": true`. `status` is the HTTP status; the
 * message names Cloudflare's error codes and messages, never the token. Thrown out of `invalidate`, it makes the
 * webhook answer 500, so Exponential sends the event again.
 *
 * @example
 * ```ts
 * import { CdnPurgeError, cloudflarePurgeTags } from '@exponentialcms/edge';
 *
 * const purge = cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN });
 * try {
 *   await purge(['c58']);
 * } catch (error) {
 *   if (error instanceof CdnPurgeError && error.status === 403) console.error('the token lacks Cache Purge:', error.message);
 * }
 * ```
 */
export class CdnPurgeError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = 'CdnPurgeError';
  }
}

const ZONE = /^[0-9a-f]{32}$/;
const TAG = /^[A-Za-z0-9_.-]{1,1024}$/;

function checkPrefix(prefix: string): void {
  if (prefix !== '' && !TAG.test(prefix)) {
    throw new TypeError('a tag prefix holds letters, digits, _ . and - only');
  }
}

/**
 * An `invalidate` function that purges tags in a Cloudflare zone: `POST
 * https://api.cloudflare.com/client/v4/zones/{zone}/purge_cache` with `{"tags": [...]}`, `batchSize` (30) tags per call,
 * after prefixing, de-duplicating and dropping tags that are not plain names. Each answer must say `"success": true`. A
 * 429 is retried after its `Retry-After` (else 1, 2, 4 ... s), at most `maxRetries` times and only when the wait is at
 * most `maxRetryDelayMs`; a refusal throws {@link CdnPurgeError}.
 *
 * @param options - See {@link CloudflarePurgeOptions}.
 * @throws TypeError for a zone id that is not 32 hexadecimal characters, an empty token or one with spaces, a
 * `batchSize` outside 1 to 30, negative retry options, an invalid prefix, or no fetch.
 *
 * @example
 * ```ts
 * import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';
 *
 * const webhook = exponentialWebhookFetch({
 *   secret: env.EXPONENTIAL_WEBHOOK_SECRET,
 *   invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
 * });
 * ```
 */
export function cloudflarePurgeTags(options: CloudflarePurgeOptions): (tags: string[]) => Promise<void> {
  if (!ZONE.test(options.zoneId)) {
    throw new TypeError('zoneId is the 32 hexadecimal characters of a Cloudflare zone id');
  }
  if (!options.apiToken || /\s/.test(options.apiToken)) {
    throw new TypeError('apiToken is a Cloudflare API token with the Cache Purge permission');
  }
  const prefix = options.prefix ?? '';
  checkPrefix(prefix);
  const size = options.batchSize ?? 30;
  if (!Number.isInteger(size) || size < 1 || size > 30) {
    throw new TypeError('batchSize is an integer from 1 to 30');
  }
  const retries = options.maxRetries ?? 3;
  const maxDelay = options.maxRetryDelayMs ?? 10_000;
  if (!Number.isInteger(retries) || retries < 0 || !Number.isFinite(maxDelay) || maxDelay < 0) {
    throw new TypeError('maxRetries is an integer of 0 or more and maxRetryDelayMs a number of 0 or more');
  }
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
  if (!fetchImpl) {
    throw new TypeError('No fetch: pass options.fetch on a runtime without a global fetch');
  }
  const url = `https://api.cloudflare.com/client/v4/zones/${options.zoneId}/purge_cache`;
  const token = options.apiToken;
  const call = async (batch: string[]): Promise<void> => {
    for (let attempt = 0; ; attempt++) {
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: batch }),
      });
      if (response.status === 429 && attempt < retries) {
        const wait = parseRetryAfter(response.headers.get('Retry-After')) ?? 1000 * 2 ** attempt;
        if (wait <= maxDelay) {
          await response.body?.cancel().catch(() => undefined);
          await sleep(wait);
          continue;
        }
      }
      let answer: { success?: unknown; errors?: { code?: unknown; message?: unknown }[] } | undefined;
      try {
        answer = (await response.json()) as typeof answer;
      } catch {
        answer = undefined;
      }
      if (!response.ok || answer?.success !== true) {
        const reasons = (answer?.errors ?? [])
          .map((e) => `${String(e.code ?? '')} ${String(e.message ?? '')}`.trim())
          .filter(Boolean)
          .join('; ');
        throw new CdnPurgeError(`Cloudflare refused the purge (HTTP ${response.status})${reasons ? `: ${reasons}` : ''}`, response.status);
      }
      return;
    }
  };
  return async (tags) => {
    const all = [...new Set(tags.map((t) => prefix + t))].filter((t) => TAG.test(t));
    for (let i = 0; i < all.length; i += size) {
      await call(all.slice(i, i + size));
    }
  };
}

/**
 * The shape of `purgeCache` of `@netlify/functions`: a function that takes `{ tags }` (and Netlify's other
 * options) and returns a promise.
 *
 * @example
 * ```ts
 * import type { NetlifyPurgeCacheLike } from '@exponentialcms/edge';
 *
 * // a stand-in for tests
 * const calls: string[][] = [];
 * const fakePurge: NetlifyPurgeCacheLike = async ({ tags }) => {
 *   calls.push(tags);
 * };
 * ```
 */
export type NetlifyPurgeCacheLike = (options: { tags: string[] } & Record<string, unknown>) => Promise<unknown>;

/**
 * An `invalidate` function on Netlify's `purgeCache`: the tags of an event (prefixed, de-duplicated, plain names
 * only) in one call; no call when nothing is left. `extra` passes `siteID`, `token` or `deployAlias` when the function
 * runs outside Netlify.
 *
 * @param purgeCache - `purgeCache` of `@netlify/functions`.
 * @param options - `prefix`, `extra`.
 * @throws TypeError when `purgeCache` is not a function, or the prefix is invalid.
 *
 * @example
 * ```ts
 * import { exponentialWebhookFetch, netlifyPurge } from '@exponentialcms/edge';
 *
 * // netlify/edge-functions/revalidate.ts, with: import { purgeCache } from '@netlify/functions';
 * export default exponentialWebhookFetch({
 *   secret: env.EXPONENTIAL_WEBHOOK_SECRET,
 *   invalidate: netlifyPurge(purgeCache, { prefix: 'site_' }),
 * });
 * ```
 */
export function netlifyPurge(
  purgeCache: NetlifyPurgeCacheLike,
  options: { prefix?: string; extra?: Record<string, unknown> } = {},
): (tags: string[]) => Promise<void> {
  if (typeof purgeCache !== 'function') {
    throw new TypeError('netlifyPurge takes the purgeCache function of @netlify/functions');
  }
  const prefix = options.prefix ?? '';
  checkPrefix(prefix);
  return async (tags) => {
    const unique = [...new Set(tags.map((t) => prefix + t))].filter((t) => TAG.test(t));
    if (unique.length > 0) {
      await purgeCache({ ...(options.extra ?? {}), tags: unique });
    }
  };
}
