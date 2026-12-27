# Installation

After the initial dependency fetch, you can build and test the workspace offline.

## Requirements

- **[Blood 0.0.24](https://github.com/anomalyco/blood/releases/tag/v0.0.24)** — `workspace.blood` pins this compiler. If you already have Blood on macOS or Linux, run `blood toolchain install 0.0.24` to install it alongside your default version.
- **No API key required** to check, lint, test, or run any of the five included examples. Models are simulated with `ai.Fake` from [Type O](https://github.com/oorestisime/type-o) (`b00f02506e10f2ee028bcda2f06c4b6ded5f6430`).
- **Node.js 18+** (optional) — Only needed if you run the `@bloody-agents/client` tests or Cloudflare Workers tooling (`workerd` / `wrangler`).

## Clone and verify

```sh
git clone --branch v0.2.0 https://github.com/hlix-ai/bloody-agents.git
cd bloody-agents
blood pkg fetch
blood check
blood test
```

When linting a single package, always pass its path so Blood does not also lint external dependencies:

```sh
blood lint packages/core
blood lint packages/agents
blood lint packages/serve
```

## Useful workspace commands

| Task | Command |
| --- | --- |
| Check the workspace | `blood check` |
| Lint one package | `blood lint packages/<name>` |
| Run all tests | `blood test` |
| Test one package | `blood test packages/core` |
| Test by name substring | `blood test -k 'waits for a person'` |
| Inspect exported signatures | `blood map --sig packages/core` |
| Read one definition | `blood show bloody.Run.step` |
| Refresh lock file after editing `package.blood` | `blood pkg lock` |
| Read language documentation | `blood guide`, then `blood guide list` |

## Test directory convention

Every package and example places its tests in `<package>/tests/*_tests.blood`:

```text
packages/core/
  package.blood
  run.blood
  graph.blood
  storage.blood
  telemetry.blood
  old_runs/
    v1_refund.jsonl
  tests/
    compat_tests.blood
    graph_tests.blood
    order_tests.blood
    run_tests.blood
    telemetry_tests.blood
```

Blood runs `*_tests.blood` files in the test batch and excludes them from production and WebAssembly builds. Because tests share namespace scope with production code in their package, give test functions descriptive sentence names and keep private helper structs uniquely named across test files.

## Using `bloody-agents` in another project

Run this command from the directory containing your app's `package.blood`. The core package provides durable workflows without Type O or HTTP dependencies.

```sh
blood pkg add github:hlix-ai/bloody-agents@v0.2.0 --name bloody --path packages/core --caps Clock,Scheduler,Stdio
```

For file-backed storage, also add `bloody.file`. This package needs filesystem access.

```sh
blood pkg add github:hlix-ai/bloody-agents@v0.2.0 --name bloody.file --path packages/file --caps Clock,Fs,Scheduler,Stdio
```

Blood records the Git tag and package path in `package.blood` and the resolved commit in `package.lock`. Commit both files.

When adding `bloody.agents`, include the `ai` dependency capabilities granted through your workspace `grants` table (see `workspace.blood` in the repository root for the exact `ai`/`http` grant entries).

## Next steps

- [Quickstart](quickstart.md) — Walk through your first durable run and agent
- [Capabilities and Layers](../core-concepts/capabilities-and-layers.md) — Understand `caps`, `grants`, and `provide`
- [Home](../index.md) — Back to documentation index
