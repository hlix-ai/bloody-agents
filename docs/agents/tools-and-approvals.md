# Tools and Approvals

In Blood, closures cannot be stored inside structs or lists. Rather than registering a `Vec` of callbacks, `bloody.agents` models an agent's toolset as a single enum deriving `std.Json` and `ai.Toolset`.

## Defining tools

Each variant defines one tool. Variant fields form its JSON input schema, and its `///` doc comment becomes the tool description sent to the model:

```blood
@derive(Copy, std.Json, ai.Toolset)
pub enum SupportTool {
    /// Look up an order total in cents.
    LookupOrder { id: u64 },
    /// Request a refund for an order.
    RefundOrder { id: u64, cents: u64 },
}
```

When you handle tool calls with `match`, forgetting a variant is a compile-time error:

```blood
agent.generate<SupportTool>(r, model, message) { move tool =>
    match tool {
        .LookupOrder { id } => ai.Output { text: "order $id: 2500 cents" },
        .RefundOrder { id, cents } => {
            if r.wait_for<bool>("refund-$id", "Approve refund of $cents cents for order $id?")? {
                ai.Output { text: "refunded $cents cents for order $id" }
            } else {
                ai.Output { text: "refund refused for order $id", failed: true }
            }
        },
    }
}?
```

## Returning errors to the model

Return `ai.Output { text: "...", failed: true }` when a tool refuses an action or receives invalid input. The model receives the failure text inside `.Tools { results }` and can adjust its next step.

In `generate_parallel`, malformed JSON tool calls from the model are automatically converted into a failed `ai.ToolResult` telling the model to check the tool name and schema.

## Human-in-the-loop approval

Approval needs no separate webhook registration or suspend API. Call `r.wait_for<T>` directly inside the sensitive tool arm:

1. **First request:** `agent.generate` reaches `.RefundOrder`. `r.wait_for<bool>("refund-7", ...)` finds no saved answer and fails with `bloody.Error.Waiting { name: "refund-7", ask: "Approve refund of 2500 cents for order 7?" }`. Earlier model turns and `.LookupOrder` results are already saved in the log.
2. **External decision:** A human (or admin endpoint) calls:
   ```blood
   let saved = bloody.answer("ticket-7", "refund-7", true)?
   // returns true on first answer, false if already answered
   ```
   Or over HTTP via `bloody.serve.dispatch`: `POST /runs/ticket-7/answer` with `{"step":"refund-7","value":"true"}`.
3. **Second request:** Call `bloody.run` again with `"ticket-7"`. Earlier turns and `.LookupOrder` replay from the log, `r.wait_for<bool>` returns `true`, the refund executes, and the agent completes the turn.

## Parallel tool execution

When a model emits multiple independent tool calls in one turn, `generate_parallel` dispatches only the uncached calls concurrently using `std.tasks.par_map`, then saves each `ai.ToolResult` in original call order:

```blood
let reply = agent.generate_parallel<LookupTool>(
    r,
    model,
    "Compare orders 1, 2, and 3.",
    { _ => {} },
    { tool =>
        match tool {
            .LookupOrder { id } => ai.Output { text: "order $id: ${id * 100u64} cents" },
        }
    },
)?
```

Note that the handler signature for `generate_parallel` is `|T| -> ai.Output from {}` (portable, non-failing closure). Keep `wait_for` approval flows on `generate` or `stream`, where the handler can propagate `bloody.Error.Waiting`.

## Next steps

- [Agents Overview](overview.md) — `Agent` fields, streaming, and structured output
- [Guardrails and Layers](guardrails-and-layers.md) — Redact secrets and cap token spend around model calls
- [Threads and Notes](../memory/threads-and-notes.md) — Persist multi-turn tool conversations
