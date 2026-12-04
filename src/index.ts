/**
 * @exponentialcms/edge: the Exponential CMS on edge runtimes (Cloudflare Workers, Vercel and Netlify edge functions,
 * Deno Deploy), all on Web Request and Response:
 *
 *   exponentialWebhookFetch()   the webhook end point as a fetch handler
 *   cachedQuery()               query answers in the Cache API, keyed by document, variables and site, with their tags
 *   cloudflarePurgeTags()       an invalidate function that purges tags in a Cloudflare zone
 *   netlifyPurge()              the same on Netlify's purgeCache
 *   withCdnTags()               the tag header of a page, drafts kept private
 *   createEdgeHandler()         a small router for the routes above
 */

export { DEFAULT_BODY_LIMIT, exponentialWebhookFetch, readBodyLimited } from './webhook.js';
export type { WebhookFetchOptions } from './webhook.js';
export { cachedQuery, isPrivateRequest, queryCacheKey } from './cache.js';
export type { CacheLike, CachedQueryOptions, CachedQueryResult } from './cache.js';
export { CdnPurgeError, cloudflarePurgeTags, netlifyPurge } from './purge.js';
export type { CloudflarePurgeOptions, NetlifyPurgeCacheLike } from './purge.js';
export { withCdnTags } from './headers.js';
export type { CdnTagOptions } from './headers.js';
export { createEdgeHandler } from './router.js';
export type { EdgeHandlerOptions, EdgeRouteHandler, ExecutionContextLike } from './router.js';
