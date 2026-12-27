<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="site/assets/agents-logo.svg" />
  <source media="(prefers-color-scheme: light)" srcset="site/assets/agents-logo-light.svg" />
  <img src="site/assets/agents-logo-light.svg" alt="bloody-agents" height="64" />
</picture>

<p><strong>Durable agents, workflows, and graphs for Blood — append-only replay logs, human approvals, and explicit capabilities.</strong></p>

<p>
  <a href="https://agents.hlix.ai"><img src="https://img.shields.io/badge/docs-agents.hlix.ai-E40017?style=flat-square" alt="docs" /></a>
  <a href="https://github.com/anomalyco/blood/releases/tag/v0.0.24"><img src="https://img.shields.io/badge/Blood-0.0.24-FF7A00?style=flat-square" alt="Blood 0.0.24" /></a>
  <a href="https://github.com/hlix-ai/bloody-agents/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/hlix-ai/bloody-agents/ci.yml?branch=main&amp;style=flat-square&amp;label=CI" alt="CI" /></a>
  <a href="https://agents.hlix.ai"><img src="https://img.shields.io/badge/blood--scanner-83%2F100%20B-FFCC00?style=flat-square" alt="blood-scanner" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-0B0B0C?style=flat-square" alt="license" /></a>
</p>

<p>
  <a href="#quick-start">Quick start</a> ·
  <a href="#packages">Packages</a> ·
  <a href="#examples">Examples</a> ·
  <a href="#security">Security</a> ·
  <a href="https://agents.hlix.ai/#docs">Docs</a> ·
  <a href="#part-of-the-hlix-open-source-blood-stack">Blood Stack</a>
  <br/>
  ⭐ <a href="https://github.com/hlix-ai/bloody-agents">Support us with a star on GitHub</a>
</p>

</div>

# bloody-agents

