# Capabilities and Layers

Instead of global mutable registries, dependency-injection containers, or hidden environment lookups, `bloody-agents` uses Blood's native capability and effect system: `caps`, `grants`, `needs`, `provide`, and `layer`.

## Auditing powers with `caps` and `grants`

Every package declares the system capabilities it is allowed to use in `package.blood`. `bloody` declares only the clock, scheduler and console output that `step_with`, `sleep_until`, `all` and `Telemetry.Console` use, and packages built on it declare the same three:

```blood
// packages/core/package.blood
Package {
    name: "bloody"
    caps: [.Clock, .Scheduler, .Stdio]
    test_caps: [.Scheduler]
    test_deps: [Dep { name: "verify", source: .Blood, caps: [] }]
}
```

```blood
// packages/serve/package.blood
Package {
    name: "bloody.serve"
    caps: [.Clock, .Scheduler, .Stdio]
    deps: [Dep { name: "bloody", caps: [.Clock, .Scheduler, .Stdio] }]
}
```

Note one important Blood rule: **`caps: []` prevents a package from *providing* a capability, not from declaring `needs`.** For example, `fn f() needs { std.sys.Fs }` compiles inside a `caps: []` package, while `provide { std.sys.SystemFs }` fails to compile. Only packages whose `package.blood` explicitly lists `.Fs` (such as `bloody.file`) or workspaces granting transitive powers in `workspace.blood` (`grants: [...]`) can wire the real implementation.

## Services used across `bloody-agents`

| Concern | Service | Built-in `layer` implementations |
| --- | --- | --- |
| Run persistence | `bloody.Storage` | `Storage.Memory`, `bloody.file.Files(dir)`, `bloody.workers.WorkerStorage` |
| Models | `ai.Models` | Type O providers (`ai.Live`, `ai.Fake`, `ai.Retry`), plus `Redact`, `Budget`, `Cached`, `Observe` |
| Observability | `bloody.Telemetry` | `Telemetry.Noop` (default), `Telemetry.Memory`, `Telemetry.Console`, `Telemetry.Trace` |
| HTTP Auth | `bloody.serve.Auth` | `Auth.AllowAll(id)`, `Auth.Bearer(tokens)` |
| Workers host | `bloody.workers.Bridge` | `bloody.workers.wasm.JsBridge` (or test fakes) |

If a function declares `needs { bloody.Storage, ai.Models }`, omitting either service from an enclosing `provide` block is a compile error.

## Composing layers with `provide`

Layers stack cleanly from bottom (innermost implementation) to top (outermost wrapper). In this snippet from `examples/eval-suite/main.blood`, `Observe`, `Budget`, and `Redact` wrap `ai.Fake` inside one `provide` block:

```blood
provide {
    bloody.Storage.Memory,
    bloody.Telemetry.Memory,
    ai.Fake(move eval_script),
    bloody.agents.Observe,
    bloody.agents.Budget(10),
    bloody.agents.Redact(["sk-demo-secret", "tok-999"]),
} {
    let model = ai.anthropic("eval-model", "offline-key")
    let reply = bloody.run<str>("eval-run-1") { r =>
        agent.ask(r, model, "Summarize order-42 using token tok-999.")?
    }?
}
```

When writing your own `layer`, keep three Blood constraints in mind:

- **`let` bindings inside a `layer` require explicit type annotations:**
  ```blood
  let used: std.sync.Mutex<u64> = std.sync.Mutex.new(0u64)
  ```
- **`Mutex.with` does not propagate failures.** Compute a plain value inside the closure and call `fail` outside it.
- **Closure types cannot list `needs`.** Error sets on closure types use `fails E` or return `Result<T, E>` (as in `bloody.serve.dispatch` and `Run.retry`).

## Replacing real services in tests

Prefer real in-memory implementations over ad-hoc mocks:

| Production layer | Test layer |
| --- | --- |
| `bloody.file.Files(dir)` + `std.sys.SystemFs` | `bloody.Storage.Memory` or `Files(dir)` + `std.sys.MemFs` |
| `ai.Live` | `ai.Fake(move script)` |
| `bloody.Telemetry.Console` | `bloody.Telemetry.Memory` |
| (Fault injection) | `bloody.testkit.DieAfter(n)` wrapping any `bloody.Storage` |

## Next steps

- [Guardrails and Layers](../agents/guardrails-and-layers.md) — Inspect `Redact`, `Budget`, `Cached`, and `Observe`
- [Storage Overview](../storage/overview.md) — Implement and verify a custom `bloody.Storage` layer
- [Verified Code](../verified-code/overview.md) — How `caps: []` sandboxes model-generated Blood packages
