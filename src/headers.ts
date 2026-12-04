/**
 * The cache headers of a page rendered at the edge.
 */

import { applyCacheTags, makePrivate, type CdnName } from '@exponentialcms/client';
import { isPrivateRequest } from './cache.js';

export interface CdnTagOptions {
  /**
   * The visitor's request: with the preview cookie, an Authorization header or a session cookie, the response is made
   * private and gets no tags.
   */
  request?: Request;
  /** The preview cookie (default exp_preview). */
  previewCookie?: string;
  /** Names of session cookies that mean "signed in" (default: names starting with eZSESSID). */
  sessionCookie?: RegExp;
  /** Put in front of every tag (several sites in one zone): the same prefix as the purge function's. */
  prefix?: string;
  /**
   * Cache-Control when the tags do not fit into one header (default no-store: nothing caches a page a purge cannot
   * reach). Give e.g. 'public, max-age=60' only if a minute of stale content is acceptable.
   */
  overflowCacheControl?: string;
}

/**
 * A copy of the response with the purge tags of the page in the header of your CDN (Cache-Tag, Surrogate-Key,
 * Netlify-Cache-Tag, Edge-Cache-Tag), joined with tags it carries already (applyCacheTags of the client). A private
 * request (preview cookie, Authorization, session cookie) makes the copy private: private, no-store, no tag or CDN
 * cache header, Vary: Cookie. A private response, one that sets a cookie and a non-2xx response get no tags; tags
 * that do not fit into one header give no-store (or `overflowCacheControl`).
 *
 *   return withCdnTags(new Response(html, { headers: { 'Content-Type': 'text/html' } }), result.cacheTags, 'cloudflare', { request });
 */
export function withCdnTags(response: Response, tags: Iterable<string>, cdn: CdnName = 'cloudflare', options: CdnTagOptions = {}): Response {
  const copy = new Response(response.body, response);
  const privateOptions: { sessionCookie?: RegExp; previewCookie?: string } = {};
  if (options.sessionCookie !== undefined) privateOptions.sessionCookie = options.sessionCookie;
  if (options.previewCookie !== undefined) privateOptions.previewCookie = options.previewCookie;
  if (isPrivateRequest(options.request, privateOptions)) {
    makePrivate(copy.headers);
    return copy;
  }
  const applyOptions: { cdn: CdnName; status: number; prefix?: string; overflowCacheControl?: string } = { cdn, status: response.status };
  if (options.prefix !== undefined) applyOptions.prefix = options.prefix;
  if (options.overflowCacheControl !== undefined) applyOptions.overflowCacheControl = options.overflowCacheControl;
  applyCacheTags(copy.headers, tags, applyOptions);
  return copy;
}
