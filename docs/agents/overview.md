# Agents Overview

In `bloody.agents`, an `Agent` is plain, serialisable configuration — no hidden event emitters, no global registries, and no builder chains.

```blood
@derive(Eq, Show, std.Json)
pub struct Agent {
    pub name: str
    pub instructions: str
    pub max_steps: u64 = 20
    pub max_tokens: Option<u64> = .None
    pub effort: Option<ai.Effort> = .None
    pub web_search: bool = false
}

@derive(Eq, Show, std.Json)
pub struct Reply {
    pub text: str
    pub usage: ai.Usage = ai.Usage {}
    pub steps: u64 = 0
}
```

Because `Agent` is ordinary data, per-request instructions, dynamic models, and role-specific limits require no special hooks — construct an `Agent` value right where you call it.

## Methods on `Agent`

All methods run inside an open `bloody.Run`, saving every model turn (`"${agent.name}/$turn"`) and every tool result (`"${agent.name}/$turn/${call.id}"`).

| Method | Return | Needs | Purpose |
| --- | --- | --- | --- |
| `ask(r, model, input)` | `str` | `Storage, ai.Models` | Single turn with no tools, saved as `"${agent.name}/0"` |
| `generate<T>(r, model, input, handle)` | `str` | `Storage, ai.Models` | Multi-turn tool loop until completion or `max_steps` |
| `stream<T>(r, model, input, emit, handle)` | `Reply` | `Storage, ai.Models` | Same as `generate`, forwarding each `ai.Event` to `emit` and returning `Reply` (`text`, `usage`, `steps`) |
| `generate_parallel<T>(r, model, input, emit, handle)` | `Reply` | `Storage, ai.Models, std.tasks.Tasks` | Executes uncached tool calls in one turn concurrently via `std.tasks.par_map`, saving results in call order |
| `generate_object<O>(r, model, input)` | `O` | `Storage, ai.Models` | Requests a typed value `O: ai.Schema + std.Json`, saved as `"${agent.name}/object"` |
| `generate_in<T>(r, mut thread, model, input, handle)` | `str` | `Storage, ai.Models` | Runs against a durable `Thread`, appending prompt and final reply once per run |
| `stream_in<T>(r, mut thread, model, input, emit, handle)` | `Reply` | `Storage, ai.Models` | Streaming variant of `generate_in` |

## Streaming and inspecting token usage

Pass an `emit` closure to `stream` to forward incremental `ai.Event` values (for example into `bloody.serve.sse_chunk` events) while still keeping the full `Reply`:

```blood
let reply = agent.stream<SupportTool>(
    r,
    model,
    question,
    { ev =>
        if ev is .Text { text } {
            events.push(bloody.serve.sse_chunk(text))
        }
    },
    { move tool =>
        match tool {
            .LookupOrder { id } => ai.Output { text: "order $id" },
            .RefundOrder { id, cents } => ai.Output { text: "refunded $cents for $id" },
        }
    },
)?
// reply.text, reply.usage (input/output tokens), reply.steps
```

## Structured output and classification

Use `generate_object<O>` whenever you want a typed record or classification enum instead of free-form text:

```blood
@derive(Eq, Show, std.Json, ai.Schema)
enum Route { Billing, Technical, Account }

let classifier = bloody.agents.Agent {
    name: "triage",
    instructions: "Classify the customer message.",
}
let route = bloody.run<Route>("triage-99") { r =>
    classifier.generate_object<Route>(r, model, "My invoice is wrong.")?
}?
```

If the turn replays, `generate_object` returns the saved `Route` directly without calling the model again.

## Stopping runaway loops

`Agent.max_steps` defaults to `20`. If the model keeps emitting tool calls past `max_steps`, the loop terminates with `ai.Error.TooManySteps`.

## Subagents

To compose agents, call a helper agent inside `r.child("helper")` so its step names (`helper/helper/0`, etc.) never collide with the parent agent's turn counter. You can also expose a subagent as a variant of the parent's `Tool` enum.

## Platform note: parallel tools

`generate_parallel` requires `std.tasks.Tasks` (provided natively by `std.tasks.PoolTasks`). On Cloudflare Workers Wasm builds, tools execute sequentially via `generate` or `stream`.

## Next steps

- [Tools and Approvals](tools-and-approvals.md) — Define tool enums and pause for human sign-off
- [Guardrails and Layers](guardrails-and-layers.md) — Add `Redact`, `Budget`, `Cached`, and `Observe`
- [Threads and Notes](../memory/threads-and-notes.md) — Persist multi-turn conversations
