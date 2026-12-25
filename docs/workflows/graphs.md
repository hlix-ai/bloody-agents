# Graphs

Use `Run.graph` when explicit state transitions matter — or when a workflow can loop back to an earlier node. Every move is saved as a step (`"$name/$i"`), and `max_moves` guarantees termination.

## Signature

From `packages/core/graph.blood`:

```blood
pub fn Run.graph<N: std.Json>(
    r: Run,
    name: str,
    move start: N,
    max_moves: u64,
    next: N -> Option<N> fails E,
) -> N needs { Storage } fails { Error, E }
```

- Returns the terminal node once `next` returns `.None`.
- Saves each transition `Option<N>` under `"$name/0"`, `"$name/1"`, and so on.
- Fails with `bloody.Error.TooManyMoves { graph: name }` if the graph still has not returned `.None` after `max_moves` transitions.

## Example: order fulfilment graph

From `examples/durable-workflow/main.blood`:

```blood
@derive(Copy, Eq, Hash, Show, std.Json)
pub enum OrderState {
    Validate { order_id: u64, cents: u64 },
    Checks { order_id: u64, cents: u64 },
    Approval { order_id: u64, cents: u64 },
    Charge { order_id: u64, cents: u64 },
    Completed { order_id: u64, cents: u64 },
    Rejected { order_id: u64 },
}

let final_state = bloody.run<OrderState>(run_id) { r =>
    r.graph<OrderState>("fulfill", .Validate { order_id, cents }, 12) { node =>
        match node {
            .Validate { order_id: id, cents: amount } => {
                if id == 0u64 || amount == 0u64 {
                    .Some(.Rejected { order_id: id })
                } else {
                    .Some(.Checks { order_id: id, cents: amount })
                }
            },
            .Checks { order_id: id, cents: amount } => {
                let passed = r.all<bool>("checks", 2) { i =>
                    if i == 0u64 { fraud_check(amount) } else { inventory_check(id) }
                }?
                if passed[0] && passed[1] {
                    if amount >= 5000u64 {
                        .Some(.Approval { order_id: id, cents: amount })
                    } else {
                        .Some(.Charge { order_id: id, cents: amount })
                    }
                } else {
                    .Some(.Rejected { order_id: id })
                }
            },
            .Approval { order_id: id, cents: amount } => {
                if r.wait_for<bool>("approve", "Approve order $id for $amount cents?")? {
                    .Some(.Charge { order_id: id, cents: amount })
                } else {
                    .Some(.Rejected { order_id: id })
                }
            },
            .Charge { order_id: id, cents: amount } => {
                let key = r.key("charge")
                let _ = r.step<str>("charge") { "charged:$id:$amount:$key" }?
                .Some(.Completed { order_id: id, cents: amount })
            },
            .Completed { .. } | .Rejected { .. } => .None,
        }
    }?
}?
```

Exhaustive `match` over `OrderState` ensures every state has a defined transition. Adding a new variant without handling it fails to compile.

## Important rule for cyclic graphs

If a graph visits the same node variant more than once (for example, retrying `.Approval` after feedback), any inner `r.step` or `r.wait_for` called inside that node must include a unique identifier (such as a counter field on the node itself) so it does not trip `Error.SameName`.

## Visualising graphs with `verify.Statechart`

Annotate your node enum with `@derive(verify.Statechart)` when using Blood's `verify` package to render state transitions as a Mermaid diagram directly from the enum definition.

## Next steps

- [Workflows Overview](overview.md) — Linear steps, retries, `each`, `all`, and `fork`
- [Scheduling and Signals](scheduling-and-signals.md) — Signals, pauses, and planned sleep/schedules
- [Storage Overview](../storage/overview.md) — How graph transitions are persisted atomically
