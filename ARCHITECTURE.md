# Architecture

`bloody-agents` provides durable agents, workflows, graphs, serving, verification, and observability for Blood projects. The same application code runs in a native Blood program and on Cloudflare Workers, Vercel, Netlify, and Deno edge runtimes.

## Core model

**A run is an append-only log.** Every model response, tool result, signal, graph transition, sleep marker, and human answer is saved as one entry before the next step begins.

To continue a run, call the same function again with the same ID. Steps already present in the log return their saved values. Execution resumes at the first step that has not been recorded.

This gives four properties directly from the log:

- A run can wait indefinitely for human input or a future wake time with no active process or thread.
- If a process stops between steps, the next request resumes from the last saved entry.
- Workflows, graphs, and agents share the same execution and storage mechanism.
- Servers hold no in-memory run state between requests.

```blood
let receipt = bloody.run<Receipt>("refund-42") { r =>
    let order = r.step<Order>("load") { load_order(42)? }?
    if r.wait_for<bool>("approve", "Pay back ${order.cents} cents?")? {
        r.step<Receipt>("pay") { pay(order, r.key("pay"))? }?
    } else {
        Receipt.refused()
    }
}?
```

The first call fails with `bloody.Error.Waiting { name, ask }`, which callers handle explicitly through Blood's error type system. After `bloody.answer("refund-42", "approve", true)` records the answer, calling `bloody.run` again skips `load` and executes `pay`.

## Package layers

```text
   native Blood program              edge hosts (Workers / Vercel / Netlify / Deno)
        │                                 │
        │                          bloody.workers            host bridge: fetch,
        │                          + bloody.workers.wasm     Durable Objects / D1, clock
        ▼                                 ▼
 ┌───────────────────────────────────────────────────────────────────────────┐
 │  bloody.serve     HTTP/JSON, SSE, watch, Auth, Policy │ bloody.mcp  RPC   │
 │  bloody.a2a       A2A discovery/RPC │ bloody.channels │ bloody.studio     │
 ├───────────────────────────────────────────────────────────────────────────┤
 │  bloody.agents    agents, tools, memory, layers, guards, eval, Feedback   │ ──▶ Type O (`ai`)
 │  bloody.search    Vectors, Embedder, RAG, Recall, KnowledgeBase           │
 ├───────────────────────────────────────────────────────────────────────────┤
 │  bloody           run, step, sleep, Schedule, WorkflowSpec, watch, graph, │  no deps,
 │                   Storage, Telemetry                                      │  caps: .Clock .Scheduler .Stdio
 └───────────────────────────────────────────────────────────────────────────┘
        ▲                  ▲                ▲                  ▲
   bloody.file        bloody.sql      Durable Objects     bloody.otel
   (.Fs plug-in)    (Postgres / D1)    / d1.mjs host     (OTLP exporter)

   Sidecars: bloody.verified (code gate)  ·  bloody.sandbox (workspace jail)
             bloody.testkit (conformance + DieAfter)
```

