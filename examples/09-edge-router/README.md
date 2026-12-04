# 09: The edge router

**Shows:** `createEdgeHandler()`, `EdgeHandlerOptions` (`client`, `webhook` with `route`, `preview` with `route` and
`exitRoute`, `routes`, `fallback`), `EdgeRouteHandler`, `ExecutionContextLike`.

```bash
npm run build && npm run examples -- 09
```

| Route | Default | Methods |
|---|---|---|
| webhook | `/api/revalidate` | `POST` |
| preview | `/api/preview` | `GET`, `HEAD` |
| preview exit | `/api/preview/exit` | `GET`, `HEAD` |
| yours | `"GET /path"`, `"POST /path"`, or `"/path"` for any method | as given |

Paths match exactly (no patterns, no trailing-slash folding). A known path with another method answers `405` with
`Allow`; an unknown path goes to `fallback` (default `404 not found`). The second argument of every handler is the
execution context (`ctx` of a Worker).
