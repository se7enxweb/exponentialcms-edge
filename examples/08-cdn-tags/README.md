# 08: Tagging pages for the CDN

**Shows:** `withCdnTags()` and `CdnTagOptions` (`request`, `prefix`, `previewCookie`, `sessionCookie`,
`overflowCacheControl`), for each CDN.

```bash
npm run build && npm run examples -- 08
```

| Situation | Result |
|---|---|
| public request, 2xx, tags fit | the CDN's tag header, joined with tags already there |
| private request (preview, `Authorization`, session cookie) | `private, no-store`, no tag or CDN cache header, `Vary: Cookie` |
| the response is `private`/`no-store` | no tags, CDN cache headers removed |
| the response sets a cookie | made private |
| not 2xx | untouched |
| more than 16 000 characters of tags | no tags, no CDN cache header, `no-store` (or `overflowCacheControl`) |

`withCdnTags` returns a **copy**; the response you pass is not changed. Set `Cache-Control` before calling it.