| Package | Folder | Contents | Capabilities |
| --- | --- | --- | --- |
| `bloody` | `packages/core` | `Run`, `run`, `step`, `retry`, `step_with` (`StepOptions`), `wait_for`, `answer`, `send`, `receive`, `child`, `spawn_id`, `each`, `all`, `fork`, `sleep_until`, `sleep_until_at`, `Schedule`, `WorkflowSpec`, `StepSpec`, `BlueprintError`, `watch`, `key`, `saved`, `save`, `graph`, `Storage`, `Telemetry` | `.Clock .Scheduler .Stdio` |
| `bloody.agents` | `packages/agents` | `Agent`, `Reply`, `ask`, `generate`, `stream`, `generate_parallel`, `generate_object`, `generate_in`, `stream_in`, `Thread` (`user_from`, `parse_speaker`, `shorten`), `Window`, `Notes`, `Redact`, `Budget`, `Cached`, `Observe`, `Fallback`, `Guard` (`Injection`, `Private`, `Moderate`), `Skill`, `Goal` (`pursue`), `Score`, `Cases`, `compare`, `Feedback`, `Rating`, `FeedbackSummary` | Type O (`ai`) |
| `bloody.serve` | `packages/serve` | `Method`, `Header`, `Request`, `Response`, `match_path`, `SseEvent`, `sse_chunk`, `sse_json`, `Response.sse`, `RunReply`, `AnswerInput`, `answer_raw`, `dispatch`, `dispatch_stream`, `GET /runs/:id/watch`, `Auth` (`AllowAll`, `Bearer`), `dispatch_authed`, `Policy`, `PolicyRule`, `dispatch_policy` | `.Clock .Scheduler .Stdio` |
| `bloody.file` | `packages/file` | `Files`, `unlock` ([README](packages/file/README.md)) | `.Clock .Fs .Scheduler .Stdio` |
| `bloody.sql` | `packages/sql` | `SqlDriver`, `POSTGRES_SCHEMA`, `D1_SCHEMA`, `PostgresStorage`, `D1Storage`, `InMemorySqlDriver` | `.Clock .Scheduler .Stdio` |
| `bloody.verified` | `packages/verified` | `File`, `Verified`, `Refused`, `verify`, `verify_default`, `Program` | `.Clock .Env .Fs .Process .Random` |
| `bloody.sandbox` | `packages/sandbox` | `Sandbox` (`DenyAll`, `Memory`), `resolve_scoped`, `read_scoped`, `write_scoped`, `list_scoped` | `.Clock .Fs .Scheduler .Stdio` |
| `bloody.otel` | `packages/otel` | `OtelSpan`, `SpanExporter`, `OtelRead`, `OtelMemory`, `OtelTelemetry`, `encode_otlp_json` | `.Clock .Scheduler .Stdio` |
| `bloody.search` | `packages/search` | `Vectors` (`Memory`), `Embedder` (`Hash`), `split`, `index_document`, `query`, `rerank`, `Recall`, `KnowledgeBase` | `.Clock .Scheduler .Stdio` |
| `bloody.mcp` | `packages/mcp` | `handle_rpc`, `handle_http`, `McpTransport`, `McpClient` | `.Clock .Scheduler .Stdio` |
| `bloody.a2a` | `packages/a2a` | `AgentSkill`, `AgentCard`, `TaskState`, `A2aTask`, `handle_a2a`, `A2aTransport`, `A2aClient` | `.Clock .Scheduler .Stdio` |
| `bloody.channels` | `packages/channels` | `ChannelKind`, `IncomingMessage`, `OutgoingReply`, `SlackEvent`, `DiscordEvent`, `parse_slack`, `parse_discord`, `parse_telegram`, `handle_slack`, `handle_discord`, `handle_telegram` | `.Clock .Scheduler .Stdio` |
| `bloody.voice` | `packages/voice` | `AudioFormat`, `AudioClip`, `Transcript`, `SpeechOptions`, `VoiceError`, `Voice`, `Voice.Stats`, `Voice.Fake`, `listen_step`, `speak_step` | `.Clock .Scheduler .Stdio` |
| `bloody.browser` | `packages/browser` | `BrowserAction`, `PageState`, `ActionResult`, `BrowserError`, `Browser`, `Browser.Stats`, `Browser.Memory`, `Browser.Restrict`, `step` | `.Clock .Scheduler .Stdio` |
| `bloody.computer` | `packages/computer` | `MouseButton`, `DisplaySize`, `GuiAction`, `GuiResult`, `ComputerError`, `Computer`, `Computer.Log`, `Computer.Memory`, `Computer.Bounded`, `step`, `approved_step` | `.Clock .Scheduler .Stdio` |
| `bloody.acp` | `packages/acp` | `PROTOCOL_VERSION`, `AgentMeta`, `StopReason`, `Session`, `PromptReply`, `AcpTransport`, `AcpClient`, `handle_acp` | `.Clock .Scheduler .Stdio` |
| `bloody.identity` | `packages/identity` | `AgentIdentity`, `SignedClaim`, `IdentityError`, `Signer`, `Verifier`, `HmacIdentity`, `issue_claim`, `verify_claim`, `SignedAgentAuth`, `constant_time_eq`, `sha256_hex`, `hmac_sha256_hex` | `.Clock .Scheduler .Stdio` |
| `bloody.studio` | `packages/studio` | `handle_studio` local Run Inspector HTML UI and JSON API | `.Clock .Scheduler .Stdio` |
| `bloody.workers` | `packages/workers` | `Bridge`, `WorkerStorage`, `WorkerModels`, `worker.mjs`, `runtime.mjs`, `RunDurableObject`, `d1.mjs`, `deployers/{vercel,netlify,deno}.mjs`, `wrangler.jsonc`, `config.capnp` ([README](packages/workers/README.md)) | None in Blood (JS host) |
| `bloody.workers.wasm` | `packages/workers/wasm` | Standalone Wasm `cdylib` binding `Bridge` to `JsBridge` imports and exporting `bloody_probe`, `bloody_dispatch` | Host JSPI bridge |
| `bloody.testkit` | `packages/testkit` | `storage()`, `DieAfter` | `.Clock .Scheduler .Stdio` |
| `@bloody-agents/client` | `packages/client-ts` | Zero-dependency ESM TypeScript SDK with SSE streaming and `Last-Event-ID` reconnect | Node 18+ / browser `fetch` |

