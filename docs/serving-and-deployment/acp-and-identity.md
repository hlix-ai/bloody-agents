# ACP and Agent Identity

`bloody.acp` (`packages/acp`, `caps: [.Clock, .Scheduler, .Stdio]`) implements the Agent Client Protocol (ACP) over plain-value JSON-RPC 2.0 with durable sessions. `bloody.identity` (`packages/identity`, `caps: [.Clock, .Scheduler, .Stdio]`) adds pure-Blood SHA-256 and HMAC-SHA256 helpers, signed identity claims, and a `bloody.serve.Auth` layer. Both packages depend only on `bloody` and `bloody.serve` and open no sockets.

## ACP (`bloody.acp`)

### Core types

```blood
pub const PROTOCOL_VERSION: u64 = 1

@derive(Eq, Show, std.Json)
pub struct AgentMeta {
    pub name: str,
    pub version: str,
}

@derive(Copy, Eq, Show, std.Json)
pub enum StopReason {
    EndTurn,
    Waiting,
    Cancelled,
    MaxTurns,
}

@derive(Eq, Show, std.Json)
pub struct Session {
    pub id: str,
    pub cwd: str = "",
    pub active: bool = true,
    pub turns: u64 = 0,
}

@derive(Eq, Show, std.Json)
pub struct PromptReply {
    pub session_id: str,
    pub stop_reason: StopReason,
    pub output: str,
    pub ask: Option<str> = .None,
}
```

### Server: `handle_acp`

```blood
pub fn handle_acp(
    req: bloody.serve.Request,
    meta: AgentMeta,
    on_prompt: (str, str) -> Result<str, bloody.Error>,
) -> bloody.serve.Response needs { bloody.Storage }
```

`handle_acp` serves `POST /acp` (returning `404` for any other method or path) and persists session snapshots in `bloody.Storage` under `"@acp/<id>"`.

| Method | Params | Behavior |
| --- | --- | --- |
| `initialize` | none | Returns `{ protocolVersion: 1, agentInfo: { name, version } }` |
| `session/new` | `{ "sessionId": "<non-empty>", "cwd": "..." }` (`cwd` optional) | Saves `Session { active: true, turns: 0 }` and returns `{ sessionId, active: true }` |
| `session/prompt` | `{ "sessionId": "<non-empty>", "text": "..." }` | Loads latest session (`-32602` if missing); returns `stop_reason: .Cancelled` without invoking `on_prompt` if inactive; otherwise runs `on_prompt(session_id, text)`, increments `turns`, saves the updated session, and returns `PromptReply` |
| `session/cancel` | `{ "sessionId": "<non-empty>" }` | Saves the session with `active: false` and returns `{ cancelled: true }` |

`on_prompt` outcomes map to `PromptReply` as follows:

| `on_prompt` return | `StopReason` | Fields |
| --- | --- | --- |
| `.Ok(output)` | `.EndTurn` | `output` |
| `.Err(bloody.Error.Waiting { ask, .. })` | `.Waiting` | `output: ""`, `ask: .Some(ask)` |
| `.Err(bloody.Error.TooManyMoves { graph })` | `.MaxTurns` | `output: "too many moves in graph: $graph"` |
| `.Err(err)` | `.EndTurn` | `output: "$err"` |

Malformed JSON, invalid requests, unknown methods, missing or invalid parameters, and storage errors return standard JSON-RPC 2.0 error codes (`-32700`, `-32600`, `-32601`, `-32602`, `-32603`).

### Client: `AcpTransport` and `AcpClient`

```blood
pub shareable service AcpTransport {
    fn send(json_rpc: str) -> str
}

@derive(Copy, Eq, Show)
pub struct AcpClient {}

pub fn AcpClient.new_session(id: str, cwd: str) -> Result<str, str>
    needs { AcpTransport }

pub fn AcpClient.prompt(session_id: str, text: str) -> Result<PromptReply, str>
    needs { AcpTransport }

pub fn AcpClient.cancel(session_id: str) -> Result<bool, str>
    needs { AcpTransport }
```

Implement `AcpTransport` over your HTTP client or an in-memory adapter calling `handle_acp`. Each client method returns `.Err(message)` when the response contains a JSON-RPC `error` object, omits `result`, or fails JSON decoding.

