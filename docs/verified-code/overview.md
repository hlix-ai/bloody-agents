# Verified Code Overview

`bloody.verified` is a compiler, linter, and test gate for Blood code written by models. It produces an unforgeable `Verified` value **only** after `blood check`, `blood lint`, and `blood test` all pass inside an isolated package declaring `caps: []` and `test_caps: []`.

## Why `Verified` cannot be forged

From `packages/verified/verified.blood`:

```blood
/// Code that the compiler, the linter and its own tests accepted.
pub struct Verified { priv files: Vec<File>, priv tests: u64 }

pub fn Verified.files(v: Verified) -> view Vec<File> { v.files }
pub fn Verified.tests(v: Verified) -> u64 { v.tests }
```

Because `files` and `tests` are `priv`, no code outside `bloody.verified` can construct a `Verified` value directly. Downstream APIs that accept `Verified` know the compiler, linter, and test suite accepted those exact files.

## Gate API

```blood
@derive(Eq, Show, std.Json)
pub struct File { pub path: str, pub text: str }

@derive(Eq, Show)
pub enum Refused {
    BadPath { path: str },
    Check { why: str },
    Lint { why: str },
    Tests { why: str },
    Gate { why: str },
}

pub fn verify(blood: str, files: Vec<File>) -> Verified
    needs { std.sys.Env, std.sys.Fs, std.sys.Process } fails { Refused }

pub fn verify_default(files: Vec<File>) -> Verified
    needs { std.sys.Env, std.sys.Fs, std.sys.Process } fails { Refused }
```

`verify_default` reads `BLOOD_UNDER_TEST` if set, otherwise falls back to `blood` on `PATH`.

## Code-mode bundles (`Program`)

`packages/verified/program.blood` wraps verification in a named bundle returning both the unforgeable `Verified` value and a JSON-serializable summary:

```blood
@derive(Eq, Show, std.Json)
pub struct Program { pub name: str, pub files: Vec<File> }

@derive(Eq, Show, std.Json)
pub struct ProgramResult { pub name: str, pub tests: u64, pub file_count: u64 }

pub fn Program.verify_and_describe(prog: Program, blood: str) -> (Verified, ProgramResult)
    needs { std.sys.Env, std.sys.Fs, std.sys.Process } fails { Refused }

pub fn Program.verify_default(prog: Program) -> (Verified, ProgramResult)
    needs { std.sys.Env, std.sys.Fs, std.sys.Process } fails { Refused }
```

## What the gate enforces

1. **Non-empty package:** Rejects an empty `files` vector with `Refused.Tests`.
2. **Flat, safe filenames:** Every `path` must end in `.blood`, contain no `/` or `\`, and not be `package.blood` or `workspace.blood`. Violations fail with `Refused.BadPath`.
3. **Zero capabilities:** Writes this manifest into a temporary directory:
   ```blood
   Package {
       name: "generated"
       caps: []
       test_caps: []
   }
   ```
   Generated files may name services in function signatures, but they cannot provide or grant any real capability.
4. **Check, lint, test (60s timeout each):** Runs `blood check`, `blood lint`, and `blood test`. Any failure returns `Refused.Check`, `Refused.Lint`, or `Refused.Tests` carrying the compiler or test output verbatim so the model can read and repair it.
5. **Test count check:** Parses the passing test count from `blood test` output (`verified.tests()`).

## Sandbox interface and scoped file helpers (`bloody.sandbox`)

`bloody.sandbox` (`packages/sandbox`, `caps: [.Clock, .Fs, .Scheduler, .Stdio]`) defines a command-execution capability interface and workspace-scoped filesystem helpers for agents:

```blood
@derive(Eq, Show, std.Json)
pub struct ExecRequest {
    pub command: str
    pub args: Vec<str> = []
    pub cwd: str = ""
    pub timeout_ms: u64 = 30_000
}

@derive(Eq, Show, std.Json)
pub struct ExecOutput {
    pub code: i64
    pub stdout: str
    pub stderr: str
}

@derive(Eq, Show)
pub enum SandboxError {
    Denied { why: str },
    NotFound { path: str },
    Io { why: str },
}

pub shareable service Sandbox {
    fn exec(req: ExecRequest) -> ExecOutput fails { SandboxError }
}
```

Built-in layers:

- `Sandbox.DenyAll` — rejects every `exec` call with `SandboxError.Denied`.
- `Sandbox.Memory(outputs: Map<str, ExecOutput>)` — returns preconfigured outputs keyed by `req.command` and denies any unlisted command.

Workspace-scoped file helpers reject empty paths, leading `/`, NUL bytes, `\`, and `..` path segments (failing with `SandboxError.Denied`):

| Function | Signature | Behavior |
| --- | --- | --- |
| `resolve_scoped` | `resolve_scoped(root: str, rel: str) -> str fails { SandboxError }` | Validates `rel` and joins it onto `root` |
| `read_scoped` | `read_scoped(root: str, rel: str) -> str needs { std.sys.Fs } fails { SandboxError }` | Reads UTF-8 file contents at `rel` under `root` |
| `write_scoped` | `write_scoped(root: str, rel: str, content: str) needs { std.sys.Fs } fails { SandboxError }` | Creates missing parent directories and writes UTF-8 `content` |
| `list_scoped` | `list_scoped(root: str, rel: str) -> Vec<str> needs { std.sys.Fs } fails { SandboxError }` | Lists entry names in `rel` under `root` (pass `""` or `"."` to list `root`) |

If the operating system denies a read, write, or directory listing (`EACCES` or `EPERM`), the helper returns `SandboxError.Denied` with the path and the system message.

## Iterative repair loop

`examples/verified-coder/main.blood` wraps `verify_default` inside a durable `bloody.run` loop: each attempt asks the model for a structured `Candidate` (`files: Vec<CandidateFile>`), passes it through the gate, and feeds any `Refused` message back into the next prompt until it gets a `Verified` result or hits `max_attempts`.

Because each attempt uses a unique agent name (`"coder-$attempt"`), a crash midway through repair resumes cleanly from the last generated candidate.

## Security and runtime boundaries

- `bloody.verified` checks types, lints, runtime `requires`/`ensures` contracts, and tests — **not** product intent.
- Blood is pre-alpha; untrusted generated code should still run inside an OS or container sandbox.
- Cloudflare Workers cannot spawn the Blood compiler subprocess, so `bloody.verified` runs natively or behind a remote build service.

## Next steps

- [Skills and Goals](../agents/skills-and-goals.md) — Generalised evaluation and repair loops
- [Capabilities and Layers](../core-concepts/capabilities-and-layers.md) — How `caps: []` constrains packages
- [Feature Matrix](../features.md) — Full feature matrix
