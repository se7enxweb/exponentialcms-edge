/**
 * The webhook end point as a fetch handler: Cloudflare Workers, Vercel and Netlify edge functions and Deno Deploy all
 * hand a route a Web Request and take a Web Response.
 */

import { createWebhookReceiver, webhookResponse, type WebhookReceiverOptions } from '@exponentialcms/client';

/** The default limit of a webhook body: 1 MB. */
export const DEFAULT_BODY_LIMIT = 1_048_576;

export interface WebhookFetchOptions extends WebhookReceiverOptions {
  /** The largest body read (default 1 MB, a positive integer); a larger one answers 413 without reading the rest. */
  limitBytes?: number;
  /**
   * Called when `invalidate` (or `onEvent`) throws; the handler then answers 500, so Exponential sends the event
   * again. Default: console.error.
   */
  onError?: (error: unknown) => void;
}

function plain(status: number, text: string, extra: Record<string, string> = {}): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', ...extra } });
}

/**
 * A fetch(request) handler for Exponential's webhooks: reads the body raw (at most 1 MB), checks the signature over
 * those bytes and hands the cache tags of the event to `invalidate`; 204 once done, 401 for a forged or stale event,
 * 405 (with Allow: POST) for anything but POST, 413 for a body above the limit, 500 when `invalidate` failed.
 *
 *   // a Cloudflare Worker
 *   export default {
 *     fetch: (request, env) => exponentialWebhookFetch({
 *       secret: env.EXPONENTIAL_WEBHOOK_SECRET,
 *       invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
 *     })(request),
 *   };
 */
export function exponentialWebhookFetch(options: WebhookFetchOptions): (request: Request) => Promise<Response> {
  const limit = options.limitBytes ?? DEFAULT_BODY_LIMIT;
  if (!Number.isInteger(limit) || limit < 1) {
    throw new TypeError('limitBytes is a positive integer number of bytes');
  }
  const { limitBytes: _limit, onError, ...receiverOptions } = options;
  void _limit;
  const receive = createWebhookReceiver({ ...receiverOptions, maxBodyBytes: limit });
  const report = onError ?? ((error: unknown) => console.error('the Exponential webhook could not be handled', error));
  return async (request) => {
    if (request.method !== 'POST') {
      return plain(405, 'POST only', { Allow: 'POST' });
    }
    if (request.bodyUsed) {
      return plain(500, 'the request body was read before the webhook handler');
    }
    try {
      return webhookResponse(await receive(request));
    } catch (error) {
      report(error);
      return plain(500, 'the event could not be handled');
    }
  };
}
