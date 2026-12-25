# Guardrails and Layers

Model cross-cutting concerns and guardrails in `bloody.agents` are implemented as composable Blood `layer` wrappers over `ai.Models`. Because they implement the same service interface, you can stack them in any order inside `provide`.

## Middleware layers (`packages/agents/layers.blood`)

| Layer | Signature | Needs | Behavior |
| --- | --- | --- | --- |
| `Redact` | `Redact(words: Vec<str>)` | `ai.Models` | Replaces every non-empty occurrence of each word in `words` with `[REDACTED]` across `chat.system`, `.User.text`, and `.Tools` outputs |
| `Budget` | `Budget(max_tokens: u64)` | `ai.Models` | Sums `usage.input + usage.output` from `.Done` events; once `total >= max_tokens`, fails subsequent calls with `ai.Error.Setup { why: "token budget exceeded" }` |
| `Cached` | `Cached` | `ai.Models` | In-memory response cache keyed by `"${model.name}\n${ai.request_body(model, chat)}"`; replays recorded `ai.Event` streams without hitting the provider twice |
| `Observe` | `Observe` | `ai.Models, bloody.Telemetry` | Emits `bloody.Event.Custom` with `kind: "model.call"` (message count) and `kind: "model.done"` (input/output tokens) |
| `Fallback` | `Fallback(backup: ai.Model)` | `ai.Models` | Retries a failed call on `backup` when the primary fails with `ai.Error.Network`, `ai.Error.Provider`, or `ai.Error.Interrupted` before emitting any event |

## Guardrail layers (`packages/agents/guard.blood`)

| Layer | Signature | Needs | Behavior |
| --- | --- | --- | --- |
| `Guard.Injection` | `Guard.Injection` | `ai.Models` | Checks `chat.system`, `.User.text`, and `.Tools` outputs for common prompt-injection phrases (`"ignore previous instructions"`, `"disregard all previous"`, `"reveal your system prompt"`, `"override system instructions"`, case-insensitive) and fails with `ai.Error.Setup { why: "prompt injection detected" }` |
| `Guard.Private` | `Guard.Private` | `ai.Models` | Replaces email addresses, API token prefixes (`sk-`, `ghp_`, `AKIA` with at least 3 trailing token chars), and SSN-like `NNN-NN-NNNN` numbers with `[PRIVATE]` across `chat.system`, `.User.text`, and `.Tools` outputs |
| `Guard.Moderate` | `Guard.Moderate(blocked: Vec<str>)` | `ai.Models` | Blocks case-insensitive matches of any term in `blocked` across `chat.system`, `.User.text`, `.Tools` outputs, and streamed `.Text` chunks, failing with `ai.Error.Setup { why: "blocked term detected" }` |

When a streamed `.Text` chunk triggers `Guard.Moderate`, that chunk and subsequent events are suppressed and the call fails after `ai.Models.answer` returns.

### Stacking layers

Inner layers are provided first and wrapped by subsequent layers:

```blood
let primary = ai.anthropic("claude-sonnet-4-20250514", api_key)
let backup = ai.anthropic("claude-3-5-haiku-20241022", api_key)

provide {
    bloody.Storage.Memory,
    bloody.Telemetry.Memory,
    ai.Fake(move script),
    bloody.agents.Fallback(backup),
    bloody.agents.Observe,
    bloody.agents.Budget(10_000),
    bloody.agents.Redact(["sk-live-", "password123"]),
    bloody.agents.Guard.Private,
    bloody.agents.Guard.Injection,
    bloody.agents.Guard.Moderate(["forbidden"]),
} {
    let text = bloody.run<str>("run-1") { r =>
        agent.ask(r, primary, prompt)?
    }?
}
```

In this ordering:
1. `Guard.Moderate`, `Guard.Injection`, `Guard.Private`, and `Redact` inspect and sanitize inputs before they reach `Budget`, `Observe`, `Fallback`, or the model.
2. `Budget` enforces the total token ceiling across all calls inside the `provide` block.
3. `Observe` records token usage and message counts to `bloody.Telemetry`.
4. `Fallback` retries on `backup` if `primary` fails with a transient error before emitting any event.

### Notes on `Cached`, `Budget`, and `Fallback`

- `Budget` checks `total >= max_tokens` **before** dispatching a new call. The call that pushes `total` to or past `max_tokens` finishes; the *next* call is rejected.
- `Cached` stores recorded events in memory for the lifetime of the `provide` scope. Combine it with `bloody.run` (which already caches completed model turns per run in `bloody.Storage`) when running evaluation suites or repeated identical prompts across runs.
- `Fallback` only switches to `backup` if no events have been emitted yet and the error is `Network`, `Provider`, or `Interrupted`. Partial streams and configuration errors propagate unchanged.
- `Redact` and `Guard.Private` scan inputs (`chat.system`, `.User.text`, and `.Tools` outputs) and do not mutate assistant messages already returned by the model.

## Retries

For transient provider errors on a single model, you can also use Type O's `ai.Retry` layer, and use `r.retry` / `r.step_with` for retrying workflow steps.

## Next steps

- [Telemetry and OpenTelemetry](../quality-and-observability/telemetry-and-otel.md) — Consume `Observe` events with `Telemetry.Memory`, `Telemetry.Console`, or `bloody.otel`
- [Capabilities and Layers](../core-concepts/capabilities-and-layers.md) — Rules for authoring custom Blood layers
- [Feature Matrix](../features.md) — Full feature matrix
