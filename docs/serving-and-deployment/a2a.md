# A2A (Agent-to-Agent)

`bloody.a2a` (`packages/a2a`, `caps: [.Clock, .Scheduler, .Stdio]`) implements plain-value Agent-to-Agent (A2A) agent card discovery, a JSON-RPC 2.0 HTTP handler backed by `bloody.Storage`, and a transport-agnostic client. It depends only on `bloody` and `bloody.serve` and opens no sockets itself.

## Core types

```blood
@derive(Eq, Show, std.Json)
pub struct AgentSkill {
    pub id: str,
    pub name: str,
    pub description: str,
}

@derive(Eq, Show, std.Json)
pub struct AgentCard {
    pub name: str,
    pub description: str,
    pub url: str,
    pub version: str = "0.3.0",
    pub skills: Vec<AgentSkill> = [],
}

@derive(Copy, Eq, Show, std.Json)
pub enum TaskState {
    Submitted,
    Working,
    InputRequired,
    Completed,
    Canceled,
    Failed,
}

@derive(Eq, Show, std.Json)
pub struct A2aTask {
    pub id: str,
    pub state: TaskState,
    pub output: Option<str> = .None,
    pub prompt: Option<str> = .None,
}
```

`AgentCard` advertises an agent's identity, URL, version, and skills at `GET /.well-known/agent.json`. `A2aTask` captures the latest state snapshot persisted under `"@a2a/<id>"` in `bloody.Storage`.

## Server: `handle_a2a`

```blood
pub fn handle_a2a(
    req: bloody.serve.Request,
    card: AgentCard,
    on_task: (str, str) -> Result<str, bloody.Error>,
) -> bloody.serve.Response needs { bloody.Storage }
```

`handle_a2a` routes two endpoints and returns `404` for anything else:

- `GET /.well-known/agent.json` — returns `200` with `card` encoded as JSON.
- `POST /a2a` — processes a JSON-RPC 2.0 request and returns `200` with `content-type: application/json`.

Supported JSON-RPC methods on `POST /a2a`:

| Method | Params | Behavior |
| --- | --- | --- |
| `tasks/send` | `{ "id": "<non-empty>", "text": "..." }` | Calls `on_task(id, text)`, maps the outcome to `A2aTask`, appends the snapshot to `"@a2a/<id>"`, and returns it |
| `tasks/get` | `{ "id": "<non-empty>" }` | Reads the latest saved snapshot from `"@a2a/<id>"`, or returns `-32602` when not found |
| `tasks/cancel` | `{ "id": "<non-empty>" }` | Persists an `A2aTask` with `state: .Canceled` to `"@a2a/<id>"` and returns it |

Outcome mapping for `tasks/send`:

| `on_task` return | `TaskState` | Field populated |
| --- | --- | --- |
| `.Ok(output)` | `.Completed` | `output: .Some(output)` |
| `.Err(bloody.Error.Waiting { ask, .. })` | `.InputRequired` | `prompt: .Some(ask)` |
| `.Err(bloody.Error.Sleeping { name, .. })` | `.Working` | `prompt: .Some(name)` |
| `.Err(err)` | `.Failed` | `prompt: .Some("$err")` |

Malformed JSON, invalid requests, missing/invalid parameters, unknown methods, and storage errors return standard JSON-RPC 2.0 error codes (`-32700`, `-32600`, `-32602`, `-32601`, `-32603`).

```blood
let card = bloody.a2a.AgentCard {
    name: "billing-agent",
    description: "Answers billing questions and processes approved refunds.",
    url: "https://agents.example/a2a",
    skills: [
        bloody.a2a.AgentSkill {
            id: "refund",
            name: "Process refund",
            description: "Refunds an order after approval.",
        },
    ],
}

let resp = bloody.a2a.handle_a2a(req, card) { id, text =>
    let out: Result<str, bloody.Error> = try {
        bloody.run<str>(id) { r =>
            r.step<str>("reply") { "handled: $text" }?
        }?
    }
    out
}
```

## Client: `A2aTransport` and `A2aClient`

```blood
@derive(Copy, Eq, Show)
pub struct A2aClient {}

pub shareable service A2aTransport {
    fn post(json_rpc: str) -> str
}

pub fn A2aClient.send_task(id: str, text: str) -> Result<A2aTask, str>
    needs { A2aTransport }

pub fn A2aClient.get_task(id: str) -> Result<A2aTask, str>
    needs { A2aTransport }
```

Implement `A2aTransport` as a Blood `layer` over your HTTP client or an in-memory adapter calling `handle_a2a` directly:

- `A2aClient.send_task(id, text)` sends a `tasks/send` JSON-RPC 2.0 request and decodes the resulting `A2aTask`.
- `A2aClient.get_task(id)` sends a `tasks/get` JSON-RPC 2.0 request and decodes the latest `A2aTask`.
- Both return `.Err(message)` when the response contains a JSON-RPC `error` object, is missing `result`, or fails JSON decoding.

## Next steps

- [MCP](mcp.md) — Tool discovery and calls over JSON-RPC 2.0
- [Channels](channels.md) — Slack, Discord, and Telegram webhook handlers
- [HTTP and SSE](http-and-sse.md) — Plain-value HTTP dispatch and authorization policies
