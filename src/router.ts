/**
 * A small router for an edge function that serves only the routes of this package and passes the rest on.
 */

import { createPreviewExitHandler, createPreviewHandler, type ExponentialClient, type PreviewHandlerOptions } from '@exponentialcms/client';
import { exponentialWebhookFetch, type WebhookFetchOptions } from './webhook.js';

/** The execution context of a Cloudflare Worker (or any object with waitUntil). */
export interface ExecutionContextLike {
  waitUntil(promise: Promise<unknown>): void;
}

export type EdgeRouteHandler = (request: Request, context?: ExecutionContextLike) => Response | Promise<Response>;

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
 * A fetch(request, ctx) handler with the webhook route, the preview routes and your own routes.
 *
 *   export default {
 *     fetch: createEdgeHandler({
 *       client,
 *       webhook: { secret: SECRET, invalidate: cloudflarePurgeTags({ zoneId, apiToken }) },
 *       preview: {},
 *       fallback: (request) => fetch(request), // the origin
 *     }),
 *   };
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