Dependencies point downward. `bloody` has no dependency on models, files, HTTP, or Cloudflare. Projects that only need durable workflows depend on `bloody` and grant it only `[.Clock, .Scheduler, .Stdio]`, which `step_with`, `sleep_until`, `all` and `Telemetry.Console` use; it still cannot reach files or the network.

## Agents

An `Agent` is plain data (`name`, `instructions`, `max_steps`, optional `max_tokens`, `effort`, and `web_search`). Tools are variants of a single enum deriving `std.Json` and `ai.Toolset`; each variant's fields define its schema and its `///` comment is passed to the model.

```blood
@derive(std.Json, ai.Toolset)
enum Tool {
    /// Look up an order.
    Order { id: u64 },
    /// Pay money back.
    Refund { id: u64, cents: u64 },
}

let support = bloody.agents.Agent { name: "support", instructions: "You help customers." }
let said = bloody.run<str>("chat-7") { r =>
    support.generate<Tool>(r, model, question) { move tool =>
        match tool {
            .Order { id } => ai.Output { text: describe(id)? },
            .Refund { id, cents } => {
                if r.wait_for<bool>("refund-$id", "Pay back $cents cents?")? {
                    refund(id, cents)?
                } else {
                    ai.Output { text: "refused", failed: true }
                }
            },
        }
    }?
}?
```

Omitting a tool variant is a compile error. Approval requires no separate hook: call `r.wait_for<bool>` inside the tool arm.

`bloody.agents` also provides:

- `ask`, `generate`, `stream`, `generate_parallel`, and `generate_object`
- `generate_in` and `stream_in` for running against a durable `Thread`
- `Thread.user_from`, `parse_speaker`, and `Thread.shorten` for multi-user attribution and older-message summarization
- `Window` for bounding message history without leaving orphaned `.Tools` messages
- `Notes` for append-only key-value notes under `@notes/<id>`
- Model middleware layers: `Redact`, `Budget`, `Cached`, `Observe`, `Fallback`
- Guardrail layers: `Guard.Injection`, `Guard.Private`, `Guard.Moderate`
- `Skill` (`Skill.select`, `Agent.with_skills`) for on-demand instruction injection
- `Goal` (`Agent.pursue`) for evaluator-driven iteration loops
- Evaluation utilities: `Score` (`exact`, `contains`, `contains_all`, `length`, `json_valid`, `average`, `judge`), `Cases`, `compare`, and durable `Feedback` (`Rating`, `FeedbackSummary`)

