# Authentication

**What this is.** Which credentials belong where in an edge deployment: the anonymous client for cached queries,
secrets for webhooks and purges, previews without credentials, and signed-in visitors. **When to use it.** Before you
put any key or token into an edge function.

Quick example, the safe default:

```ts
import { createClient } from '@exponentialcms/client';

// anonymous: everything cachedQuery stores is what every visitor may see
const site = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site' });
```

## The credentials of an edge deployment

| Credential | Used by | Where it lives | Never |
|---|---|---|---|
| none (anonymous) | `cachedQuery`, page rendering | | |
| webhook signing secret | `exponentialWebhookFetch` | a platform secret | in code, logs, the bundle |
| Cloudflare API token (*Zone > Cache Purge*) | `cloudflarePurgeTags` | a platform secret | a global API key; a token for other zones |
| Netlify token (only outside Netlify) | `netlifyPurge(..., { extra })` | a platform secret | in code |
| a personal API key of the CMS | queries that must read more than anonymous | a platform secret | with `cachedQuery` (it would cache an editor's view publicly) |
| a visitor's OAuth token | per-visitor rendering | the visitor's request | in any shared cache |
| a preview token | `preview(token:)` queries | an `HttpOnly` cookie | in a shared cache |

## Why cached queries are anonymous

`cachedQuery` keys an entry by end point, siteaccess, key parts, document and variables. It cannot see the client's
credentials (the client keeps its options private). An answer read with a key would be stored under the same key as
an anonymous answer and served to everybody. Therefore:

- create the client for `cachedQuery` **without** `auth`;
- for queries that need more rights, use a second client with a key and `bypass: true`, or call it directly.

```ts
import { apiKey, createClient } from '@exponentialcms/client';
import { cachedQuery } from '@exponentialcms/edge';

declare const keyFromSecretStore: string;
const privileged = createClient({ url: env.EXPONENTIAL_URL, siteaccess: 'site', auth: apiKey(keyFromSecretStore) });
const stock = await cachedQuery(privileged, '{ siteaccess { name } }', undefined, { cache: edgeCache, siteaccess: 'site', bypass: true });
```

## Visitors who are signed in

A request with an `Authorization` header or a session cookie (`eZSESSID...` by default) is private:
`cachedQuery` answers `BYPASS` and `withCdnTags` makes the response private. To render with the visitor's own
rights, forward their token with a client of its own (`bearerToken` of `@exponentialcms/client`); never store it.

## Previews

The preview routes check a token with the CMS (`preview(token:)`) and need **no** credentials: the token is its own
permission, short-lived and signed by the CMS. The cookie is `HttpOnly`, so scripts cannot read it.

## The webhook secret

- shown once by `exp:graphql:webhooks --add ... --apply`; store it as a platform secret immediately;
- rotate by setting a new secret on the CMS (Setup > Secrets) and on the platform; deliveries signed with the old one
  are refused (401) and retried by the CMS until the new one is in place;
- an empty secret makes `exponentialWebhookFetch` throw when the handler is made.

## The Cloudflare token

Create it under My Profile > API Tokens with only *Zone > Cache Purge* for the one zone. `cloudflarePurgeTags` sends
it only in the `Authorization` header and never includes it in an error message.
