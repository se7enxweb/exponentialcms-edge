/**
 * Invalidate functions for the webhook: they take the purge tags of a content event and drop the tagged pages and
 * cached answers in the CDN.
 */

import type { FetchLike } from '@exponentialcms/client';

export interface CloudflarePurgeOptions {
  /** The zone id (32 hexadecimal characters, on the zone's overview page). */
  zoneId: string;
  /** An API token with the permission Zone, Cache Purge (never an account-wide global key). */
  apiToken: string;
  /** The fetch to use (default: globalThis.fetch). */
  fetch?: FetchLike;
  /** Put in front of every tag (the prefix of the page tags, when several sites share the zone). */
  prefix?: string;
  /** Tags per call (default 30, Cloudflare's limit per purge request). */
  batchSize?: number;
}

/** Cloudflare refused a purge. The message names the API's errors, never the token. */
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

/**
 * An `invalidate` function that purges tags in a Cloudflare zone: POST
 * https://api.cloudflare.com/client/v4/zones/{zone}/purge_cache with {"tags": [...]}, 30 tags per call, each answer
 * checked for "success": true (a refusal throws CdnPurgeError, so the webhook answers 500 and is sent again).
 *
 *   invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN })
 */
export function cloudflarePurgeTags(options: CloudflarePurgeOptions): (tags: string[]) => Promise<void> {
  if (!ZONE.test(options.zoneId)) {
    throw new TypeError('zoneId is the 32 hexadecimal characters of a Cloudflare zone id');
  }
  if (!options.apiToken || /\s/.test(options.apiToken)) {
    throw new TypeError('apiToken is a Cloudflare API token with the Cache Purge permission');
  }
  const prefix = options.prefix ?? '';
  if (prefix !== '' && !TAG.test(prefix)) {
    throw new TypeError('a tag prefix holds letters, digits, _ . and - only');
  }
  const size = Math.floor(options.batchSize ?? 30);
  if (!(size >= 1 && size <= 30)) {
    throw new TypeError('batchSize is 1 to 30');
  }
  const fetchImpl = options.fetch ?? (globalThis.fetch as FetchLike | undefined);
  if (!fetchImpl) {
    throw new TypeError('No fetch: pass options.fetch on a runtime without a global fetch');
  }
  const url = `https://api.cloudflare.com/client/v4/zones/${options.zoneId}/purge_cache`;
  const token = options.apiToken;
  return async (tags) => {
    const all = [...new Set(tags.map((t) => prefix + t))].filter((t) => TAG.test(t));
    for (let i = 0; i < all.length; i += size) {
      const batch = all.slice(i, i + size);
      const response = await fetchImpl(url, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ tags: batch }),
      });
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
    }
  };
}

/** The purgeCache function of @netlify/functions (or any function of that shape). */
export type NetlifyPurgeCacheLike = (options: { tags: string[] } & Record<string, unknown>) => Promise<unknown>;

/**
 * An `invalidate` function on Netlify's purgeCache (from @netlify/functions): the tags of the event are purged in one
 * call. `extra` passes siteID, token or deployAlias when the function runs outside Netlify.
 *
 *   import { purgeCache } from '@netlify/functions';
 *   invalidate: netlifyPurge(purgeCache)
 */
export function netlifyPurge(purgeCache: NetlifyPurgeCacheLike, extra: Record<string, unknown> = {}): (tags: string[]) => Promise<void> {
  if (typeof purgeCache !== 'function') {
    throw new TypeError('netlifyPurge takes the purgeCache function of @netlify/functions');
  }
  return async (tags) => {
    const unique = [...new Set(tags)].filter((t) => TAG.test(t));
    if (unique.length > 0) {
      await purgeCache({ ...extra, tags: unique });
    }
  };
}
