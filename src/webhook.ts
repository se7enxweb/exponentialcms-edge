/**
 * The webhook end point as a fetch handler: Cloudflare Workers, Vercel and Netlify edge functions and Deno Deploy all
 * hand a route a Web Request and take a Web Response.
 */

import { createWebhookReceiver, webhookResponse, type WebhookReceiverOptions } from '@exponentialcms/client';

/** The default limit of a webhook body: 1 MB. */
export const DEFAULT_BODY_LIMIT = 1_048_576;

export interface WebhookFetchOptions extends WebhookReceiverOptions {
  /** The largest body read (default 1 MB); a larger one answers 413 without reading the rest. */
  limitBytes?: number;
}

function plain(status: number, text: string): Response {
  return new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}

/** The body of a request up to limit bytes, or null when it is larger (the rest is not read). */
export async function readBodyLimited(request: Request, limit: number = DEFAULT_BODY_LIMIT): Promise<Uint8Array<ArrayBuffer> | null> {
  const declared = Number(request.headers.get('Content-Length'));
  if (Number.isFinite(declared) && declared > limit) {
    return null;
  }
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * A fetch(request) handler for Exponential's webhooks: reads the body raw (at most 1 MB), checks the signature and
 * hands the cache tags of the event to `invalidate`; 204 once done, 401 for a forged or stale event, 405 for anything
 * but POST, 413 for a body above the limit.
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
  const receive = createWebhookReceiver(options);
  const limit = options.limitBytes ?? DEFAULT_BODY_LIMIT;
  return async (request) => {
    if (request.method !== 'POST') {
      return webhookResponse({ status: 405, reason: 'POST only' });
    }
    if (request.bodyUsed) {
      return plain(500, 'the request body was read before the webhook handler');
    }
    const body = await readBodyLimited(request, limit);
    if (body === null) {
      return plain(413, `the request body is larger than ${limit} bytes`);
    }
    return webhookResponse(await receive(new Request(request.url, { method: 'POST', headers: request.headers, body })));
  };
}
