# Quickstart

Build a durable workflow, pause it for human approval, answer it, and run an agent offline with `ai.Fake`.

## 1. Explore the offline examples

All five examples under `examples/` run offline without API keys.

| Example | What it demonstrates |
| --- | --- |
| `examples/support-agent` | `Agent`, `@derive(std.Json, ai.Toolset)` enum tools, `Thread`, `Notes`, and `wait_for` approval |
| `examples/durable-workflow` | `Run.graph`, `Run.all`, idempotency keys, `wait_for`, and `bloody.serve.dispatch` |
| `examples/eval-suite` | `Redact`, `Budget`, `Observe`, deterministic `Score` helpers, and `Score.judge` |
| `examples/verified-coder` | Iterative model repair gated by `bloody.verified.verify_default` |
| `examples/research-assistant` | Knowledge search, recall, MCP, telemetry, access policies, and Studio |

Run any example test suite with:

```sh
blood test examples/support-agent
blood test examples/durable-workflow
```

## 2. Your first durable workflow

A durable run wraps ordinary Blood code in `bloody.run<T>(id) { r => ... }`. Each `r.step` executes once and appends its JSON result to the log:

```blood
@derive(Copy, Eq, Show, std.Json)
struct Order { cents: u64 }

@derive(Eq, Show, std.Json)
enum Receipt { Paid { cents: u64, key: str }, Refused }

fn process_refund(run_id: str, order_id: u64) -> Receipt
    needs { bloody.Storage } fails { bloody.Error } {
    bloody.run<Receipt>(run_id) { r =>
        let order = r.step<Order>("load") {
            Order { cents: order_id * 100u64 }
        }?
        if r.wait_for<bool>("approve", "Refund ${order.cents} cents?")? {
            let key = r.key("pay")
            r.step<Receipt>("pay") {
                Receipt.Paid { cents: order.cents, key }
            }?
        } else {
            Receipt.Refused
        }
    }?
}
```

On the first call:

1. `load` runs and writes its result to the log.
2. `wait_for` finds no `"approve"` entry and fails with `bloody.Error.Waiting { name: "approve", ask: "Refund 4200 cents?" }`.
3. The run closes its storage lock cleanly. Zero threads or timers remain active.

Record the human decision, then call `process_refund` again:

```blood
provide { bloody.Storage.Memory } {
    let _ = bloody.answer("refund-42", "approve", true)?
    let receipt = process_refund("refund-42", 42)?
    assert receipt == Receipt.Paid { cents: 4200, key: "refund-42/pay" }
}
```

On the second call, `load` and `approve` return their saved entries immediately, and only `pay` executes.

## 3. Your first durable agent

An `Agent` is plain data. Tools are variants of a single enum deriving `std.Json` and `ai.Toolset`; exhaustive `match` guarantees every variant is handled:

```blood
@derive(Copy, std.Json, ai.Toolset)
enum SupportTool {
    /// Look up an order total in cents.
    LookupOrder { id: u64 },
    /// Request a refund for an order.
    RefundOrder { id: u64, cents: u64 },
}

let agent = bloody.agents.Agent {
    name: "support",
    instructions: "You help customers with orders and refunds.",
}

let reply = bloody.run<str>("ticket-7") { r =>
    agent.generate<SupportTool>(r, model, "Please refund order 7.") { move tool =>
        match tool {
            .LookupOrder { id } => ai.Output { text: "order $id: 2500 cents" },
            .RefundOrder { id, cents } => {
                if r.wait_for<bool>("refund-$id", "Approve refund of $cents cents?")? {
                    ai.Output { text: "refunded $cents cents for order $id" }
                } else {
                    ai.Output { text: "refund refused", failed: true }
                }
            },
        }
    }?
}?
```

Every model turn (`support/0`, `support/1`, ...) and every tool result (`support/0/<call_id>`) is saved as a step. Calling `bloody.run` with `"ticket-7"` after `bloody.answer("ticket-7", "refund-7", true)` resumes straight from the approved tool call without re-calling the model for earlier turns.

## 4. Test offline with `ai.Fake`

Script deterministic model events in your `<package>/tests/*_tests.blood` file:

```blood
let script: Vec<Vec<ai.Event>> = [
    [.Text { text: "All sorted." }, .Done { stop: .End, usage: ai.Usage { input: 5, output: 3 } }],
]
provide { bloody.Storage.Memory, ai.Fake(move script) } {
    let model = ai.anthropic("demo-model", "offline-key")
    let out = bloody.run<str>("demo-1") { r =>
        agent.ask(r, model, "Hello")?
    }?
    assert out == "All sorted."
}
```

## Next steps

- [Runs and Logs](../core-concepts/runs-and-logs.md) — Understand replay, linearity, and idempotency keys
- [Agents Overview](../agents/overview.md) — Streaming, parallel tools, and structured output
- [HTTP and SSE](../serving-and-deployment/http-and-sse.md) — Expose runs via `bloody.serve`
