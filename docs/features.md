# Feature Matrix

Comparison of features from the [Mastra documentation](https://mastra.ai/docs) with their equivalents and status in `bloody-agents`.

**Status key:**

| Mark | Meaning |
| --- | --- |
| **0.1**, **0.2**, **0.3** | Development milestone when the feature was implemented. See [GitHub Releases](https://github.com/hlix-ai/bloody-agents/releases) for published versions. |
| Not needed | Handled directly by Blood or Type O |
| No | Out of scope |

Naming convention: plain words, no `create` or `Bloody` prefix, reusing Blood and Type O terminology where it exists.

## Agents

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| `new Agent()` | Defines an agent | `Agent { name, instructions }` | **0.1** |
| `agent.generate()` | Runs prompt and tool loop | `agent.generate<Tool>(r, model, input)` | **0.1** |
| `createTool()` | Function callable by a model | Variant of your `Tool` enum | **0.1** |
| `maxSteps` | Stops runaway tool loops | `Agent.max_steps` | **0.1** |
| Tool approval | Human sign-off before execution | `r.wait_for<bool>()` inside the tool arm | **0.1** |
| Durable agents | Resumes after process failure | Every agent runs inside `bloody.Run` | **0.1** |
| `agent.stream()` | Streams model events | `agent.stream<Tool>()` | **0.1** |
| Structured output | Returns a typed value | `agent.generate_object<O>()` | **0.1** |
| Parallel tool calls | Executes tools concurrently | `agent.generate_parallel<Tool>()` (sequential on Workers) | **0.1** |
| Dynamic configuration | Per-request instructions or model | Not needed: `Agent` is plain data | **0.1** |
| Subagents / agents as tools | One agent invokes another | `helper.generate()` inside `r.child()` | **0.1** |
| Agent networks | Legacy agent routing | No | No |
| Classifier | Picks one variant from a fixed set | `agent.generate_object<YourEnum>()` | **0.1** |
| Processors | Transforms messages in/out | Layer wrapping `ai.Models` (e.g. `Redact`) | **0.1** |
| Guardrails | Injection, privacy, moderation checks | `Guard.Injection`, `Guard.Private`, `Guard.Moderate` | **0.2** |
| Cost / token limits | Caps total spend | `Budget(max_tokens)` | **0.1** |
| Response caching | Avoids repeating identical model calls | `Cached` | **0.1** |
| Model telemetry | Emits call/usage events | `Observe` | **0.1** |
| Model fallback | Tries a backup model | `ai.Retry` (`0.1`), `Fallback` (`0.2`) | **0.2** |
| Skills | On-demand instructions | `Skill` (`Skill.select`, `Agent.with_skills`) | **0.2** |
| Goals | Loops until an evaluator accepts | `Goal`, `agent.pursue(goal)` | **0.2** |
| Code mode | Model writes a program calling tools | `Program`, gated by `bloody.verified` | **0.3** |
| Voice | Speech input/output | `bloody.voice` (`Voice`, `Voice.Fake`, `listen_step`, `speak_step`) | **0.3** |
| Browser | Web automation | `bloody.browser` (`Browser`, `Browser.Memory`, `Browser.Restrict`, `step`) | **0.3** |
| Channels | Slack, Discord, Telegram webhooks | `bloody.channels` (`parse_*`, `handle_*`) | **0.3** |

## Workflows and graphs

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| `createWorkflow()` | Defines a multi-step flow | `bloody.run(id) { r => ... }` | **0.1** |
| `createStep()`, `.then()` | One durable step | `r.step("name") { ... }` | **0.1** |
| `.branch()` | Conditional paths | `if` and `match` | **0.1** |
| `.dowhile()`, `.dountil()` | Loops | `loop` | **0.1** |
| `.map()` | Data transformation between steps | Not needed: ordinary Blood expressions | **0.1** |
| Workflow graph | Explicit state machine with saved moves | `r.graph("name", start, max_moves) { node => ... }` | **0.1** |
| `suspend()`, `resume()` | Pauses for external input | `r.wait_for<T>()`, `bloody.answer()` | **0.1** |
| Snapshots | Persists run progress | Append-only run log | **0.1** |
| Restart after crash | Resumes an interrupted run | `bloody.run` with the same ID | **0.1** |
| `bail()` | Early return with a value | `return` | **0.1** |
| Workflow state | Shared values across steps | Not needed: local variables or node fields | **0.1** |
| `.parallel()` | Concurrent independent steps | `r.all` | **0.1** |
| `.foreach()` | One saved step per item | `r.each` | **0.1** |
| Retries | Retries failed attempts | `r.retry`, `r.step_with("name", StepOptions { tries: 3, .. })` | **0.1** |
| Timeouts | Fails after elapsed duration | `r.step_with("name", StepOptions { timeout_ms, .. })` | **0.1** |
| Nested workflows | Scoped sub-workflows | `r.child("name") { r => ... }` | **0.1** |
| `onFinish`, `onError` | Completion and error handling | Not needed: sequential code and `catch` | **0.1** |
| Workflow events | Observes step progress | `bloody.Telemetry` (`Noop`, `Memory`, `Console`, `Trace`) | **0.1** |
| Time travel / replay fork | Branches a new run from an earlier step | `bloody.fork(from_id, to_id, before_step)` | **0.1** |
| Signals | Sends durable messages to a run | `bloody.send`, `r.receive` | **0.1** |
| `sleep()` | Pauses until a timestamp | `r.sleep_until`, `r.sleep_until_at` | **0.2** |
| Schedules | Cron-triggered runs | `Schedule` (`every_ms`, `parse_cron`, `next_run_ms`, `is_due`, `run_id`) | **0.2** |
| Background tasks | Durable child run ID hand-off | `r.spawn_id` | **0.2** |
| Workflows from JSON | Declarative JSON workflow loader | `WorkflowSpec`, `StepSpec`, `BlueprintError` (`from_json`, `validate`, `execute`) | **0.3** |
| External orchestrator runners | Inngest / Temporal adapters | Not needed: log execution handles durability | No |

## Memory and storage

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| Storage | Persists run state | `bloody.Storage` (`Storage.Memory`, `bloody.file.Files`, Durable Objects) | **0.1** |
| Threads, message history | Persists conversations | `Thread`, `agent.generate_in`, `agent.stream_in` | **0.1** |
| Working memory | Persists structured facts | `Notes` | **0.1** |
| Memory processors | Bounds context size | `Window` | **0.1** |
| Observational memory | Summarizes older messages | `Thread.shorten()` | **0.2** |
| Shared threads | Multi-user conversations | `Thread.user_from`, `parse_speaker` | **0.2** |
| Semantic recall | Retrieves messages by embedding | `Recall` (`bloody.search`) | **0.3** |
| Vector stores | Similarity search | `Vectors` (`Vectors.Memory` in `bloody.search`) | **0.3** |
| RAG | Chunk, embed, search, rank | `bloody.search` (`Embedder`, `split`, `index_document`, `query`, `rerank`) | **0.3** |
| Knowledge | Shared agent documents | `KnowledgeBase` (`add_page`, `search_context` in `bloody.search`) | **0.3** |
| Database plug-ins | Postgres, D1, custom backends | `bloody.file` & Durable Objects (`0.1`); `bloody.sql` (`PostgresStorage`, `D1Storage`) & `d1.mjs` (`0.3`); `bloody.testkit` for custom plug-ins | **0.3** |

## Serving and deployment

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| Server | Agents and runs over HTTP | `bloody.serve` (`dispatch`, `dispatch_stream`, `Sleeping` → `202`) | **0.1** |
| Cloudflare deployer | Runs on Workers | `bloody.workers` (`worker.mjs`, `RunDurableObject`, `d1.mjs`, Wasm `cdylib`) | **0.1** |
| Other deployers | Vercel, Netlify, Deno | `packages/workers/deployers/{vercel,netlify,deno}.mjs` | **0.3** |
| Server adapters | Framework bindings | Not needed: requests and responses are plain values | **0.1** |
| MCP client | Calls external MCP tools | `McpTransport`, `McpClient` (`bloody.mcp`) | **0.3** |
| MCP server | Exposes tools via MCP | `handle_rpc`, `handle_http` (`bloody.mcp`) | **0.3** |
| Resumable streams | Reconnects mid-stream | `bloody.watch(id, from)`, `GET /runs/:id/watch` | **0.2** |
| Client SDK | Browser/TypeScript client | `@bloody-agents/client` (`packages/client-ts`) with `Last-Event-ID` reconnect | **0.2** |
| Authentication | Caller verification | `Auth` (`AllowAll`, `Bearer`), `dispatch_authed` | **0.2** |
| Roles and permissions | Access control | `Policy`, `PolicyRule`, `dispatch_policy` (`bloody.serve`) | **0.3** |
| Agent identity | Cryptographic agent identity | `bloody.identity` (`SignedClaim`, `HmacIdentity`, `SignedAgentAuth`, `issue_claim`, `verify_claim`) | **0.3** |
| A2A, ACP | Agent-to-agent protocols | `bloody.a2a` (`AgentCard`, `handle_a2a`, `A2aClient`); `bloody.acp` (`handle_acp`, `AcpClient`, `Session`) | **0.3** |

## Evaluation and observability

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| Deterministic checks | Checks text and tool calls | `assert` in `blood test` | **0.1** |
| Scorers | Grades replies from `0.0` to `1.0` | `Score` (`exact`, `contains`, `contains_all`, `length`, `json_valid`, `average`) | **0.1** |
| LLM-as-judge | Model-based scoring | `Score.judge(model, question, answer, criteria)` | **0.1** |
| CI quality gates | Fails build on low scores | `blood test` | **0.1** |
| Multi-turn evals | Tests across conversations | Tests using `Thread` | **0.1** |
| Datasets | Stored evaluation cases | `Cases` (`from_json`, `to_json`) | **0.2** |
| Experiments | Compares prompt or model versions | `bloody.agents.compare` | **0.2** |
| Tracing | Structured run and step events | `bloody.Telemetry` | **0.1** |
| Exporters | OpenTelemetry export | `bloody.otel` (`OtelSpan`, `SpanExporter`, `OtelMemory`, `OtelTelemetry`, `encode_otlp_json`) | **0.2** |
| Logging | Structured log lines | Not needed: `std.Log` | **0.1** |
| Token usage | Tracks input/output tokens | `ai.Usage` in `Reply` and `Observe` | **0.1** |
| User feedback | Ratings on responses | `Feedback`, `Rating`, `FeedbackSummary` (`record`, `list`, `summarize` in `bloody.agents`) | **0.3** |

## Code execution and sandboxes

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| Coding agent verification | Validates model-written code | `bloody.verified` (`verify`, `verify_default`, `Program`) | **0.1** |
| Sandbox | Isolated execution environment | `bloody.sandbox` (`Sandbox`, `Sandbox.DenyAll`, `Sandbox.Memory`) | **0.3** |
| Filesystem tools | Reads and writes workspace files | `resolve_scoped`, `read_scoped`, `write_scoped`, `list_scoped` (`bloody.sandbox`) | **0.3** |
| Language inspection | Looks up types and definitions | Not needed: `blood show` and `blood map` | **0.1** |
| Computer use | GUI interaction | `bloody.computer` (`Computer`, `Computer.Memory`, `Computer.Bounded`, `step`, `approved_step`) | **0.3** |

## Developer tooling

| Mastra | Purpose | In bloody-agents | Status |
| --- | --- | --- | --- |
| `mastra dev` | Local execution | `blood run` | **0.1** |
| Templates | Starter projects | `examples/` | **0.1** |
| Studio | Web UI to inspect runs | `bloody.studio` (`handle_studio` local Run Inspector) | **0.3** |
| Visual builder | No-code editor | No | No |
| Hosted platform / Gateway | Managed cloud runtime | No (library only) | No |

## Guarantees specific to bloody-agents

| Guarantee | Mechanism | Status |
| --- | --- | --- |
| Generated code cannot pass unchecked | `Verified` has private fields constructed only by `bloody.verified.verify` | **0.1** |
| Generated code cannot claim capabilities | Gate writes `package.blood` with `caps: []` and `test_caps: []` | **0.1** |
| Exhaustive safety, liveness, conformance, and linearizability proofs | Native `verify` proofs in `core`, `sql`, `agents`, and `search` (`.Proved` verdicts + mutation gates) plus BFS check in `file` | **0.3** |
| Fault-injection simulation and property tests | `verify.simulate_with` + `ReachTracker` in `core`; `verify.property` suites across `core`, `agents`, `search`, `browser`, `sandbox`, `computer`, `identity`, and `serve`; `blood test --guard` in `scripts/verify.sh` | **0.3** |
| Storage single-writer conformance | `bloody.testkit.storage()` verifies `Busy`, `Conflict`, and path isolation | **0.1** |
| Exhaustive tool and graph handling | `match` on enum variants catches missing cases at compile time | **0.1** |
| Explicit capability auditing | Blood `caps` and `grants` declare required powers in `package.blood` | **0.1** |
| Compact Workers Wasm artifact | `bloody.workers.wasm` builds to `93,917` bytes gzipped (6 imports, `1,114,112` bytes memory) | **0.1** |
| Parameterized SQL storage | `bloody.sql` and `d1.mjs` never interpolate run IDs into SQL | **0.3** |
| Workers alarm and Cron triggers | `RunDurableObject.alarm` (`/schedule-alarm`) + `createWorkerApp.scheduled` (`runtime.mjs`) | **0.3** |

See Mastra's documentation on [scheduled workflows on Workers](https://mastra.ai/docs/workflows/scheduled-workflows) and [`resume()` concurrency on D1, KV, and Durable Objects](https://mastra.ai/reference/workflows/run-methods/resume) for the gaps these guarantees address.