## Workflows, scheduling, signals, and graphs

Workflows are ordinary Blood control flow inside `bloody.run`: `if` and `match` branch, `loop` repeats, and `return` exits early.

- `r.step` executes work once and saves its result.
- `r.retry` and `r.step_with` (taking `StepOptions { tries, timeout_ms }`) return `Result<T, E>` and save only the first `.Ok` value.
- `r.sleep_until` and `r.sleep_until_at` pause a run with `bloody.Error.Sleeping { name, until_ms }` until the target timestamp passes.
- `Schedule` defines interval and cron cadences (`every_ms`, `parse_cron`, `next_run_ms`, `is_due`, `run_id`).
- `r.child` prefixes nested step names with `name/`; `r.spawn_id` records a durable detached child run identifier.
- `r.each` runs one saved step per item (`"$name/$i"`).
- `r.all` runs missing indices concurrently via `std.tasks.par_map` and saves results in order.
- `bloody.send` and `r.receive` store and read durable signals at `@signal/$channel/$seq`.
- `bloody.watch` reads log records from an offset for resumable streaming and inspection.
- `bloody.fork` copies log entries from an existing run prior to a named step into a new run.
- `WorkflowSpec` decodes, validates, and executes declarative JSON workflow blueprints (`Task`, `Wait`, `Sleep`, `Branch`).

Use `r.graph` when explicit state transitions matter or when a flow can loop back to an earlier node. Every move is saved as a step, and `max_moves` stops non-terminating graphs with `Error.TooManyMoves`:

```blood
r.graph<Refund>("refund", .Check { cents }, 10) { node =>
    match node {
        .Check { cents } => if cents < 1000 { .Some(.Paid { cents }) } else { .Some(.Ask { cents }) },
        .Ask { cents } => if r.wait_for<bool>("ok", "Pay $cents?")? { .Some(.Paid { cents }) } else { .Some(.Refused) },
        .Paid { .. } | .Refused => .None,
    }
}?
```

With `@derive(verify.Statechart)` on the node enum, Blood's `verify` package can render the graph as a Mermaid diagram.

## HTTP serving, MCP, Studio, and TypeScript client

`bloody.serve` represents HTTP requests, responses, and SSE events as plain values with no socket dependency:

- `Method`, `Header`, `Request`, `Response`, `match_path`
- `SseEvent`, `sse_chunk`, `sse_json`, `Response.sse`
- `RunReply`, `AnswerInput`, `answer_raw`
- `dispatch` for `GET /health`, `GET /runs/:id/watch`, `POST /runs/:id`, and `POST /runs/:id/answer` (`Waiting` and `Sleeping` both return `202`)
- `dispatch_stream` for `POST /runs/:id/stream` (and `POST /runs/:id`)
- `Auth`, `Auth.AllowAll`, `Auth.Bearer`, `dispatch_authed`, and RBAC `Policy` (`PolicyRule`, `dispatch_policy`) for identity and role checks

`dispatch` expects `on_run: (str, str) -> Result<str, bloody.Error>` because Blood closure types cannot list concrete `fails` sets.

Companion packages extend the serving layer without adding capabilities to `bloody.serve`:

- **`bloody.mcp`** provides plain-value MCP JSON-RPC 2.0 server handlers (`handle_rpc`, `handle_http`) and client calls (`McpTransport`, `McpClient`).
- **`bloody.a2a`** provides Agent-to-Agent discovery (`GET /.well-known/agent.json`), JSON-RPC 2.0 task exchange (`POST /a2a`), and `A2aClient` over `A2aTransport`.
- **`bloody.channels`** provides plain-value Slack, Discord, and Telegram webhook parsers and reply handlers with deterministic run IDs.
- **`bloody.studio`** serves a self-contained local Run Inspector HTML UI and JSON API via `handle_studio`.
- **`@bloody-agents/client`** (`packages/client-ts`) is a zero-dependency ESM TypeScript SDK supporting HTTP run dispatch, answers, SSE streaming, and `Last-Event-ID` reconnects against `GET /runs/:id/watch`.

