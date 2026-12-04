/**
 * A small router for an edge function that serves only the routes of this package and passes the rest on.
 */

import { createPreviewExitHandler, createPreviewHandler, type ExponentialClient, type PreviewHandlerOptions } from '@exponentialcms/client';
import { exponentialWebhookFetch, type WebhookFetchOptions } from './webhook.js';

/**
 * The execution context of a Cloudflare Worker (`ctx`), or any object with `waitUntil`: work that may finish after
 * the response.
 *
 * @example
 * ```ts
 * import type { ExecutionContextLike } from '@exponentialcms/edge';
 *
 * function later(context: ExecutionContextLike | undefined, work: Promise<unknown>): void {
 *   if (context) context.waitUntil(work);
 * }
 * ```
 */
export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

/**
 * A route of {@link createEdgeHandler}: a Web Request (and the execution context, when the platform gives one) in,
 * a Response out.
 *
 * @example
 * ```ts
 * import type { EdgeRouteHandler } from '@exponentialcms/edge';
 *
 * const health: EdgeRouteHandler = () => new Response('ok', { headers: { 'Cache-Control': 'no-store' } });
 * ```
 */
export type EdgeRouteHandler = (request: Request, context?: ExecutionContextLike) => Response | Promise<Response>;

/**
 * The options of {@link createEdgeHandler}.
 *
 * @example
 * ```ts
 * import { cloudflarePurgeTags, type EdgeHandlerOptions } from '@exponentialcms/edge';
 *
 * const options: EdgeHandlerOptions = {
 *   client,
 *   webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }) },
 *   preview: { maxAgeSeconds: 600 },
 *   routes: { 'GET /health': () => new Response('ok') },
 *   fallback: (incoming) => fetch(incoming),
 * };
 * ```
 */
export interface EdgeHandlerOptions {
  /** Your routes: "GET /path", "POST /path" or "/path" (any method), matched on the exact path. */
  routes?: Record<string, EdgeRouteHandler>;
  /** The webhook route (default route /api/revalidate). */
  webhook?: WebhookFetchOptions & { route?: string };
  /** The preview routes (default /api/preview and /api/preview/exit); needs client. */
  preview?: Omit<PreviewHandlerOptions, 'client'> & { route?: string; exitRoute?: string };
  /** The client that checks preview tokens. */
  client?: Pick<ExponentialClient, 'request'>;
  /** Everything else (default: 404). */
  fallback?: EdgeRouteHandler;
}

/**
 * A `fetch(request, ctx)` handler with the webhook route (`POST /api/revalidate`), the preview routes (`GET` and
 * `HEAD /api/preview`, `/api/preview/exit`; need `client`), and your own routes (`"GET /path"`, `"POST /path"`, or
 * `"/path"` for any method). Paths match exactly. A known path with another method answers 405 with `Allow`;
 * everything else goes to `fallback` (default 404).
 *
 * @param options - See {@link EdgeHandlerOptions}.
 * @throws TypeError for a route key that is not `"METHOD /path"` or `"/path"`, or preview routes without a client.
 *
 * @example
 * ```ts
 * import { cloudflarePurgeTags, createEdgeHandler } from '@exponentialcms/edge';
 *
 * export default {
 *   fetch: createEdgeHandler({
 *     client,
 *     webhook: { secret: env.EXPONENTIAL_WEBHOOK_SECRET, invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }) },
 *     preview: {},
 *     fallback: (incoming) => fetch(incoming), // the origin
 *   }),
 * };
 * ```
 */
export function createEdgeHandler(options: EdgeHandlerOptions): (request: Request, context?: ExecutionContextLike) => Promise<Response> {
  const exact = new Map<string, EdgeRouteHandler>();
  const add = (key: string, handler: EdgeRouteHandler) => {
    const match = /^(?:([A-Z]+) )?(\/\S*)$/.exec(key);
    if (!match) throw new TypeError(`a route is "METHOD /path" or "/path": ${key}`);
    exact.set(`${match[1] ?? '*'} ${match[2]}`, handler);
  };
  if (options.webhook) {
    add(`POST ${options.webhook.route ?? '/api/revalidate'}`, exponentialWebhookFetch(options.webhook));
  }
  if (options.preview) {
    if (!options.client) throw new TypeError('the preview routes need the client that checks the token');
    const { route, exitRoute, ...rest } = options.preview;
    const open = createPreviewHandler({ ...rest, client: options.client });
    const exitOptions: { cookieName?: string } = {};
    if (rest.cookieName !== undefined) exitOptions.cookieName = rest.cookieName;
    const exit = createPreviewExitHandler(rest.path !== undefined ? { ...exitOptions, path: rest.path } : exitOptions);
    for (const method of ['GET', 'HEAD']) {
      add(`${method} ${route ?? '/api/preview'}`, open);
      add(`${method} ${exitRoute ?? '/api/preview/exit'}`, exit);
    }
  }
  for (const [key, handler] of Object.entries(options.routes ?? {})) add(key, handler);
  const fallback = options.fallback ?? (() => new Response('not found', { status: 404 }));
  return async (request, context) => {
    const path = new URL(request.url).pathname;
    const handler = exact.get(`${request.method} ${path}`) ?? exact.get(`* ${path}`);
    if (!handler) {
      const allowed = [...exact.keys()].filter((k) => k.endsWith(` ${path}`)).map((k) => k.slice(0, k.indexOf(' ')));
      if (allowed.length > 0) {
        return new Response('method not allowed', { status: 405, headers: { Allow: allowed.join(', '), 'Cache-Control': 'no-store' } });
      }
    }
    return (handler ?? fallback)(request, context);
  };
}
