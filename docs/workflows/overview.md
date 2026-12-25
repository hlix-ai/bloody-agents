# Workflows Overview

Workflows in `bloody` are ordinary Blood control flow running inside `bloody.run`. There is no fluent builder DSL and no separate workflow state object: `if` and `match` branch, `loop` and `for` repeat, local variables hold values, and `return` exits early.

## Step combinators

All workflow primitives live in `packages/core/run.blood` and require `bloody.Storage` (with `step_with` also needing `std.sys.Clock` and `all` also needing `std.tasks.Tasks`):

| Method / Function | Signature | Behavior |
| --- | --- | --- |
| `bloody.run` | `run<T>(id, body)` | Opens the log, defers `close(move r)`, and runs `body(r)` |
| `r.step` | `r.step<T: std.Json>(name, work)` | Runs `work` once and saves the JSON result; replays return the saved value |
| `r.retry` | `r.retry<T: std.Json, E>(name, tries, work) -> Result<T, E>` | Retries up to `tries` (`requires tries > 0u64`), saving only the first `.Ok` |
| `r.step_with` | `r.step_with<T: std.Json, E>(name, opts, work) -> Result<T, E>` | Retries with `StepOptions { tries, timeout_ms }`; fails `Error.TimedOut` if elapsed time exceeds `timeout_ms` (`0` disables) |
| `r.child` | `r.child<T>(name, body)` | Prefixes nested step names with `name/` (composable recursively) |
| `r.each` | `r.each<A, T: std.Json>(name, items, work) -> Vec<T>` | Runs one saved step per item sequentially, named `"$name/$i"` |
| `r.all` | `r.all<T: std.Json + std.Portable + std.Clone>(name, count, work) -> Vec<T>` | Runs only unsaved indices concurrently via `std.tasks.par_map`, saving results in order as `"$name/$i"` |
| `r.key` | `r.key(step) -> str` | Returns stable idempotency key `"${r.id}/${scoped_name(r, step)}"` |
| `bloody.fork` | `fork(from_id, to_id, before_step) -> u64` | Copies entries from `from_id` strictly before `before_step` into `to_id` |

## Retries and timeouts

Because Blood closure types cannot list concrete `fails` sets, `Run.retry` and `Run.step_with` take `() -> Result<T, E>` and return `Result<T, E>`:

```blood
let fetched = r.step_with<str, str>(
    "fetch",
    bloody.StepOptions { tries: 3, timeout_ms: 5000 },
) {
    fetch_remote()
}?
```

- Only the first `.Ok(value)` is persisted to the log.
- If all attempts return `.Err(err)`, the run does **not** save an entry and returns `.Err(err)`.
- If total elapsed time across attempts exceeds `timeout_ms` (when `timeout_ms > 0`), `step_with` fails with `bloody.Error.TimedOut { step, elapsed_ms, limit_ms }`.

## Loops and child scopes

Always include the index (or wrap in `r.child`) inside loops so every step has a unique name:

```blood
let sent = r.each<str, bool>("notify", recipients) { email, _i =>
    send_email(email, r.key("notify"))?
}?

let report = r.child<str>("audit") { sub =>
    let raw = sub.step<str>("collect") { collect_logs()? }?
    sub.step<str>("summarize") { summarize(raw)? }?
}?
```

Inside `r.child("audit")`, those steps are logged as `"audit/collect"` and `"audit/summarize"`.

## Parallel fan-out with `r.all`

```blood
let passed = r.all<bool>("checks", 2) { i =>
    if i == 0u64 { fraud_check(amount) } else { inventory_check(id) }
}?
```

If `"checks/0"` was already saved before a crash, replay skips index `0` and dispatches only index `1` through `std.tasks.par_map`. Note that `r.all` requires `std.tasks.Tasks` (e.g. `std.tasks.PoolTasks` on native builds).

## Replay branching with `bloody.fork`

To branch a new run from an earlier point without altering the original log:

```blood
let copied = bloody.fork("refund-42", "refund-42-retry", "pay")?
```

`fork` copies every entry in `"refund-42"` appearing strictly before the step named `"pay"` into `"refund-42-retry"` and returns the number of copied entries. Running your workflow against `"refund-42-retry"` replays the copied prefix and executes `"pay"` afresh.

## Declarative JSON blueprints (`WorkflowSpec`)

When workflows are stored or edited as data, `packages/core/blueprint.blood` provides `WorkflowSpec`, `StepSpec`, and `BlueprintError`:

```blood
@derive(Eq, Show, std.Json)
pub enum StepSpec {
    Task { name: str, action: str, input: str = "" },
    Wait { name: str, ask: str },
    Sleep { name: str, until_ms: u64 },
    Branch {
        name: str,
        condition_step: str,
        equals: str,
        then_steps: Vec<StepSpec>,
        else_steps: Vec<StepSpec> = [],
    },
}

@derive(Eq, Show, std.Json)
pub struct WorkflowSpec { pub name: str, pub steps: Vec<StepSpec> }
```

- `WorkflowSpec.from_json(text)` decodes JSON, returning `BlueprintError.InvalidJson { why }` on parse errors.
- `WorkflowSpec.validate(spec)` checks that the workflow and every step (including nested branches) have non-empty, unique names (`EmptyName`, `EmptyWorkflow`, `DuplicateStep`).
- `WorkflowSpec.execute(spec, r, now_ms, on_task) -> Map<str, str>` validates and executes each step durably against `r`, saving `.Task` outputs via `r.saved`/`r.save`, pausing on `.Wait` (`r.wait_for`) and `.Sleep` (`r.sleep_until_at`), and branching on prior step outputs.

## Next steps

- [Graphs](graphs.md) — Explicit state machines with saved moves and `max_moves`
- [Scheduling and Signals](scheduling-and-signals.md) — `send`, `receive`, and planned `0.2` sleep/schedules
- [Runs and Logs](../core-concepts/runs-and-logs.md) — Replay invariants and log format
