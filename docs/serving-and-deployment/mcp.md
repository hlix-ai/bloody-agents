# MCP

`bloody.mcp` (`packages/mcp`, `caps: [.Clock, .Scheduler, .Stdio]`) implements a plain-value Model Context Protocol (MCP) JSON-RPC 2.0 server, HTTP adapter, and client transport contract. It depends only on `bloody` and `bloody.serve` and opens no sockets itself.

## Core types

```blood
pub const PROTOCOL_VERSION: str = "2024-11-05"

@derive(Eq, Show, std.Json)
pub struct ServerInfo {
    pub name: str,
    pub version: str,
}

@derive(Eq, Show, std.Json)
pub struct ToolDef {
    pub name: str,
    pub description: str,
    pub input_schema: str = r#"{"type":"object"}"#,
}

@derive(Eq, Show, std.Json)
pub struct ToolContent {
    pub kind: str = "text",
    pub text: str,
}

@derive(Eq, Show, std.Json)
pub struct ToolCallResult {
    pub content: Vec<ToolContent>,
    pub is_error: bool = false,
}
```

Construct tool outcomes with `ToolCallResult.text(text: str)` or `ToolCallResult.error(message: str)`.

## Server: `handle_rpc` and `handle_http`

```blood
pub fn handle_rpc(
    body: str,
    info: ServerInfo,
    tools: [ToolDef],
    on_call: (str, str) -> Result<ToolCallResult, str>,
) -> Option<str>

pub fn handle_http(
    req: bloody.serve.Request,
    info: ServerInfo,
    tools: [ToolDef],
    on_call: (str, str) -> Result<ToolCallResult, str>,
) -> bloody.serve.Response
```

`handle_rpc` processes one JSON-RPC 2.0 payload:

- `initialize` — returns `protocolVersion` (`"2024-11-05"`), `capabilities.tools`, and `serverInfo`.
- `notifications/initialized` — returns `.None` (no JSON-RPC reply).
- `tools/list` — returns the supplied `tools` with parsed `inputSchema` objects (defaulting to `{"type":"object"}` if invalid JSON).
- `tools/call` — invokes `on_call(name, args_json)` and formats `content` and `isError`. Returning `.Err(msg)` produces a result with `isError: true`.
- Malformed JSON, invalid requests, missing params, and unknown methods return standard JSON-RPC error codes (`-32700`, `-32600`, `-32602`, `-32601`).

`handle_http` adapts `handle_rpc` to `POST /mcp`:

- Returns `202` with an empty body for notifications (`.None`).
- Returns `200` with `content-type: application/json` for RPC replies (`.Some(json)`).
- Returns `404` for any other method or path.

```blood
let info = bloody.mcp.ServerInfo { name: "orders-mcp", version: "0.1.0" }
let tools = [
    bloody.mcp.ToolDef {
        name: "lookup_order",
        description: "Look up an order by ID.",
        input_schema: r#"{"type":"object","properties":{"id":{"type":"integer"}},"required":["id"]}"#,
    },
]
let resp = bloody.mcp.handle_http(req, info, tools) { name, args_json =>
    match name {
        "lookup_order" => .Ok(bloody.mcp.ToolCallResult.text("found: $args_json")),
        _ => .Err("unknown tool: $name"),
    }
}
```

## Client: `McpTransport` and `McpClient`

```blood
pub shareable service McpTransport {
    fn send(json_rpc: str) -> Option<str>
}

pub fn McpClient.list_tools() -> Vec<ToolDef> needs { McpTransport }

pub fn McpClient.call_tool(name: str, args_json: str) -> Result<ToolCallResult, str>
    needs { McpTransport }
```

Implement `McpTransport` as a `layer` over your HTTP client, stdio pipe, or an in-memory test handler that calls `handle_rpc` directly:

- `McpClient.list_tools()` sends a `tools/list` request and decodes `result.tools` into `Vec<ToolDef>` (returning `[]` on transport or parse errors).
- `McpClient.call_tool(name, args_json)` validates `args_json`, sends `tools/call`, and decodes `result` into `ToolCallResult` or surfaces JSON-RPC / transport errors as `.Err(message)`.

## Next steps

- [HTTP and SSE](http-and-sse.md) — Plain-value HTTP and SSE dispatch
- [Tools and Approvals](../agents/tools-and-approvals.md) — `@derive(std.Json, ai.Toolset)` enums
- [Feature Matrix](../features.md) — Full roadmap
