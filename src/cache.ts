/**
 * Query answers kept in the Cache API of the edge (caches.default on Cloudflare, caches.open() on Deno Deploy, or any
 * object with match/put/delete), keyed by a hash of the document, the variables and the site, with the purge tags of
 * each answer stored next to it. Signed-in requests and previews are never cached.
 */

import { CACHE_TAG_HEADER, PREVIEW_COOKIE, parseCacheTags, readCookie, type ExponentialClient, type TypedDocument } from '@exponentialcms/client';

/** What cachedQuery() needs of a cache (a Cache of the Cache API fits). */
export interface CacheLike {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
  delete?(request: Request): Promise<boolean>;
}

export interface CachedQueryOptions {
  /** The cache: caches.default (Cloudflare), await caches.open('exponential') (Deno, browsers' service workers). */
  cache: CacheLike;
  /** Seconds an answer is kept (default 60). A webhook purge drops it earlier. */
  ttlSeconds?: number;
  /**
   * The base address of the cache keys (default https://exponential-cache.invalid/q/). Give each site its own when
   * several share one cache and zone; on Cloudflare a host of your zone lets a purge by URL reach the entries too.
   */
  cacheKeyUrl?: string;
  /** The siteaccess the client answers in: part of the key (default: none, i.e. the site's own). */
  siteaccess?: string;
  /**
   * The visitor's request: with a preview cookie, an Authorization header or a session cookie, nothing is cached and
   * nothing is read from the cache.
   */
  request?: Request;
  /** Names of session cookies that mean "signed in" (default: names starting with eZSESSID). */
  sessionCookie?: RegExp;
  /** The preview cookie (default exp_preview). */
  previewCookie?: string;
  /** Force the network path without storing anything (a signed-in client, a draft). */
  bypass?: boolean;
  /** Runs the cache write after the response (ctx.waitUntil of Workers); default: the write is awaited. */
  waitUntil?: (promise: Promise<unknown>) => void;
}

export interface CachedQueryResult<TData> {
  data: TData;
  /** The purge tags of the answer (from the API, or stored with the cached copy). */
  cacheTags: string[];
  /** HIT: from the cache; MISS: from the API and stored; BYPASS: from the API, not stored. */
  cache: 'HIT' | 'MISS' | 'BYPASS';
}

const STORED_AT = 'X-Exponential-Stored-At';

/** JSON with the keys of every object sorted, so { a, b } and { b, a } give the same key. */
function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * The cache key of a query: the base address plus the SHA-256 of endpoint, siteaccess, document and variables.
 *
 *   const key = await queryCacheKey('https://cms.example.com/api/graphql', DOCUMENT, { id: 2 });
 */
export async function queryCacheKey(
  endpoint: string,
  document: string,
  variables: Record<string, unknown> | undefined,
  options: { siteaccess?: string; cacheKeyUrl?: string } = {},
): Promise<Request> {
  const base = options.cacheKeyUrl ?? 'https://exponential-cache.invalid/q/';
  const url = new URL(base);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('cacheKeyUrl is an http(s) address');
  }
  const hash = await sha256Hex(stableJson({ e: endpoint, s: options.siteaccess ?? '', d: document, v: variables ?? {} }));
  return new Request(new URL(hash, url.href.endsWith('/') ? url.href : `${url.href}/`).href, { method: 'GET' });
}

/** True when the request is a preview or signed in, so its answers must not be shared. */
export function isPrivateRequest(request: Request | undefined, options: { sessionCookie?: RegExp; previewCookie?: string } = {}): boolean {
  if (!request) return false;
  if (request.headers.has('Authorization')) return true;
  const cookies = request.headers.get('Cookie');
  if (!cookies) return false;
  const previewCookie = options.previewCookie ?? PREVIEW_COOKIE;
  if (readCookie(cookies, previewCookie) !== undefined) return true;
  const session = options.sessionCookie ?? /^eZSESSID/i;
  return cookies.split(';').some((part) => {
    const name = part.split('=')[0]?.trim() ?? '';
    return name !== '' && session.test(name);
  });
}

/**
 * Runs a query through the Cache API: a stored answer younger than ttlSeconds is returned as it is (HIT), otherwise
 * the client asks the site and the answer is stored with its purge tags (MISS). A request that is a preview or signed
 * in (see `request`), or `bypass: true`, always goes to the site and stores nothing (BYPASS). Answers with errors are
 * never stored. Use an anonymous client: the cache cannot see the client's credentials.
 *
 *   const { data, cacheTags } = await cachedQuery(client, PAGE, { alias }, {
 *     cache: caches.default, ttlSeconds: 300, request, waitUntil: (p) => ctx.waitUntil(p),
 *   });
 */
export async function cachedQuery<TData = unknown, TVariables extends Record<string, unknown> = Record<string, unknown>>(
  client: Pick<ExponentialClient, 'execute' | 'endpoint'>,
  document: TypedDocument<TData, TVariables> | string,
  variables: TVariables | undefined,
  options: CachedQueryOptions,
): Promise<CachedQueryResult<TData>> {
  const ttl = Math.floor(options.ttlSeconds ?? 60);
  if (!Number.isFinite(ttl) || ttl < 1) {
    throw new TypeError('ttlSeconds is a number of seconds of 1 or more');
  }
  if (options.bypass || isPrivateRequest(options.request, options)) {
    const result = await client.execute<TData, TVariables>(document, variables);
    return { data: result.data, cacheTags: result.cacheTags, cache: 'BYPASS' };
  }
  const keyOptions: { siteaccess?: string; cacheKeyUrl?: string } = {};
  if (options.siteaccess !== undefined) keyOptions.siteaccess = options.siteaccess;
  if (options.cacheKeyUrl !== undefined) keyOptions.cacheKeyUrl = options.cacheKeyUrl;
  const key = await queryCacheKey(client.endpoint, document, variables, keyOptions);
  const stored = await options.cache.match(key);
  if (stored) {
    const at = Number(stored.headers.get(STORED_AT));
    if (Number.isFinite(at) && Date.now() - at < ttl * 1000) {
      try {
        const data = (await stored.json()) as TData;
        return { data, cacheTags: parseCacheTags(stored.headers.get(CACHE_TAG_HEADER)), cache: 'HIT' };
      } catch {
        // a damaged entry is read as a miss and replaced
      }
    }
  }
  const result = await client.execute<TData, TVariables>(document, variables);
  if (result.errors === undefined || result.errors.length === 0) {
    const headers = new Headers({
      'Content-Type': 'application/json',
      // the Cache API of Cloudflare keeps an entry by its max-age; the stored time covers runtimes that ignore it
      'Cache-Control': `public, max-age=${ttl}`,
      [STORED_AT]: String(Date.now()),
    });
    if (result.cacheTags.length > 0) {
      headers.set(CACHE_TAG_HEADER, result.cacheTags.join(' '));
      // Cloudflare purges Cache API entries by this header too
      const cfTags = result.cacheTags.join(',');
      if (cfTags.length <= 16_000) headers.set('Cache-Tag', cfTags);
    }
    const write = options.cache.put(key, new Response(JSON.stringify(result.data), { headers })).catch(() => undefined);
    if (options.waitUntil) options.waitUntil(write);
    else await write;
  }
  return { data: result.data, cacheTags: result.cacheTags, cache: 'MISS' };
}
