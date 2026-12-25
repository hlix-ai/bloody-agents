# Runs and Logs

A run is an append-only log. Every step result, model response, tool output, graph transition, signal, and human answer is encoded as JSON and written as one numbered entry before the next step runs.

## `Run` as a linear struct

In `packages/core/run.blood`, `Run` is declared as a `linear struct`:

```blood
pub linear struct Run { pub id: str, priv state: std.sync.Mutex<State> }
```

Linearity guarantees the open storage lock is released on every exit path — normal return, early `return`, or propagated error. `bloody.run` enforces this immediately after opening the log:

```blood
pub fn run<T>(id: str, body: Run -> T fails E) -> T needs { Storage } fails { Error, E } {
    let r = open(id)?
    defer close(move r)
    body(r)?
}
```

You never call `open` or `close` manually when driving a run through `bloody.run`.

## Core invariants

Four rules keep replay safe across crashes and concurrent requests:

1. **All nondeterministic or external work goes inside a step.** Model calls, HTTP calls, tool executions, clocks, and random numbers placed outside a step execute again on every replay.
2. **Step names must be unique within a run.** Reading the same step name twice during one replay fails with `bloody.Error.SameName { step }`. Include loop indices (e.g. `"send/$i"`), or wrap sub-flows in `r.child("sub")`.
3. **One external side effect per step.** Save immediately after each side effect so a failure on the second effect does not repeat the first.
4. **Pass `r.key(step)` to idempotent services.** If a process crashes *after* an external call succeeds and *before* `Storage.append` commits the entry, the next request re-runs that step. `r.key(step)` returns `"${r.id}/${scoped_name(r, step)}"`, which stays identical on every retry so a payment processor or external API can deduplicate it.

## Low-level `saved` and `save`

Most code uses `r.step`, `r.retry`, or `r.step_with`. When a failing function parameter cannot be invoked inside another closure in Blood (which would trigger `UseUninit`), use `r.saved` and `r.save` directly:

```blood
pub fn Run.saved<T: std.Json>(r: Run, name: str) -> Option<T> fails { Error }
pub fn Run.save<T: std.Json>(r: Run, name: str, value: T) needs { Storage } fails { Error }
```

`bloody.agents` uses this exact pattern in its agent loop, and `Run.graph` uses it to save each state transition.

## Error model

`bloody.Error` models both control pauses and fault conditions explicitly:

| Variant | Meaning |
| --- | --- |
| `Waiting { name, ask }` | Not a failure: the run paused at `wait_for` until `bloody.answer` records a value |
| `SameName { step }` | Two steps within one replay attempted to use the same scoped step name |
| `Unreadable { step, why }` | A log entry failed JSON decoding for the requested type or `Entry` envelope |
| `TooManyMoves { graph }` | A `Run.graph` loop exceeded `max_moves` |
| `TimedOut { step, elapsed_ms, limit_ms }` | A `Run.step_with` call exceeded its `timeout_ms` budget |
| `Storage { error }` | Wraps `bloody.Storage.Error` (`Busy`, `Conflict`, `Failed { why }`) |

When matching errors with `catch`, always use full enum paths (for example `bloody.Storage.Error.Busy`) and end with `_ => ?` to re-propagate unmatched errors.

## Log entry format and backwards compatibility

Each line appended to `bloody.Storage` is a versioned JSON envelope:

```blood
@derive(std.Json)
priv struct Entry { v: u64 = 1, step: str, out: str }
```

Here `out` is itself JSON-encoded so the log reader can index step names without knowing every step's concrete type upfront. An example frozen fixture from `packages/core/old_runs/v1_refund.jsonl`:

```json
{"v":1,"step":"load","out":"{\"cents\":4200}"}
{"v":1,"step":"approve","out":"true"}
{"v":1,"step":"pay","out":"{\"Paid\":{\"cents\":4200,\"key\":\"refund-42/pay\"}}"}
```

Runs can remain paused for weeks while your application ships new versions. Never modify an existing `v` entry format in place; add a new version number while retaining decoders for previous versions, and keep existing fixtures in `packages/core/old_runs/` untouched.

## Scaling limits to design around

- Opening a run reads its entire log into a `Map<str, str>`. Keep each run scoped to a single task or request lifecycle.
- For long-running conversations across many turns, store history in `bloody.agents.Thread` and bound context sent to the model with `Window`.

## Next steps

- [Capabilities and Layers](capabilities-and-layers.md) — How `needs`, `provide`, and `layer` replace global singletons
- [Storage Overview](../storage/overview.md) — Single-writer guarantees and the `verify.Model` proof
- [Workflows Overview](../workflows/overview.md) — Step combinators, child scopes, and forking
