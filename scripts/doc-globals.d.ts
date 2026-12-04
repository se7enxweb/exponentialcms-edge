// Ambient names the documentation's code blocks may use without setting them up first (scripts/check-doc-blocks.mjs
// type-checks every block with this file). Each stands for something your own application or platform has.
import type { ExponentialClient } from '@exponentialcms/client';
import type { CacheLike, ExecutionContextLike, NetlifyPurgeCacheLike } from '@exponentialcms/edge';

declare global {
  /** An anonymous client of your site, as `createClient({ url, siteaccess })` makes it. */
  const client: ExponentialClient;
  /** The Web Request the edge function received. */
  const request: Request;
  /** The execution context of a Cloudflare Worker (`ctx`). */
  const ctx: ExecutionContextLike;
  /** The bindings and secrets of a Cloudflare Worker (`env`). */
  const env: {
    EXPONENTIAL_URL: string;
    EXPONENTIAL_SITEACCESS: string;
    EXPONENTIAL_WEBHOOK_SECRET: string;
    CF_ZONE_ID: string;
    CF_API_TOKEN: string;
  };
  /** A Cache of the Cache API: `caches.default` on Cloudflare, `await caches.open('exponential')` on Deno. */
  const edgeCache: CacheLike;
  /** `purgeCache` of `@netlify/functions`. */
  const purgeCache: NetlifyPurgeCacheLike;
  /** Renders a page of your application to HTML. */
  function render(data: unknown): string;
}

export {};
