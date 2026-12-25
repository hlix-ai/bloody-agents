# HTTP and SSE

`bloody.serve` models HTTP requests, responses, headers, path parameters, and Server-Sent Events (SSE) as plain Blood values with `caps: []` and zero socket dependencies. You can plug the same handlers into a native HTTP server, Cloudflare Workers, or unit tests.

## Core types and helpers

From `packages/serve/http.blood` and `packages/serve/sse.blood`:

- `Method`: `GET | POST | PUT | DELETE | PATCH | OPTIONS | HEAD`
- `Header { name: str, value: str }`
- `Request { method, path, headers, body }` — with `req.header(name)` (ASCII case-insensitive) and `req.json<T>()`
- `Response { status, headers, body }` — with `Response.text`, `Response.json`, `Response.error`, and `Response.sse`
- `match_path(pattern, path) -> Option<Map<str, str>>` — strips `?query` and captures `:param` segments
- `SseEvent { event, data, id }` — with `encode()`, `sse_chunk(text)`, and `sse_json(event, value)`

## Routing runs with `dispatch`

`bloody.serve.dispatch` handles:

| Route | Behavior |
| --- | --- |
| `GET /health` | Returns `200 {"status":"ok"}` |
| `POST /runs/:id` | Calls `on_run(id, req.body)` and maps the result to `RunReply` |
| `POST /runs/:id/answer` | Decodes `AnswerInput { step, value }`, parses `value` as JSON, and calls `bloody.answer` |
| `GET /runs/:id/watch` | Streams run log records as SSE `step` events from `?from=<n>` or `Last-Event-ID` (see note below) |

Because Blood closure types cannot list concrete `fails` sets, `on_run` has signature `(str, str) -> Result<str, bloody.Error>`:

```blood
let resp = bloody.serve.dispatch(req) { id, body =>
    let out: Result<str, bloody.Error> = try {
        bloody.run<str>(id) { r =>
            r.step<str>("echo") { body.clone() }?
        }?
    }
    out
}
```

### Status code mapping

| Outcome | HTTP status | Body |
| --- | --- | --- |
| `.Ok(output)` | `200` | `RunReply { id, status: "done", output: .Some(output) }` |
| `.Err(bloody.Error.Waiting { name, ask })` | `202` | `RunReply { id, status: "waiting", step: .Some(name), ask: .Some(ask) }` |
| `.Err(bloody.Error.Sleeping { name, until_ms })` | `202` | `RunReply { id, status: "sleeping", step: .Some(name), wake_at_ms: .Some(until_ms) }` |
| `Storage.Error.Busy` / `Conflict` | `409` | `{"error":"run is busy"}` / `{"error":"run conflict"}` |
| Duplicate answer (`answer` returns `false`) | `409` | `{"error":"step already answered"}` |
| Invalid answer JSON or watch offset | `400` | `{"error":"..."}` |
| Unknown route | `404` | `{"error":"not found"}` |
| Other `bloody.Error` | `500` | `{"error":"..."}` |

Use `bloody.serve.answer_raw(id, step, json_value)` when storing a raw JSON literal outside HTTP routing.

## Streaming with `dispatch_stream`

`bloody.serve.dispatch_stream` matches `POST /runs/:id/stream` (and `POST /runs/:id`). Its handler takes `(str, str, mut Vec<SseEvent>) -> Result<str, bloody.Error>`:

```blood
let resp = bloody.serve.dispatch_stream(req) { id, body, mut events =>
    events.push(bloody.serve.sse_chunk("thinking..."))
    let out: Result<str, bloody.Error> = try {
        bloody.run<str>(id) { r =>
            r.step<str>("echo") { body.clone() }?
        }?
    }
    out
}
```

After `on_stream` returns, `dispatch_stream` appends a terminal named SSE event: `done`, `waiting`, `sleeping`, or `error`, and returns HTTP `200` with `content-type: text/event-stream` and `cache-control: no-cache`.

> **Roadmap note:** `GET /runs/:id/watch` and the `Sleeping` mapping in `packages/serve/router.blood` integrate with `bloody.watch`, `bloody.LogRecord`, and `bloody.Error.Sleeping` from the `0.2` sleep and resumable-streams contract (see [Feature Matrix](../features.md)).

## Authentication and roles (`Auth` & `dispatch_authed`)

`packages/serve/auth.blood` defines caller authentication as a Blood service:

- `Principal { id: str, roles: Vec<str> }` with `has_role(role) -> bool`
- `AuthError`: `Missing | Invalid { why } | Forbidden { why }`
- `service Auth { fn verify(req: Request) -> Principal fails { AuthError } }`
- Built-in layers:
  - `Auth.AllowAll(id)` — authenticates every request as `id` with no roles (local development/tests)
  - `Auth.Bearer(tokens: Map<str, Principal>)` — validates `Authorization: Bearer <token>` (case-insensitive header and scheme)

`dispatch_authed(req, required_role, on_run)` leaves `GET /health` unauthenticated, verifies `Auth.verify(req)` (mapping `Missing`/`Invalid` to `401` and `Forbidden` to `403`), enforces `required_role` (`403` when missing), and passes `principal` to `on_run: (Principal, str, str) -> Result<str, bloody.Error>`:

```blood
provide { bloody.Storage.Memory, bloody.serve.Auth.Bearer(tokens) } {
    let resp = bloody.serve.dispatch_authed(req, .Some("admin")) { principal, id, body =>
        let out: Result<str, bloody.Error> = try {
            bloody.run<str>(id) { r =>
                r.step<str>("who") { "${principal.id}:$body" }?
            }?
        }
        out
    }
}
```

## Next steps

- [TypeScript Client](typescript-client.md) — Consume these endpoints from Node.js or browsers
- [Cloudflare and Edge](cloudflare-and-edge.md) — Run `bloody_dispatch` inside Workers
- [MCP](mcp.md) — Planned `0.3` Model Context Protocol support