## Plug-ins and middleware layers

Plug-ins are Blood `layer` implementations wired with `provide`. The compiler rejects programs that omit a required service.

| Concern | Service | Built-in layers |
| --- | --- | --- |
| Run storage | `bloody.Storage` | `Storage.Memory`, `bloody.file.Files`, `bloody.sql.PostgresStorage`, `bloody.sql.D1Storage`, Durable Objects (`bloody.workers`) |
| SQL transport | `bloody.sql.SqlDriver` | `InMemorySqlDriver` (bring your own Postgres/D1 driver) |
| Models | `ai.Models` | Type O providers (`ai.Live`, `ai.Fake`, `ai.Retry`), plus `Redact`, `Budget`, `Cached`, `Observe`, `Fallback`, `Guard.Injection`, `Guard.Private`, `Guard.Moderate` |
| Observability | `bloody.Telemetry` | `Telemetry.Noop` (default), `Telemetry.Memory`, `Telemetry.Console`, `Telemetry.Trace`, `bloody.otel.OtelTelemetry` |
| Trace export | `bloody.otel.SpanExporter` | `OtelMemory` (with `encode_otlp_json` for OTLP HTTP/JSON exporters) |
| Search and RAG | `bloody.search.Vectors`, `Embedder` | `Vectors.Memory`, `Embedder.Hash` |
| Auth | `bloody.serve.Auth` | `Auth.AllowAll`, `Auth.Bearer` |
| Sandbox | `bloody.sandbox.Sandbox` | `Sandbox.DenyAll`, `Sandbox.Memory` |
| MCP client | `bloody.mcp.McpTransport` | Custom HTTP/stdio transport layer |

```blood
pub shareable service Storage {
    /// Opens a log for writing and returns its entries. Fails `Busy` while another request has it open.
    fn open(log: str) -> Vec<str> fails { Storage.Error }
    /// Adds the entry number `at`. Fails `Conflict` if that isn't the next one.
    fn append(log: str, at: u64, entry: str) fails { Storage.Error }
    /// Lets the next request open the log.
    fn close(log: str)
}
```

Any custom storage must pass `bloody.testkit.storage()`. `bloody.sql` uses parameterized queries exclusively (`POSTGRES_SCHEMA`, `D1_SCHEMA`) and never interpolates run IDs into SQL.

## Verification and sandboxing

### Generated code gate (`bloody.verified`)

`bloody.verified.verify(blood, files)` (and `verify_default(files)`, which reads `BLOOD_UNDER_TEST` or falls back to `blood` on `PATH`) writes the submitted `.blood` files into a temporary package with `caps: []` and `test_caps: []`, then runs `check`, `lint`, and `test`. `Program` wraps multi-file submissions with `verify_and_describe` and `verify_default`.

- Only the gate can construct `Verified` because its fields are private.
- Files can name services in signatures, but `caps: []` prevents granting them.
- Failures return `Refused` (`BadPath`, `Check`, `Lint`, `Tests`, or `Gate`) containing compiler or test output for iterative repair.

### Workspace sandboxing (`bloody.sandbox`)

`bloody.sandbox` defines a `Sandbox` service (`Sandbox.DenyAll`, `Sandbox.Memory`) and path-jailed filesystem helpers (`resolve_scoped`, `read_scoped`, `write_scoped`, `list_scoped`) that reject traversal outside the configured workspace root.

### Formal verification and property testing (`pkg/verify`)

The test suite uses Blood's native `verify` package across core, storage, agents, search, serving, browser, sandbox, computer, and identity packages:

