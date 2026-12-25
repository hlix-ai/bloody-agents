# AGENTS.md

For coding agents, and for people in a hurry. [ARCHITECTURE.md](ARCHITECTURE.md) says why things are the way they are. [CONTRIBUTING.md](CONTRIBUTING.md) says how to send a change.

> **Status: design.** `packages/` isn't here yet. These are the rules for writing it.

## Done means checked

You are done when these three pass. Not when the code looks right.

```sh
blood check
blood lint packages/<name>
blood test
```

- Say what you ran and what it printed. If something fails, say so and show it.
- Never weaken a check to make it pass: no deleted test, no looser `assert`, no silenced lint, no wider `caps`.
- New behaviour comes with a test that fails without it. Try that: break the code and watch the test fail.
- A bug fix starts with a test that shows the bug.

## Commands

Blood is pinned to 0.0.20 in `workspace.blood`.

| To | Run |
| --- | --- |
| Test one package while you work | `blood test packages/core` |
| Test by name | `blood test -k 'waits for a person'` |
| See what a file or package offers | `blood map --sig packages/core` |
| Read one definition | `blood show bloody.Run.step` |
| Learn the language | `blood guide`, then `blood guide list` |
| Update the lock file after editing `package.blood` | `blood pkg lock` |

`blood lint` without a path also lints the dependencies. Give it a path.

Don't write Blood from memory: it changes often, and it isn't Rust. Look it up with `blood guide <topic>` and `blood show`.

## Where things go

| Folder | Package | Rule |
| --- | --- | --- |
| `packages/core` | `bloody` | No dependencies. `caps: []`. No models, no JSON over HTTP, no Cloudflare |
| `packages/agents` | `bloody.agents` | May use `bloody` and Type O (`ai`) |
| `packages/verified` | `bloody.verified` | The gate for code a model wrote |
| `packages/serve` | `bloody.serve` | Requests and responses as plain values. No sockets |
| `packages/file` | `bloody.file` | A storage plug-in |
| `packages/workers` | `bloody.workers` | The only place with JavaScript, `extern service` and `@export` |
| `packages/testkit` | `bloody.testkit` | Tests that plug-ins run on themselves |
| `examples/` | | Each one runs with no API key |

A package may only declare names under its own name: `bloody.file` declares `bloody.file.*`. Break this and everything passes here, then fails in every project that installs it.

## Rules of a run

- Everything from outside goes in a step: models, tools, time, random numbers. Code between steps runs again on every request, so it must give the same result each time.
- A step name is unique in its run. In a loop, put the number in the name: `"send/$i"`.
- Save before you go on. Never do two things with outside effects in one step.
- Pass `r.key(step)` to any service that can refuse a copy, such as payments.
- Don't change how an entry is written without a new format number. Old runs must still open.
- No timers, no background tasks, no global state.
- A run ID comes from outside. Never use it as a file name or in SQL as it is.

## Blood traps

We hit each of these. The compiler's message doesn't always point at the cause.

- **A closure can't be stored.** Write it where it is used, as the last argument. That's why tools are an enum and workflows are code.
- **Don't call a failing function parameter inside another closure.** `r.step(name) { handle(x)? }` with `handle` as a parameter fails with `UseUninit`. Use `r.saved` and `r.save` instead.
- **A closure type can't list `needs`,** and its errors are only `fails E`.
- **A generic function can't catch `E`.** Let the error pass and catch it where its type is known.
- **`catch` wants full names:** `bloody.Storage.Error.Busy`, not `.Busy`. End with `_ => ?` to pass the others on.
- **`Mutex.with` doesn't pass failures on.** Return a value from it, then `fail` outside.
- **`let` in a layer needs its type:** `let left: std.sync.Mutex<u64> = std.sync.Mutex.new(n)`.
- **A test shares names with the code.** `test "half"` clashes with `fn half`, and two test files can't both have a `struct State`. Name a test with a sentence.
- **Something linear must be used up on every path.** Put `defer close(move r)` right after you open it.
- **`caps: []` stops code from taking a power, not from asking for one.** `fn f() needs { std.sys.Fs }` compiles. `provide { std.sys.SystemFs }` doesn't.
- **A package without tests fails `blood test`** with "no matching tests".

## Tests

- Use the real thing. The only fake we need is the model: `ai.Fake`. For storage use `Storage.Memory`, for files `std.sys.MemFs`.
- Test what a user sees, not how it is built.
- A change to runs, steps or storage also passes the crash test (`bloody.testkit.DieAfter`), and the model in `packages/core/order_tests.blood` says the same as the code.
- For a race, make the requests overlap for sure. A test that only might overlap proves nothing.
- "Proved" is for a `verify` result that says `Proved`. Random trials are "tested".

## Style

- Boring, short code. No options, layers or helpers that nobody asked for.
- `pub` on what users need, `priv` on the rest.
- A `///` comment says what the reader can't see from the name. One or two lines.
- An error says what happened and what to do next.
- Plain words in names and docs. Don't claim what we haven't run.

## Git

- Small commits that can be undone one by one. Conventional commits: `feat: save graph moves`, first line under 72 characters.
- No AI names and no "generated with" lines.
- Don't push, open a pull request or publish unless the person asked you to.
- No progress notes, plans or logs in the repository.

## Stop and ask

Ask before you add a dependency, widen `caps` or `grants`, change the format of a log entry, or change a public name.
