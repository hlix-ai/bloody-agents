# AGENTS.md

Technical guide for contributors and coding agents working in `bloody-agents`. See [ARCHITECTURE.md](ARCHITECTURE.md) for design rationale and [CONTRIBUTING.md](CONTRIBUTING.md) for contribution workflow.

## Verification

A change is complete when all three commands pass:

```sh
blood check
blood lint packages/<name>
blood test
```

- Report the exact commands run and their output, including any failures.
- Run `./scripts/verify.sh` for the full workspace verification (version check, `check`, `lint` on every package and example, `test`, example runs, `client-ts` tests, JS syntax checks, and Wasm build + `GET /probe` test).
- Never weaken a check to make it pass: do not delete tests, loosen assertions, silence lints, or widen `caps`.
- New behavior requires a test that fails without it.
- Bug fixes start with a test that reproduces the bug.

## Commands

`workspace.blood` pins **Blood 0.0.24**. Run `blood toolchain install 0.0.24` if needed, then `blood pkg fetch` to verify the locked dependencies.

| Task | Command |
| --- | --- |
| Test one package | `blood test packages/core` |
| Test by name | `blood test -k 'waits for a person'` |
| Test TypeScript client | `cd packages/client-ts && npm test` |
| Inspect signatures | `blood map --sig packages/core` |
| Read one definition | `blood show bloody.Run.step` |
| Language reference | `blood guide`, then `blood guide list` |
| Refresh lock file after editing `package.blood` | `blood pkg lock` |

Always pass a path to `blood lint`; omitting it also lints external dependencies.

Look up current syntax and standard-library signatures with `blood guide <topic>` and `blood show` rather than relying on memory.

## Package layout

| Folder | Package | Rule |
| --- | --- | --- |
| `packages/core` | `bloody` | No dependencies. `caps: [.Clock, .Scheduler, .Stdio]` (clock, scheduler and console output used by `step_with`, `sleep_until`, `all` and `Telemetry.Console`). No models, HTTP, or Cloudflare |
| `packages/agents` | `bloody.agents` | Uses `bloody` and Type O (`ai`, rev `b00f02506e10f2ee028bcda2f06c4b6ded5f6430`) |
| `packages/serve` | `bloody.serve` | Plain-value HTTP, SSE, watch, and auth routing; `caps: [.Clock, .Scheduler, .Stdio]`; no sockets |
| `packages/file` | `bloody.file` | Filesystem `bloody.Storage` plug-in (`caps: [.Clock, .Fs, .Scheduler, .Stdio]`) |
| `packages/sql` | `bloody.sql` | Parameterized Postgres and D1 `bloody.Storage` plug-ins over `SqlDriver`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/verified` | `bloody.verified` | Compiler/lint/test gate for generated code (`Program`, `verify`, `verify_default`) |
| `packages/sandbox` | `bloody.sandbox` | `Sandbox` service and workspace-jailed file tools (`caps: [.Clock, .Fs, .Scheduler, .Stdio]`) |
| `packages/otel` | `bloody.otel` | OpenTelemetry spans, `SpanExporter`, `OtelTelemetry`, and OTLP JSON; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/search` | `bloody.search` | Vector store, deterministic `Embedder`, RAG helpers, and `Recall`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/mcp` | `bloody.mcp` | Plain-value MCP JSON-RPC 2.0 server and client; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/a2a` | `bloody.a2a` | Plain-value A2A discovery, JSON-RPC 2.0 server and client; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/channels` | `bloody.channels` | Plain-value Slack, Discord, and Telegram webhook parsers and handlers; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/voice` | `bloody.voice` | `Voice` speech-to-text / text-to-speech service, `Voice.Fake`, and durable steps; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/browser` | `bloody.browser` | `Browser` service, `Browser.Memory`, SSRF/allowlist `Browser.Restrict`, and durable `step`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/computer` | `bloody.computer` | GUI `Computer` service, `Computer.Memory`, `Computer.Bounded`, `step`, and `approved_step`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/acp` | `bloody.acp` | Plain-value ACP JSON-RPC 2.0 server, durable sessions, and `AcpClient`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/identity` | `bloody.identity` | `SignedClaim`, SHA-256 / HMAC-SHA256, `HmacIdentity`, and `SignedAgentAuth`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/studio` | `bloody.studio` | Local Run Inspector HTML UI and JSON API; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/workers` | `bloody.workers` | Edge host bridge, `worker.mjs`, `runtime.mjs`, `RunDurableObject`, `d1.mjs`, and `deployers/` |
| `packages/workers/wasm` | `bloody.workers.wasm` | Standalone Wasm `cdylib` (`93,917` bytes gzipped, 6 imports, `1,114,112` bytes linear memory) |
| `packages/testkit` | `bloody.testkit` | Shared plug-in conformance tests and `DieAfter`; `caps: [.Clock, .Scheduler, .Stdio]` |
| `packages/client-ts` | `@bloody-agents/client` | Zero-dependency ESM TypeScript SDK with SSE streaming and `Last-Event-ID` reconnect |
| `examples/` | | Offline examples (`support-agent`, `durable-workflow`, `eval-suite`, `verified-coder`, `research-assistant`), no API key required |