Durable agents, workflows, and graphs for [Blood](https://github.com/anomalyco/blood). The same application code runs in a native Blood program and in Cloudflare Workers, Vercel, Netlify, and Deno edge runtimes.

Every model call, tool result, signal, graph transition, and human answer is appended to a run log before the next step begins. To resume a run, call the same function again: completed steps return their saved results and execution continues at the first unsaved step.

Start with the [documentation index](docs/index.md) for guides covering core concepts, agents, workflows, storage, verification, serving, and observability.

## Why "bloody agents"?

The name does double duty, and both halves are deliberate.

First, it is written natively in Anomaly's **Blood** programming language—no Python shim bolted onto a JavaScript runtime, and no YAML state machine standing in for a compiler. Capabilities, errors, linearity, and exhaustive matching come straight from the language.

Second, it pays tribute to the dry British mutter heard in engineering teams every Friday afternoon: *"these bloody agents!"*—right when an agent wanders into an infinite tool loop, double-charges a card after a container restart, forgets which human approved the refund, or submits broken code with unshakeable confidence. `bloody-agents` is an attempt to keep them civilised:

- **Append-only run logs** so crashes replay cleanly and approvals survive restarts with zero idle threads.
- **Explicit `needs` and `caps`** so every power a package can touch is visible in `package.blood` before a prompt runs.
- **Exhaustive `match` over tool and graph enums** so an unhandled tool variant or state is a compile error rather than a runtime surprise.
- **`max_steps`, `max_moves`, `Budget`, and `bloody.verified`** so runaway loops stop on schedule and generated code must pass `check`, `lint`, and `test` before anything trusts it.

Good manners, enforced by the type checker.

## Requirements

- [Blood 0.0.24](https://github.com/anomalyco/blood/releases/tag/v0.0.24), pinned in `workspace.blood`
- Model dependency: [Type O](https://github.com/oorestisime/type-o) (`b00f02506e10f2ee028bcda2f06c4b6ded5f6430`)
- No API key is required to run tests or examples

## Quick start

In an existing Blood package, install the workflow runtime from [v0.2.0](https://github.com/hlix-ai/bloody-agents/releases/tag/v0.2.0).

```sh
blood pkg add github:hlix-ai/bloody-agents@v0.2.0 --name bloody --path packages/core --caps Clock,Scheduler,Stdio
```

To try the full workspace and its five offline examples, clone the release and fetch the locked dependencies.

```sh
git clone --branch v0.2.0 https://github.com/hlix-ai/bloody-agents.git
cd bloody-agents
blood pkg fetch
blood check
blood test
```

To run the full workspace check (including `blood lint`, all offline examples, JS checks, and Wasm build/probe), run `./scripts/verify.sh`.

## Packages

| Package | Folder | Purpose | Capabilities |
| --- | --- | --- | --- |
| `bloody` | `packages/core` | Runs, steps, retries, timeouts, sleep (`sleep_until`, `sleep_until_at`), schedules (`Schedule`), JSON blueprints (`WorkflowSpec`, `StepSpec`), signals, child scopes (`child`, `spawn_id`), forking, log watch (`watch`), graphs, `Storage`, `Telemetry` | `.Clock .Scheduler .Stdio` |
| `bloody.agents` | `packages/agents` | Durable agents, tool loops, streaming, parallel tools, structured output, memory (`Thread`, `Window`, `Notes`, `shorten`, speaker attribution), middleware (`Redact`, `Budget`, `Cached`, `Observe`, `Fallback`), guardrails (`Guard`), `Skill`, `Goal`, evals (`Score`, `Cases`, `compare`), `Feedback` | Type O (`ai`) |
| `bloody.serve` | `packages/serve` | Plain-value HTTP requests/responses, path matching, SSE encoding, run routing (`dispatch`, `dispatch_stream`, `GET /runs/:id/watch`, `Sleeping` → `202`), authentication (`Auth`, `dispatch_authed`), and RBAC policies (`Policy`, `PolicyRule`, `dispatch_policy`) | `.Clock .Scheduler .Stdio` |
| `bloody.file` | `packages/file` | File-backed `bloody.Storage` plug-in for local development or a single server ([README](packages/file/README.md)) | `.Clock .Fs .Scheduler .Stdio` |
| `bloody.sql` | `packages/sql` | Parameterized PostgreSQL and Cloudflare D1 `bloody.Storage` plug-ins over `SqlDriver`, with `POSTGRES_SCHEMA`, `D1_SCHEMA`, and `InMemorySqlDriver` | `.Clock .Scheduler .Stdio` |
| `bloody.verified` | `packages/verified` | Verification gate (`verify`, `verify_default`, `Program`) returning `Verified` only after `check`, `lint`, and `test` pass with `caps: []` | `.Clock .Env .Fs .Process .Random` |
| `bloody.sandbox` | `packages/sandbox` | Execution `Sandbox` service (`DenyAll`, `Memory`) and workspace-jailed filesystem helpers (`resolve_scoped`, `read_scoped`, `write_scoped`, `list_scoped`) | `.Clock .Fs .Scheduler .Stdio` |
| `bloody.otel` | `packages/otel` | OpenTelemetry spans (`OtelSpan`), `SpanExporter`, `OtelMemory`, `OtelTelemetry`, and OTLP JSON encoding (`encode_otlp_json`) | `.Clock .Scheduler .Stdio` |
| `bloody.search` | `packages/search` | Vector store (`Vectors`), `Embedder` (`Hash`), RAG chunking/search/reranking (`split`, `index_document`, `query`, `rerank`), semantic `Recall`, and `KnowledgeBase` | `.Clock .Scheduler .Stdio` |
| `bloody.mcp` | `packages/mcp` | Plain-value Model Context Protocol JSON-RPC 2.0 server (`handle_rpc`, `handle_http`) and client (`McpTransport`, `McpClient`) | `.Clock .Scheduler .Stdio` |
| `bloody.a2a` | `packages/a2a` | Plain-value Agent-to-Agent discovery (`AgentCard`, `AgentSkill`), JSON-RPC 2.0 handler (`handle_a2a`), and client (`A2aTransport`, `A2aClient`) | `.Clock .Scheduler .Stdio` |
| `bloody.channels` | `packages/channels` | Plain-value Slack, Discord, and Telegram webhook parsers and reply handlers (`parse_*`, `handle_*`) | `.Clock .Scheduler .Stdio` |
| `bloody.voice` | `packages/voice` | Speech-to-text and text-to-speech `Voice` service (`Voice.Fake`, `listen_step`, `speak_step`) | `.Clock .Scheduler .Stdio` |
| `bloody.browser` | `packages/browser` | Web automation `Browser` service (`Browser.Memory`, SSRF/allowlist `Browser.Restrict`, `step`) | `.Clock .Scheduler .Stdio` |
| `bloody.computer` | `packages/computer` | GUI `Computer` service (`Computer.Memory`, `Computer.Bounded`, `step`, `approved_step`) | `.Clock .Scheduler .Stdio` |
| `bloody.acp` | `packages/acp` | Plain-value Agent Client Protocol (ACP) JSON-RPC 2.0 server (`handle_acp`), durable sessions, and `AcpClient` | `.Clock .Scheduler .Stdio` |
| `bloody.identity` | `packages/identity` | Agent identity claims (`SignedClaim`), pure-Blood SHA-256 / HMAC-SHA256, `HmacIdentity`, and `SignedAgentAuth` | `.Clock .Scheduler .Stdio` |
| `bloody.studio` | `packages/studio` | Self-contained local HTTP Run Inspector HTML UI and JSON API (`handle_studio`) | `.Clock .Scheduler .Stdio` |
| `bloody.workers` | `packages/workers` | Cloudflare Workers host bridge (`Bridge`, `WorkerStorage`, `WorkerModels`), `worker.mjs`, `runtime.mjs`, `RunDurableObject` (with alarm/Cron hooks), `d1.mjs`, and `deployers/{vercel,netlify,deno}.mjs` ([README](packages/workers/README.md)) | None in Blood (JS host) |
| `bloody.workers.wasm` | `packages/workers/wasm` | Standalone Wasm `cdylib` (`93,917` bytes gzipped, 6 imports, `1,114,112` bytes linear memory) exporting `bloody_probe` and `bloody_dispatch` | Host JSPI bridge |
| `bloody.testkit` | `packages/testkit` | Shared `Storage` conformance tests (`storage()`) and crash-injection layer (`DieAfter`) | `.Clock .Scheduler .Stdio` |
| `@bloody-agents/client` | `packages/client-ts` | Zero-dependency ESM TypeScript SDK with SSE streaming and `Last-Event-ID` reconnect | Node 18+ / browser `fetch` |

Every package and example places its tests in `<package>/tests/*_tests.blood`, which Blood runs in the test batch and excludes from production and Wasm builds.

## Examples

All examples run offline with `ai.Fake` and require no API key:

- `examples/support-agent` — durable agent with enum tools and human approval via `wait_for`
- `examples/durable-workflow` — multi-step workflow with retries, signals, child scopes, and a node graph
- `examples/eval-suite` — scoring replies with deterministic scorers and a judge model
- `examples/verified-coder` — running generated code through `bloody.verified`
- `examples/research-assistant` — offline end-to-end flow combining `KnowledgeBase` search, `Recall`, skills, guards, MCP, OTel, RBAC (`Policy`), and Studio

## Examples in code

### Durable workflow with approval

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

The first call stops with `bloody.Error.Waiting { name, ask }`. After `bloody.answer("refund-42", "approve", true)` saves the answer, calling `bloody.run` again skips `load` and proceeds to `pay`.

### Retries and elapsed-time limits

`Run.retry` and `Run.step_with` return `Result<T, E>` and save only the first `.Ok` outcome:

```blood
let data = r.step_with<str, str>("fetch", StepOptions { tries: 3, timeout_ms: 5000 }) {
    fetch_remote()
}?
```

### Durable agent

Tools are variants of an enum deriving `std.Json` and `ai.Toolset`. Exhaustive `match` catches missing handlers at compile time:

```blood
@derive(std.Json, ai.Toolset)
enum Tool {
    /// Look up an order.
    Order { id: u64 },
    /// Issue a refund.
    Refund { id: u64, cents: u64 },
}

let support = bloody.agents.Agent { name: "support", instructions: "You help customers." }
let text = bloody.run<str>("chat-7") { r =>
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

### Plain-value HTTP routing

`bloody.serve.dispatch` maps `GET /health`, `GET /runs/:id/watch`, `POST /runs/:id`, and `POST /runs/:id/answer` to JSON responses without binding a socket (`Waiting` and `Sleeping` both return `202`). Because Blood closure types cannot list concrete `fails` sets, `on_run` has type `(str, str) -> Result<str, bloody.Error>`:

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

Use `bloody.serve.dispatch_stream` for `POST /runs/:id/stream` (and `POST /runs/:id`) Server-Sent Events responses, `bloody.serve.dispatch_authed` with `Auth.Bearer` or `Auth.AllowAll` for caller authentication, and `bloody.serve.dispatch_policy` with `Policy` / `PolicyRule` for rule-based RBAC.

## Documentation

- [docs/index.md](docs/index.md) — full documentation index and guides
- [ARCHITECTURE.md](ARCHITECTURE.md) — runtime design, package layers, storage contract, verification model, and edge hosts
- [docs/features.md](docs/features.md) — feature matrix and development milestones
- [CONTRIBUTING.md](CONTRIBUTING.md) — development workflow, adding plug-ins, and compatibility rules
- [AGENTS.md](AGENTS.md) — repository rules and Blood conventions for contributors and coding agents
- [packages/file/README.md](packages/file/README.md) — filesystem storage concurrency, locking, and path encoding
- [packages/workers/README.md](packages/workers/README.md) — Cloudflare Workers, D1, and edge deployer setup

## Security

Blood is pre-alpha software and its native TLS implementation has not been audited. On Cloudflare Workers and other edge hosts, outbound HTTPS terminates TLS via the platform `fetch` runtime. In native Blood programs, live model calls use Blood's pre-alpha TLS stack. Report vulnerabilities privately via GitHub Private Vulnerability Reporting — see [SECURITY.md](SECURITY.md).

### Process execution (`bloody.verified`)

`packages/verified/verified.blood` calls `std.sys.Process.run` and `std.sys.Process.run_status` because the verification gate must invoke the Blood toolchain (`check`, `lint`, and `test`) to certify model-generated code. Safety measures:

- **No shell invocation:** commands are constructed with `std.sys.command` and explicit `std.sys.arg` calls, never interpolated into a shell string.
- **Fixed compiler verbs:** arguments passed to the compiler are hardcoded literals (`"check"`, `"lint"`, `"test"`), never built from untrusted text.
- **Filename validation:** `is_plain` rejects paths containing `/`, `\`, or manifest names (`package.blood`, `workspace.blood`) and requires a `.blood` suffix.
- **Capability-stripped sandbox manifest:** generated files are written into an isolated temporary directory alongside a generated `package.blood` setting `caps: []` and `test_caps: []`.
- **Timeouts:** every compiler invocation sets a 60-second timeout (`60_000_000_000` ns).
- **Binary resolution:** the Blood binary path comes only from the caller (`verify`) or `BLOOD_UNDER_TEST` / `blood` on `PATH` (`verify_default`).

### WebAssembly FFI bridge (`bloody.workers.wasm`)

`packages/workers/wasm/package.blood` declares `ffi: Ffi { symbols: ["bloody_*"], common: Link { ld_flags: ["--allow-undefined"] } }` so the standalone Wasm `cdylib` can link the 10 narrow `extern service Js` host imports (`bloody_fetch`, `bloody_next_len`, `bloody_next_take`, `bloody_emit`, `bloody_storage_open`, `bloody_storage_entry_len`, `bloody_storage_entry_take`, `bloody_storage_append`, `bloody_storage_close`, `bloody_now_ms`) implemented by `packages/workers/runtime.mjs` for Cloudflare Workers JSPI.

- **No bundled C code:** `--allow-undefined` is used strictly so the `bloody_*` imports resolve against the JS host module at Wasm instantiation time.
- **Narrow surface:** the module exports only `bloody_probe` and `bloody_dispatch`.

## License

MIT. See [LICENSE](LICENSE).

> [!TIP]
> **Enjoying bloody-agents?** Support the project with a star on GitHub: [⭐ Star hlix-ai/bloody-agents](https://github.com/hlix-ai/bloody-agents). It helps other Blood developers discover it, and it genuinely helps us keep improving it.

## Part of the Hlix Open-Source Blood Stack

| Project | What it does | Docs | Source |
| --- | --- | --- | --- |
| **plasma** | Blood-native web framework with compile-time DI, OpenAPI 3.1, async HTTP/1.1 keep-alive, and Cloudflare Workers Wasm | [plasma.hlix.ai](https://plasma.hlix.ai) | [hlix-ai/plasma](https://github.com/hlix-ai/plasma) |
| **bloody-agents** | Durable serverless agent runtime with append-only replay logs, human approvals, and explicit capabilities | [agents.hlix.ai](https://agents.hlix.ai) | [hlix-ai/bloody-agents](https://github.com/hlix-ai/bloody-agents) |
| **bloody-checks** | Incremental content-hashed verification runner and native Blood policy scanner | [checks.hlix.ai](https://checks.hlix.ai) | [hlix-ai/bloody-checks](https://github.com/hlix-ai/bloody-checks) |

Built in Blood by [hlix.ai](https://hlix.ai).