- **Proved (`.Proved` verdicts):**
  - `packages/core/tests/order_tests.blood` — exhaustive safety (`saved-twice`, `skipped`, `done-again-without-a-crash`) and temporal liveness (`Eventually { Done }`, `LeadsTo { Held, Free }` under weak fairness) for two concurrent requests, two steps, and up to two crashes, plus mutation checks for `NoLock`, `NoPlaceCheck`, and `NoRelease`.
  - `packages/core/tests/formal_tests.blood` — `Spec.conform` for `Storage.Memory` and the `run`/`wait_for`/`answer`/`sleep_until_at`/`fork` lifecycle, plus `Spec.linearizable` over a concurrent `PoolTasks` history on `Storage.Memory` (and rejection of a non-linearizable double-open history).
  - `packages/sql/tests/formal_tests.blood` — `Spec.conform` for `PostgresStorage` and `D1Storage` over `InMemorySqlDriver`.
  - `packages/agents/tests/formal_tests.blood` — `Spec.conform` for `Budget` (monotonic usage and hard stop at `max_tokens`).
  - `packages/search/tests/formal_tests.blood` — `Spec.conform` for `Vectors.Memory` (namespace-isolated upsert and delete).
- **Exhaustively checked & tested:**
  - `packages/file/tests/formal_tests.blood` — BFS edge-by-edge check of `bloody.file.Files` on `std.sys.MemFs` against the explored `Storage` state space (including hostile path-like IDs).
  - `packages/core/tests/formal_tests.blood` — `verify.simulate_with` + `ReachTracker` fault-injection tests (`DieAfter`, `wait_for`/`answer`, `sleep_until_at`, `fork`) and `verify.property` tests for `Schedule`, `Run.step_with`, and `WorkflowSpec.validate`.
  - `verify.property` security and invariant tests in `packages/agents`, `packages/search`, `packages/browser`, `packages/sandbox`, `packages/computer`, `packages/identity`, and `packages/serve`.

`scripts/verify.sh` runs both `blood test` and `blood test --guard` (runtime bounds, overflow, and contract checks).

### Limitations

- Model proofs cover their modeled state spaces and recorded concurrent histories; `verify.property`, `verify.simulate_with`, and `DieAfter` runs test sampled cases rather than proving every possible input.
- `requires` and `ensures` contracts are checked dynamically at runtime under `--guard` / debug builds.
- Static checks verify types, lints, contracts, and tests, not product intent.
- Blood is pre-alpha; untrusted generated code should run inside an OS or container sandbox.
- Cloudflare Workers cannot invoke the Blood compiler directly, so `bloody.verified` runs natively or via a remote build service.

## Concurrency and scaling

- **No shared memory:** each request opens one log, runs to completion, `Waiting`, or `Sleeping`, and closes the log.
- **Per-run locking:** independent runs do not contend. On Cloudflare Workers, each run maps to its own Durable Object (or parameterized lock row in D1/PostgreSQL).
- **Two-layer log guard:** `open` prevents concurrent writers (`Busy`), and `append` checks the exact sequence index (`Conflict`) so a late writer after a lock reset cannot overwrite entries.
- **Idle runs consume storage only:** waiting and sleeping runs hold no memory, timers, or open sockets.

**Limits to design around:**

- Opening a run reads its entire log. Keep individual runs scoped to one task and use `Thread` + `Window` for long conversations.
- A crash after an external side effect and before `append` causes that step to re-run. Pass `r.key(step)` (which is stable across retries) to idempotent APIs such as payment processors.

## Cloudflare Workers and edge hosts

`packages/workers` pairs a JavaScript host (`worker.mjs`, `runtime.mjs`, `RunDurableObject`, `d1.mjs`, `deployers/{vercel,netlify,deno}.mjs`, `wrangler.jsonc`, `config.capnp`) with Blood Wasm entrypoints (`packages/workers/wasm`, `Bridge`, `WorkerStorage`, `WorkerModels`, `JsBridge`, `bloody_probe`, `bloody_dispatch`).