## Agent Identity (`bloody.identity`)

`bloody.identity` issues and verifies time-bounded, nonce-bearing agent identity claims without external dependencies or capabilities.

### Core types and services

```blood
@derive(Eq, Show, std.Json)
pub struct AgentIdentity {
    pub id: str
    pub issuer: str
    pub roles: Vec<str> = []
}

@derive(Eq, Show, std.Json)
pub struct SignedClaim {
    pub agent_id: str
    pub issuer: str
    pub roles: Vec<str> = []
    pub issued_at_ms: u64
    pub expires_at_ms: u64
    pub nonce: str
    pub signature: str
}

@derive(Eq, Show)
pub enum IdentityError {
    InvalidSignature,
    Expired { now_ms: u64, expires_at_ms: u64 },
    Malformed { why: str },
}

pub shareable service Signer {
    fn sign(payload: str) -> str
}

pub shareable service Verifier {
    fn verify(payload: str, signature: str) -> bool
}
```

### Pure-Blood hashing and HMAC (`HmacIdentity`)

`bloody.identity` includes RFC 6234 SHA-256, RFC 2104 HMAC-SHA256, and constant-time comparison helpers:

```blood
pub fn sha256_hex(data: [u8]) -> str
pub fn hmac_sha256_hex(key: [u8], data: [u8]) -> str
pub fn constant_time_eq(a: str, b: str) -> bool
```

`constant_time_eq` returns `false` when lengths differ and otherwise XOR-accumulates every byte without short-circuiting.

`HmacIdentity(secret: str)` provides both `Signer` and `Verifier` using `hmac_sha256_hex` and `constant_time_eq`:

```blood
pub layer HmacIdentity(secret: str): Signer, Verifier
```

> Use `HmacIdentity` for symmetric, internal service-to-service identity. When asymmetric keys or audited cryptographic primitives are required, implement `Signer` and `Verifier` with a vetted host library.

### Issuing, verifying, and HTTP auth (`SignedAgentAuth`)

```blood
pub fn issue_claim(
    identity: AgentIdentity,
    issued_at_ms: u64,
    ttl_ms: u64,
    nonce: str,
) -> SignedClaim needs { Signer }

pub fn verify_claim(
    claim: SignedClaim,
    now_ms: u64,
) -> AgentIdentity needs { Verifier } fails { IdentityError }

pub layer SignedAgentAuth(now_ms: u64): bloody.serve.Auth needs { Verifier }
```

- `issue_claim` computes `expires_at_ms` (saturating at `u64` max) and signs the deterministic JSON encoding of `agent_id`, `issuer`, `roles`, `issued_at_ms`, `expires_at_ms`, and `nonce`.
- `verify_claim` rejects empty `agent_id`, `issuer`, `nonce`, or `signature`, and rejects `expires_at_ms < issued_at_ms` (`IdentityError.Malformed`). It then checks the signature (`IdentityError.InvalidSignature`) and fails with `IdentityError.Expired` when `now_ms >= claim.expires_at_ms`.
- `SignedAgentAuth(now_ms)` reads a JSON-encoded `SignedClaim` from the `X-Agent-Claim` request header, fails with `bloody.serve.AuthError.Missing` when absent or `AuthError.Invalid` on malformed/invalid/expired claims, and returns `bloody.serve.Principal { id: identity.id, roles: identity.roles }` for use with `dispatch_authed` and `dispatch_policy`.

```blood
provide {
    bloody.identity.HmacIdentity(secret),
    bloody.identity.SignedAgentAuth(now_ms),
} {
    let claim = bloody.identity.issue_claim(
        bloody.identity.AgentIdentity {
            id: "planner-1",
            issuer: "control-plane",
            roles: ["operator"],
        },
        now_ms,
        60_000,
        "nonce-1",
    )
    let _encoded = std.json.encode(claim)
    let resp = bloody.serve.dispatch_authed(req, on_run)
}
```

## Next steps

- [HTTP and SSE](http-and-sse.md) — `Auth`, `dispatch_authed`, and RBAC `Policy` / `dispatch_policy`
- [A2A](a2a.md) — Agent-to-Agent discovery and JSON-RPC task exchange
- [MCP](mcp.md) — Tool discovery and calls over JSON-RPC 2.0
