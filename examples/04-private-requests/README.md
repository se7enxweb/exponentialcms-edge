# 04: Private requests

**Shows:** `isPrivateRequest()` and its options `previewCookie` and `sessionCookie`, and how `cachedQuery()` and
`withCdnTags()` use it.

```bash
npm run build && npm run examples -- 04
```

A request is private when it has an `Authorization` header, the preview cookie (`exp_preview` by default), or a
session cookie (a name matching `/^eZSESSID/i` by default). `null` and `undefined` are not private. A private request
makes `cachedQuery` answer `BYPASS` and `withCdnTags` make the response private.
