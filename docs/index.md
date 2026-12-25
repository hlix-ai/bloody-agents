# bloody-agents

Durable agents, workflows, and graphs written natively for [Blood](https://github.com/anomalyco/blood). The same application code runs in a native Blood binary and on Cloudflare Workers, Vercel, Netlify, and Deno edge runtimes.

Every model response, tool result, signal, graph transition, and human decision is appended to a run log before the next step begins. To resume a paused or interrupted run, call the same function again with the same ID: finished steps replay their saved values, and execution picks up at the first unsaved step.

## Why "bloody agents"?

The name carries two meanings, and both are entirely intentional.

First, it is built natively in Anomaly's **Blood** programming language — no Python shim wrapped around a JavaScript runtime, no YAML orchestrator bolted onto a queue, and no duct tape holding your control flow together. Capabilities, errors, linearity, and exhaustive matching come straight from the compiler.

Second, it nods to the quietly exasperated British mutter every engineer eventually lets out at half past five on a Friday: *"these bloody agents!"* — right when an agent enters a creative infinite tool loop, double-charges a customer's card after a container restart, conveniently forgets which human approved the refund, or submits a pull request with the unshakeable confidence of someone who has never met a compiler. `bloody-agents` is an attempt to keep them civilised:

- **Append-only run logs** so crashes replay cleanly and approvals survive restarts with zero idle threads.
- **Explicit `needs` and `caps`** so you know exactly which powers a package can reach before a single prompt runs.
- **Exhaustive `match` over tool and graph enums** so forgetting to handle a tool variant or state is a compile error, not a production surprise.
- **`max_steps`, `max_moves`, `Budget`, and `bloody.verified`** so runaway loops stop on schedule and generated code must pass `check`, `lint`, and `test` before anything trusts it.

Think of it as good manners, enforced by the type checker.

## Architecture at a glance

Dependencies point strictly downward. `bloody`, `bloody.serve`, `bloody.sql`, `bloody.otel`, `bloody.search`, `bloody.mcp`, `bloody.a2a`, `bloody.channels`, `bloody.voice`, `bloody.browser`, `bloody.computer`, `bloody.acp`, `bloody.identity`, and `bloody.studio` declare `caps: [.Clock, .Scheduler, .Stdio]`, passed through from `bloody`.

```text
   native Blood program              edge hosts (Workers / Vercel / Netlify / Deno)
        │                                 │
        │                          bloody.workers            host bridge: fetch,
        │                          + bloody.workers.wasm     Durable Objects / D1, clock
        ▼                                 ▼
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  bloody.serve     HTTP/JSON, SSE, watch, Auth  │  bloody.mcp    JSON-RPC  │
 │  bloody.studio    local Run Inspector UI/JSON  │  client-ts     ESM SDK   │
 ├───────────────────────────────────────────────────────────────────────────┤
 │  bloody.agents    agents, tools, memory, layers, guards, Skill, Goal, eval│ ──▶ Type O (`ai`)
 │  bloody.search    Vectors, Embedder, RAG, Recall                          │
 ├───────────────────────────────────────────────────────────────────────────┤
 │  bloody           run, step, sleep, Schedule, watch, graph, Storage,      │  no deps,
 │                   Telemetry                                               │  caps: .Clock .Scheduler .Stdio
 └───────────────────────────────────────────────────────────────────────────┘
        ▲                  ▲                ▲                  ▲
   bloody.file        bloody.sql      Durable Objects     bloody.otel
   (.Fs plug-in)    (Postgres / D1)    / d1.mjs host     (OTLP exporter)
```

| Package | Folder | Responsibility | Capabilities |
| --- | --- | --- | --- |
| `bloody` | `packages/core` | `Run`, `run`, `step`, `retry`, `step_with`, `wait_for`, `answer`, `send`, `receive`, `child`, `spawn_id`, `each`, `all`, `fork`, `sleep_until`, `sleep_until_at`, `Schedule`, `watch`, `graph`, `Storage`, `Telemetry` | `.Clock .Scheduler .Stdio` |
| `bloody.agents` | `packages/agents` | `Agent`, `Reply`, `ask`, `generate`, `stream`, `generate_parallel`, `generate_object`, `generate_in`, `stream_in`, `Thread` (`user_from`, `parse_speaker`, `shorten`), `Window`, `Notes`, `Redact`, `Budget`, `Cached`, `Observe`, `Fallback`, `Guard`, `Skill`, `Goal`, `Score`, `Cases`, `compare` | Type O (`ai`) |
| `bloody.serve` | `packages/serve` | Plain-value `Request`, `Response`, `match_path`, `SseEvent`, `dispatch`, `dispatch_stream`, `GET /runs/:id/watch`, `Sleeping` → `202`, `Auth`, `dispatch_authed` | `.Clock .Scheduler .Stdio` |
| `bloody.file` | `packages/file` | Single-node filesystem `bloody.Storage` plug-in with hex-encoded IDs and lock recovery | `.Clock .Fs .Scheduler .Stdio` |
| `bloody.sql` | `packages/sql` | Parameterized PostgreSQL and Cloudflare D1 `bloody.Storage` plug-ins (`SqlDriver`, `POSTGRES_SCHEMA`, `D1_SCHEMA`, `InMemorySqlDriver`) | `.Clock .Scheduler .Stdio` |
| `bloody.verified` | `packages/verified` | Compiler, linter, and test gate (`verify`, `verify_default`, `Program`) returning unforgeable `Verified` values (`caps: []`) | `.Clock .Env .Fs .Process .Random` |
| `bloody.sandbox` | `packages/sandbox` | Execution `Sandbox` service (`DenyAll`, `Memory`) and workspace-jailed file tools (`resolve_scoped`, `read_scoped`, `write_scoped`, `list_scoped`) | `.Clock .Fs .Scheduler .Stdio` |
| `bloody.otel` | `packages/otel` | OpenTelemetry spans (`OtelSpan`), `SpanExporter`, `OtelMemory`, `OtelTelemetry`, and `encode_otlp_json` | `.Clock .Scheduler .Stdio` |
| `bloody.search` | `packages/search` | Vector store (`Vectors`), `Embedder` (`Hash`), RAG (`split`, `index_document`, `query`, `rerank`), and semantic `Recall` | `.Clock .Scheduler .Stdio` |
| `bloody.mcp` | `packages/mcp` | Plain-value MCP JSON-RPC 2.0 server (`handle_rpc`, `handle_http`) and client (`McpTransport`, `McpClient`) | `.Clock .Scheduler .Stdio` |
| `bloody.a2a` | `packages/a2a` | Plain-value Agent-to-Agent discovery (`AgentCard`, `AgentSkill`), JSON-RPC 2.0 handler (`handle_a2a`), and client (`A2aTransport`, `A2aClient`) | `.Clock .Scheduler .Stdio` |
| `bloody.channels` | `packages/channels` | Plain-value Slack, Discord, and Telegram webhook parsers and reply handlers (`parse_*`, `handle_*`) | `.Clock .Scheduler .Stdio` |
| `bloody.voice` | `packages/voice` | `Voice` speech-to-text and text-to-speech service (`Voice.Fake`, `listen_step`, `speak_step`) | `.Clock .Scheduler .Stdio` |
| `bloody.browser` | `packages/browser` | `Browser` web automation service (`Browser.Memory`, SSRF/allowlist `Browser.Restrict`, `step`) | `.Clock .Scheduler .Stdio` |
| `bloody.computer` | `packages/computer` | GUI `Computer` service (`Computer.Memory`, `Computer.Bounded`, `step`, `approved_step`) | `.Clock .Scheduler .Stdio` |
| `bloody.acp` | `packages/acp` | Plain-value ACP JSON-RPC 2.0 server (`handle_acp`), durable sessions, and `AcpClient` | `.Clock .Scheduler .Stdio` |
| `bloody.identity` | `packages/identity` | `SignedClaim`, SHA-256 / HMAC-SHA256, `HmacIdentity`, and `SignedAgentAuth` | `.Clock .Scheduler .Stdio` |
| `bloody.studio` | `packages/studio` | Local Run Inspector HTML UI and JSON API (`handle_studio`) | `.Clock .Scheduler .Stdio` |
| `bloody.workers` | `packages/workers` | JSPI edge host bridge, `RunDurableObject`, `d1.mjs`, and `deployers/{vercel,netlify,deno}.mjs` | None in Blood (JS host) |
| `bloody.workers.wasm` | `packages/workers/wasm` | Standalone Wasm `cdylib` (`93,917` bytes gzipped, 6 imports, `1,114,112` bytes linear memory) | Host JSPI bridge |
| `bloody.testkit` | `packages/testkit` | Shared `Storage` conformance suite and `DieAfter` crash-injection layer | `.Clock .Scheduler .Stdio` |
| `@bloody-agents/client` | `packages/client-ts` | Zero-dependency TypeScript/ESM client SDK with SSE streaming and `Last-Event-ID` reconnect | Node 18+ / browser `fetch` |

## Documentation index

### Getting Started
- [Installation](getting-started/installation.md) — Blood `0.0.23+` toolchain, workspace checks, and test layout (`<package>/tests/*_tests.blood`)
- [Quickstart](getting-started/quickstart.md) — Run offline examples (including `research-assistant`) and build your first durable agent

### Core Concepts
- [Runs and Logs](core-concepts/runs-and-logs.md) — Append-only logs, `linear struct Run`, replay semantics, idempotency keys, and `v` format compatibility
- [Capabilities and Layers](core-concepts/capabilities-and-layers.md) — `caps`, `grants`, `needs`, `provide`, `layer`, and testing with fakes

### Agents
- [Agents Overview](agents/overview.md) — `Agent`, `Reply`, `ask`, `generate`, `stream`, `generate_parallel`, and `generate_object`
- [Tools and Approvals](agents/tools-and-approvals.md) — `@derive(std.Json, ai.Toolset)` enums, exhaustive `match`, and human sign-off via `wait_for`
- [Guardrails and Layers](agents/guardrails-and-layers.md) — `Redact`, `Budget`, `Cached`, `Observe`, `Fallback`, and `Guard` (`Injection`, `Private`, `Moderate`)
- [Skills and Goals](agents/skills-and-goals.md) — `Skill` (`Skill.select`, `Agent.with_skills`) and `Goal` (`Agent.pursue`)
- [Voice, Browser, and Computer Use](agents/voice-browser-computer.md) — `bloody.voice`, `bloody.browser` (`Browser.Restrict`), and `bloody.computer` (`Computer.Bounded`, `approved_step`)

### Workflows
- [Workflows Overview](workflows/overview.md) — Plain Blood control flow, `step`, `retry`, `step_with`, `child`, `spawn_id`, `each`, `all`, and `fork`
- [Graphs](workflows/graphs.md) — Explicit state machines with `Run.graph`, `max_moves`, and `verify.Statechart`
- [Scheduling and Signals](workflows/scheduling-and-signals.md) — Durable signals (`send` / `receive`), `sleep_until`, `sleep_until_at`, and `Schedule`

### Memory
- [Threads and Notes](memory/threads-and-notes.md) — `Thread` (`user_from`, `parse_speaker`, `shorten`), `Window`, `Notes`, `generate_in`, and `stream_in`
- [Search and RAG](memory/search-and-rag.md) — `bloody.search` (`Vectors`, `Embedder`, `split`, `index_document`, `query`, `rerank`, `Recall`)

### Storage
- [Storage Overview](storage/overview.md) — The `bloody.Storage` contract, single-writer proof (`verify.Model`), and `bloody.testkit`
- [Storage Backends](storage/backends.md) — `Storage.Memory`, `bloody.file.Files`, `bloody.sql` (`PostgresStorage`, `D1Storage`), Durable Objects, and custom plug-ins

### Verified Code
- [Verified Code Overview](verified-code/overview.md) — `bloody.verified`, `Program`, unforgeable `Verified` values, `caps: []` sandboxing, and `bloody.sandbox`

### Serving and Deployment
- [HTTP and SSE](serving-and-deployment/http-and-sse.md) — `bloody.serve.dispatch`, `dispatch_stream`, `GET /runs/:id/watch`, `SseEvent`, `Auth`, `dispatch_authed`, and `Policy` / `dispatch_policy`
- [MCP](serving-and-deployment/mcp.md) — `bloody.mcp` JSON-RPC 2.0 server (`handle_rpc`, `handle_http`) and client (`McpTransport`, `McpClient`)
- [A2A](serving-and-deployment/a2a.md) — `bloody.a2a` Agent-to-Agent discovery (`AgentCard`), task server (`handle_a2a`), and client (`A2aClient`)
- [ACP and Agent Identity](serving-and-deployment/acp-and-identity.md) — `bloody.acp` JSON-RPC 2.0 sessions (`handle_acp`, `AcpClient`) and `bloody.identity` (`SignedClaim`, `HmacIdentity`, `SignedAgentAuth`)
- [Channels](serving-and-deployment/channels.md) — `bloody.channels` Slack, Discord, and Telegram webhook parsers and handlers
- [Cloudflare and Edge](serving-and-deployment/cloudflare-and-edge.md) — `bloody.workers`, JSPI Wasm builds, `runtime.mjs`, `RunDurableObject` alarms & Cron triggers, `d1.mjs`, and Vercel/Netlify/Deno deployers
- [TypeScript Client](serving-and-deployment/typescript-client.md) — `@bloody-agents/client` for Node.js 18+ and browsers

### Quality and Observability
- [Evals and Scorers](quality-and-observability/evals-and-scorers.md) — `Score` deterministic checks, `Score.judge`, `Cases`, and `compare`
- [Telemetry and OpenTelemetry](quality-and-observability/telemetry-and-otel.md) — `bloody.Telemetry`, `Telemetry.Trace`, `Observe`, and `bloody.otel` (`OtelTelemetry`, `encode_otlp_json`)
- [Studio](quality-and-observability/studio.md) — `bloody.studio` (`handle_studio`) local run inspector UI and JSON API

### Feature Comparison & Roadmap
- [Feature Matrix](features.md) — Side-by-side comparison with Mastra and version status (`0.1` / `0.2` / `0.3`)

## Security note

Blood is pre-alpha software, and its native TLS implementation has not been audited. On Cloudflare Workers and other edge hosts, outbound HTTPS terminates TLS through the platform `fetch` runtime. Report vulnerabilities privately via the repository's Security tab.
