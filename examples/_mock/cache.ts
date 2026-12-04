/**
 * Stand-ins for the platform pieces the examples need, all in memory: a Cache of the Cache API (caches.default on
 * Cloudflare, caches.open() on Deno Deploy), the Cloudflare purge API, Netlify's purgeCache and a Worker's
 * execution context. Part of the examples, not of the package: copy them into your own tests.
 */
import type { FetchLike } from '@exponentialcms/client';
import type { CacheLike, ExecutionContextLike, NetlifyPurgeCacheLike } from '@exponentialcms/edge';

/** A Cache API cache in memory, keyed by URL like caches.default; purgeTags() is what a CDN purge by tag does. */
export class MemoryCache implements CacheLike {
  readonly entries = new Map<string, Response>();
  puts = 0;
  async match(request: Request): Promise<Response | undefined> {
    return this.entries.get(request.url)?.clone();
  }
  async put(request: Request, response: Response): Promise<void> {
    this.puts++;
    this.entries.set(request.url, response.clone());
  }
  async delete(request: Request): Promise<boolean> {
    return this.entries.delete(request.url);
  }
  /** Drops every entry whose Cache-Tag header names one of the tags (as Cloudflare purges by tag). */
  purgeTags(tags: string[]): number {
    let removed = 0;
    for (const [key, response] of this.entries) {
      const stored = (response.headers.get('Cache-Tag') ?? '').split(',');
      if (tags.some((tag) => stored.includes(tag))) {
        this.entries.delete(key);
        removed++;
      }
    }
    return removed;
  }
}

/** One call the fake Cloudflare API received. */
export interface PurgeCall {
  url: string;
  authorization: string | null;
  tags: string[];
}

/**
 * A fetch that answers like https://api.cloudflare.com/client/v4/zones/<zone>/purge_cache, purging `cache` by tag.
 * `script` decides the status of each call in turn: 200 (success), 429 (rate limited, with Retry-After 1) or 403
 * (refused); after the script, every call succeeds.
 */
export function fakeCloudflare(cache?: MemoryCache, script: number[] = []): { fetch: FetchLike; calls: PurgeCall[] } {
  const calls: PurgeCall[] = [];
  const fetch: FetchLike = async (url, init) => {
    const tags = (JSON.parse(String(init.body)) as { tags: string[] }).tags;
    calls.push({ url, authorization: new Headers(init.headers).get('Authorization'), tags });
    const status = script.shift() ?? 200;
    if (status === 429) {
      return new Response(JSON.stringify({ success: false, errors: [{ code: 971, message: 'Please wait' }] }), { status, headers: { 'Retry-After': '1' } });
    }
    if (status !== 200) {
      return new Response(JSON.stringify({ success: false, errors: [{ code: 10000, message: 'Authentication error' }] }), { status });
    }
    cache?.purgeTags(tags);
    return new Response(JSON.stringify({ success: true, errors: [], result: { id: 'purge' } }), { status: 200 });
  };
  return { fetch, calls };
}

/** Netlify's purgeCache of @netlify/functions, recording its calls. */
export function fakeNetlify(): { purgeCache: NetlifyPurgeCacheLike; calls: ({ tags: string[] } & Record<string, unknown>)[] } {
  const calls: ({ tags: string[] } & Record<string, unknown>)[] = [];
  return {
    calls,
    purgeCache: async (options) => {
      calls.push(options);
    },
  };
}

/** The execution context of a Worker: waitUntil() collects the promises; settle() awaits them. */
export function fakeContext(): ExecutionContextLike & { settle(): Promise<void>; pending: number } {
  const promises: Promise<unknown>[] = [];
  return {
    get pending() {
      return promises.length;
    },
    waitUntil(promise) {
      promises.push(promise);
    },
    async settle() {
      await Promise.all(promises);
    },
  };
}
