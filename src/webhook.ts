/**
 * The webhook end point as a fetch handler: Cloudflare Workers, Vercel and Netlify edge functions and Deno Deploy all
 * hand a route a Web Request and take a Web Response.
 */

import { createWebhookReceiver, webhookResponse, type WebhookReceiverOptions } from '@exponentialcms/client';

/**
 * The default limit of a webhook body: 1 048 576 bytes (1 MiB). A larger body answers 413 without the rest being
 * read.
 *
 * @example
 * ```ts
 * import { DEFAULT_BODY_LIMIT, exponentialWebhookFetch } from '@exponentialcms/edge';
 *
 * const handler = exponentialWebhookFetch({
 *   secret: env.EXPONENTIAL_WEBHOOK_SECRET,
 *   invalidate: () => undefined,
 *   limitBytes: DEFAULT_BODY_LIMIT / 4, // events are small; 256 KiB is plenty
 * });
 * ```
 */
export const DEFAULT_BODY_LIMIT = 1_048_576;

/**
 * The options of {@link exponentialWebhookFetch}: every option of the client's `createWebhookReceiver`
 * (`secret`, `invalidate`, `tagPrefix`, `onEvent`, `toleranceSeconds`, `rememberDeliveries`), plus `limitBytes`
 * (which replaces the receiver's `maxBodyBytes`) and `onError`.
 *
 * @example
 * ```ts
 * import { cloudflarePurgeTags, type WebhookFetchOptions } from '@exponentialcms/edge';
 *
 * const options: WebhookFetchOptions = {
 *   secret: env.EXPONENTIAL_WEBHOOK_SECRET,
 *   invalidate: cloudflarePurgeTags({ zoneId: env.CF_ZONE_ID, apiToken: env.CF_API_TOKEN }),
 *   limitBytes: 262_144,
 *   onError: (error) => console.error('purge failed, Exponential will retry', error),
 * };
 * ```
 */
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
 * A `fetch(request)` handler for Exponential's webhooks, for every edge runtime: reads the body raw (at most
 * `limitBytes`), checks the signature over those bytes and the timestamp, drops a repeated delivery, and hands the
 * cache tags of the event to `invalidate`. Answers 204 once done, 200 for a duplicate, 400 for a body that is not an
 * event, 401 for a forged or stale request, 405 (with `Allow: POST`) for anything but POST, 413 above the limit, and 500
 * (after `onError`) when `invalidate` failed or the body was already read, so Exponential sends the event again.
 *
 * @param options - See {@link WebhookFetchOptions}.
 * @throws TypeError when `limitBytes` is not a positive integer, or the secret is empty.
 *
 * @example
 * ```ts
 * import { cloudflarePurgeTags, exponentialWebhookFetch } from '@exponentialcms/edge';
 *
 * // a Cloudflare Worker that only receives webhooks
 * export default {
 *   fetch: (incoming: Request, bindings: typeof env) =>
 *     exponentialWebhookFetch({
 *       secret: bindings.EXPONENTIAL_WEBHOOK_SECRET,
 *       invalidate: cloudflarePurgeTags({ zoneId: bindings.CF_ZONE_ID, apiToken: bindings.CF_API_TOKEN }),
 *     })(incoming),
 * };
 * ```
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
