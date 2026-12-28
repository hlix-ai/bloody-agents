# Contributing

Thank you for contributing to `bloody-agents`. See [ARCHITECTURE.md](ARCHITECTURE.md) for the design overview and [AGENTS.md](AGENTS.md) for technical repository rules.

## Getting started

1. Install [Blood 0.0.25](https://github.com/anomalyco/blood/releases/tag/v0.0.25), the version pinned in `workspace.blood`. If you already have Blood on macOS or Linux, run `blood toolchain install 0.0.25`.
2. Clone the repository and run the checks:

```sh
git clone https://github.com/hlix-ai/bloody-agents.git
cd bloody-agents
blood pkg fetch
blood check
blood test
```

No API key or external account is required. If tests fail on a clean checkout, please open an issue.

For changes to the TypeScript client SDK (`packages/client-ts`), run:

```sh
cd packages/client-ts
npm test
```

## Submitting a change

1. For changes larger than a small fix, open an issue first to confirm scope.
2. Add a failing test under `<package>/tests/*_tests.blood`.
3. Implement the fix or feature.
4. Run the verification commands (or `./scripts/verify.sh` for the full workspace check including examples, JS tests, and Wasm build/probe):

```sh
blood check
blood lint packages/<name>
blood test
```

5. Commit in small steps using [conventional commits](https://www.conventionalcommits.org), such as `fix: close the log when a step fails`.
6. Open a pull request describing the user-facing change and the checks you ran.

Changes are reviewed for correctness, necessity, and simplicity. Short, focused pull requests are easiest to review.

## Adding a storage plug-in

A storage plug-in implements three functions: `open`, `append`, and `close`.

1. Create `packages/<name>` with a `package.blood` declaring only the capabilities it needs.
2. Implement a `layer` for `bloody.Storage` (or a `bloody.sql.SqlDriver` if targeting a SQL database).
3. Run the shared conformance suite in `packages/<name>/tests/`:

```blood
test "my storage keeps every rule" {
    provide { MyStorage("runs") } { bloody.testkit.storage()? }
}
```

4. Ensure these guarantees (the conformance suite cannot verify every deployment failure mode):
   - `append` checks the expected sequence index and writes **atomically**. Reading first and writing second allows concurrent writers to both succeed.
   - Stale locks can be recovered safely when a writer dies (either automatically or via an explicit unlock function).
   - Run IDs are treated as untrusted input and encoded or parameterized before being used in paths or queries.
5. Document concurrency behavior, recovery, and storage cost in `packages/<name>/README.md`.

Storage backends that cannot enforce single-writer atomic appends (such as eventually consistent key-value stores) are not suitable for run logs.

## Other contributions

| Contribution | Approach |
| --- | --- |
| Model provider | Contribute to [Type O](https://github.com/oorestisime/type-o) so all Blood projects benefit |
| Model filter, guardrail, or fallback | Add a `layer` wrapping `ai.Models` |
| SQL backend | Implement `bloody.sql.SqlDriver` for `PostgresStorage` or `D1Storage` |
| Trace exporter | Implement `bloody.otel.SpanExporter` |
| Vector store or embedder | Implement `bloody.search.Vectors` or `bloody.search.Embedder` |
| Sandbox backend | Implement `bloody.sandbox.Sandbox` |
| MCP transport | Implement `bloody.mcp.McpTransport` |
| Runtime host or deployer | Add an adapter under `packages/workers/deployers/` or a new host package without changing `packages/core` |
| Scorer | Add a pure function returning `0.0..=1.0` with passing and failing test cases |
| Example | Add a folder under `examples/` that runs offline with `ai.Fake` |

## Review standards

All contributions follow the same standards:

- You have read the change and can explain how it works.
- It passes `blood check`, `blood lint packages/<name>`, and `blood test`.
- Tests live in `<package>/tests/*_tests.blood` and fail without the change.
- Follow the conventions and Blood constraints documented in [AGENTS.md](AGENTS.md).

## Log compatibility

Runs may remain paused for days or weeks, so older logs must stay readable:

- Each entry carries a version field `v`. Format changes require a new version while retaining decoding support for older versions.
- `packages/core/old_runs/` stores fixture logs from previous formats (such as `v1_refund.jsonl`), verified by compatibility tests. Add new fixtures; never edit existing ones.

## Versioning

Before 1.0, minor releases may change public APIs. Document any migration steps in the release notes. Patch releases preserve API compatibility. Existing log entries remain readable across both.

The Blood packages share one version. For a release, update their `package.blood` versions and the installation examples together. Run `blood pkg lock` and `./scripts/verify.sh`, then open a release PR. After the merged commit passes CI, publish a [GitHub release](https://github.com/hlix-ai/bloody-agents/releases) with a `vX.Y.Z` tag on that commit. Blood resolves packages from the Git tag. A merge alone does not publish a release.

## Security

Do not open public issues for security vulnerabilities. Use **Report a vulnerability** in the repository's Security tab.

Blood's native TLS implementation is pre-alpha and has not been audited. On Cloudflare Workers and other edge hosts, outbound HTTPS terminates TLS via `fetch`. In native Blood programs, live model calls use Blood's native TLS stack.

## License

MIT. By contributing, you agree that your contribution is licensed under MIT.
