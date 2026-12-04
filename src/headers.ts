/**
 * The cache headers of a page rendered at the edge.
 */

import { CacheTagOverflowError, PREVIEW_COOKIE, cdnCacheTagHeaders, readCookie, type CdnName } from '@exponentialcms/client';

export interface CdnTagOptions {
  /** The visitor's request: with the preview cookie, the response is private and gets no tags. */
  request?: Request;
  /** The preview cookie (default exp_preview). */
  previewCookie?: string;
  /** Put in front of every tag (several sites in one zone). */
  prefix?: string;
  /** Seconds a page may be cached when its tags do not fit into one header (default 60). */
  fallbackMaxAge?: number;
}

/**
 * A copy of the response with the purge tags of the page in the header of your CDN (Cache-Tag, Surrogate-Key,
 * Netlify-Cache-Tag, Edge-Cache-Tag), joined with tags it carries already. With the preview cookie on `request`, the
 * copy gets `Cache-Control: private, no-store` and no tag header; a private or no-store response is returned as it
 * is; tags that do not fit into one header give no tag header and `Cache-Control: public, max-age=60`.
 *
 *   return withCdnTags(new Response(html, { headers: { 'Content-Type': 'text/html' } }), result.cacheTags, 'cloudflare', { request });
 */
export function withCdnTags(response: Response, tags: Iterable<string>, cdn: CdnName = 'cloudflare', options: CdnTagOptions = {}): Response {
  const name = Object.keys(cdnCacheTagHeaders(['ez-all'], cdn))[0] ?? 'Cache-Tag';
  const copy = new Response(response.body, response);
  const preview = readCookie(options.request?.headers.get('Cookie'), options.previewCookie ?? PREVIEW_COOKIE) !== undefined;
  if (preview) {
    copy.headers.set('Cache-Control', 'private, no-store');
    copy.headers.delete(name);
    return copy;
  }
  if (/\b(private|no-store)\b/i.test(response.headers.get('Cache-Control') ?? '')) {
    return copy;
  }
  const before = (response.headers.get(name) ?? '').split(/[\s,]+/).filter(Boolean);
  try {
    const added = Object.values(cdnCacheTagHeaders(tags, cdn, options.prefix ?? ''))[0]?.split(/[\s,]+/) ?? [];
    for (const [header, value] of Object.entries(cdnCacheTagHeaders([...before, ...added], cdn))) {
      copy.headers.set(header, value);
    }
  } catch (error) {
    if (!(error instanceof CacheTagOverflowError)) throw error;
    copy.headers.delete(name);
    copy.headers.set('Cache-Control', `public, max-age=${Math.max(0, Math.floor(options.fallbackMaxAge ?? 60))}`);
  }
  return copy;
}