Every Blood package must declare symbols strictly under its own namespace (for example, `bloody.file.*` in `packages/file`).

Every package and example places its tests in `<package>/tests/*_tests.blood`, which Blood keeps in the test batch and excludes from production and Wasm builds.

## Run invariants

- Put all nondeterministic or external work inside a step: model calls, tool calls, clocks, and random values. Code outside steps replays on every request.
- Step names must be unique within a run. Include the index in loops (`"send/$i"`).
- Save after each external effect. Do not combine two external side effects in one step.
- Pass `r.key(step)` to idempotent external services such as payments.
- Never change an existing log entry format without introducing a new `v` version. Keep old formats readable and preserve fixtures in `packages/core/old_runs/`.
- Do not add timers, background tasks, or global mutable state in `packages/core`.
- Run IDs are untrusted input. Never interpolate them directly into file paths or SQL queries.

## Known Blood constraints

- **Closures cannot be stored.** Pass them directly at the call site as trailing arguments.
- **Do not call a failing function parameter inside another closure.** `r.step(name) { handle(x)? }` with `handle` as a parameter triggers `UseUninit`. Use `r.saved` and `r.save` instead.
- **Closure types cannot list `needs`.** Error sets on closure types use `fails E` (or return `Result<T, E>`, as in `bloody.serve.dispatch` and `Run.retry`).
- **Generic functions cannot catch an abstract error type `E`.** Let `E` propagate and catch where concrete types are known.
- **`catch` requires full enum paths:** `bloody.Storage.Error.Busy`, not `.Busy`. End with `_ => ?` to re-propagate unmatched errors.
- **`Mutex.with` does not propagate failures.** Return a value from the closure and `fail` outside it.
- **`let` bindings in a `layer` require explicit types:** `let left: std.sync.Mutex<u64> = std.sync.Mutex.new(n)`.
- **Tests share namespace scope with production code.** Use sentence test names to avoid colliding with function or struct names, and keep private helper structs uniquely named across test files.
- **Linear values must be consumed on every path.** Place `defer close(move r)` immediately after opening a `Run`.
- **`caps: []` blocks providing a capability, not declaring `needs`.** `fn f() needs { std.sys.Fs }` compiles, while `provide { std.sys.SystemFs }` fails.
- **A package with no tests fails `blood test`** with "no matching tests".

## Testing

- Prefer real implementations. Use `ai.Fake` for models, `Storage.Memory` for storage, `InMemorySqlDriver` for SQL, and `std.sys.MemFs` for filesystems.
- Test observable behavior rather than internal layout.
- Changes to runs, steps, or storage must pass crash replay with `bloody.testkit.DieAfter` and stay consistent with the model in `packages/core/tests/order_tests.blood`.
- For concurrency tests, ensure requests deterministically overlap rather than relying on timing.
- Use "proved" only for `verify` results reporting `Proved`; describe randomized runs as "tested".

## Style

- Keep code direct and minimal. Avoid speculative options, abstractions, or helpers.
- Mark public APIs `pub` and internal helpers `priv`.
- Write concise `///` doc comments (one to two lines) covering behavior not obvious from the signature.
- Write errors that state what happened and what to do next.
- Keep documentation factual and only claim checks that have been executed.

## Git

- Keep commits small and independently revertible using conventional commits (first line under 72 characters, e.g. `feat: save graph moves`).
- Do not include tool-attribution lines or trailers in commits.
- Do not push, open pull requests, or publish unless explicitly asked.
- Do not commit scratch notes, plans, or logs.

## Stop and ask

Ask before adding a dependency, widening `caps` or `grants`, changing a log entry format, or renaming a public API.