- **Compact Wasm artifact:** the standalone `bloody.workers.wasm` `cdylib` build measures `93,917` bytes gzipped (under the 200 KB cap), with 6 imports and `1,114,112` bytes of linear memory.
- **Isolated instance per request:** requests do not share Wasm linear memory.
- **Platform TLS:** outbound HTTPS calls execute through the edge runtime's `fetch`.
- **Alarms and Cron triggers:** `RunDurableObject` supports `POST /schedule-alarm` and `alarm()` for sleeping runs (automatically scheduled on `202` `sleeping` responses), and `createWorkerApp` exports a `scheduled(controller, env, ctx)` handler for Cloudflare Cron Triggers.
- **Sequential tool execution:** Wasm runs tools sequentially; native Blood builds can use `generate_parallel` and `Run.all`.

See [packages/workers/README.md](packages/workers/README.md) for deployment configuration, D1 setup, and host bridge details.

## Invariants

| Rule | Enforcement |
| --- | --- |
| The log is the source of truth | Run tests replay with `bloody.testkit.DieAfter` after each save |
| Requests start, work, and finish | No timers or background tasks in `packages/core` |
| Single writer per run | Every storage plug-in passes `bloody.testkit.storage()` |
| No file, network, process or environment powers in core, serve, sql, otel, search, mcp, a2a, channels, voice, browser, computer, acp, identity, or studio | `caps: [.Clock, .Scheduler, .Stdio]` in each package's `package.blood`, passed through from `bloody` |
| Backwards-compatible logs | Entries carry version `v`; `packages/core/old_runs/v1_refund.jsonl` is decoded in tests |
| Untrusted run IDs | Encoded in file paths (`bloody.file`) and parameterized in SQL (`bloody.sql`, `d1.mjs`) |
| Tests stay out of production builds | All tests live under `<package>/tests/*_tests.blood` |

## Development milestones

| Milestone | Status | Scope |
| --- | --- | --- |
| **0.1** | Implemented | `bloody`, `bloody.agents`, `bloody.serve`, `bloody.file`, `bloody.verified`, `bloody.workers`, `bloody.testkit`, and four offline examples |
| **0.2** | Implemented | `sleep_until`, `sleep_until_at`, `Schedule`, `spawn_id`, `watch`, `GET /runs/:id/watch`, `Sleeping` → `202`, `Auth`/`dispatch_authed`, `Guard`, `Fallback`, `Skill`, `Goal`, `Thread.shorten`/`user_from`, `Cases`/`compare`, `bloody.otel`, and `@bloody-agents/client` |
| **0.3** | Implemented | `bloody.sql` (Postgres/D1), `bloody.sandbox`, `bloody.search` (RAG/`Recall`/`KnowledgeBase`), `bloody.mcp`, `bloody.a2a`, `bloody.channels`, `bloody.voice`, `bloody.browser`, `bloody.computer`, `bloody.acp`, `bloody.identity`, `bloody.studio`, `WorkflowSpec`, `Policy`/`dispatch_policy`, `Feedback`, `Program`, `d1.mjs`, Durable Object alarms & Cron triggers, Vercel/Netlify/Deno deployers, and `examples/research-assistant` |

See [docs/features.md](docs/features.md) for the full feature matrix and status.

## Design choices

| Choice | Alternative | Reason |
| --- | --- | --- |
| Append-only log | Full-state snapshots | Immutable entries prevent conflicting state merges |
| Plain Blood control flow | Fluent builder chains | The compiler already checks `if`, `match`, and `loop` |
| Tools as one enum | Lists of tool callbacks | Blood cannot store closures; `match` catches unhandled variants |
| `Waiting` / `Sleeping` as errors | Special return wrapper | Callers must handle pausing explicitly via error propagation |
| Type O (`ai`) | Custom provider clients | Shared model abstraction and provider ecosystem |
| Separate `bloody` core | Monolithic package | Enforces `caps: [.Clock, .Scheduler, .Stdio]` and zero dependencies for workflow-only consumers |
