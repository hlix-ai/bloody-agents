# Contributing

Thank you for helping. You don't need to know Blood well: `blood guide` teaches the language, and the compiler explains its errors.

> **Status: design.** `packages/` isn't here yet. Right now the most useful thing is to read [ARCHITECTURE.md](ARCHITECTURE.md) and open an issue where you disagree.

## Start

1. Install Blood 0.0.20 from [its releases](https://github.com/anomalyco/blood/releases).
2. Get the code and run the tests:

```sh
git clone https://github.com/hlix-ai/bloody-agents.git
cd bloody-agents
blood test
```

You need no API key and no account. If the tests don't pass on a fresh copy, that's a bug: please open an issue.

## Send a change

1. For anything bigger than a small fix, open an issue first. It's sad to turn down finished work.
2. Write a test that fails.
3. Make it pass.
4. Run the three checks:

```sh
blood check
blood lint packages/<name>
blood test
```

5. Commit in small steps with [conventional commits](https://www.conventionalcommits.org), such as `fix: close the log when a step fails`.
6. Open a pull request. Say what changes for a user, and what you ran.

We look at three things: is it right, is it needed, and is it simple? A short change that does one thing gets in fastest.

## Add a storage

This is the best first contribution, and it's three functions.

1. Make `packages/<name>` with a `package.blood`. Give it only the powers it needs.
2. Write a layer for `bloody.Storage`: `open`, `append` and `close`.
3. Test it with the shared tests:

```blood
test "my storage keeps every rule" {
    provide { MyStorage("runs") } { bloody.testkit.storage()? }
}
```

4. Get these right. The shared tests can't see all of them:
   - `append` must check the entry number and write in **one** action. Reading first and writing after lets two requests win.
   - The lock must open by itself when its owner dies.
   - An ID can hold anything, such as `../x`. Encode it before you use it in a path or a query.
5. Say in its README what happens when two requests come at once, and what it costs.

A storage that can't promise one winner, such as Cloudflare KV, can't keep runs.

## Add something else

| To add | Do this |
| --- | --- |
| A model provider | Add it to [Type O](https://github.com/oorestisime/type-o), so everyone gets it |
| A filter or a limit for models | A layer that wraps `ai.Models` |
| A place to run, such as Deno | A new host package. The core doesn't change |
| A score | A function that returns a number from 0 to 1, and a test with a good and a bad answer |
| An example | A folder in `examples/` that runs with `ai.Fake` and shows one idea |

## Code written with AI

It's welcome, with the same rules as any other code.

- You read it and you can explain it. "The model wrote it" doesn't answer a review question.
- It passes the same checks. That's what they are for.
- Point your agent at [AGENTS.md](AGENTS.md). It has the traps that models fall into.

## Old runs must still open

People will have runs that wait for weeks. So:

- Each log entry has a format number. A new format gets a new number, and the old one is still read.
- `packages/core/old_runs/` keeps real logs from each release, and a test opens all of them. Add to it, never edit it.

## Versions

Before 1.0, a minor version (0.1 to 0.2) may change the API, and the changelog says how to move. A patch version never does. Log entries stay readable in both.

## Security

Please don't open a public issue. Use **Report a vulnerability** in the Security tab of the repository.

Blood's own TLS hasn't been audited. On Cloudflare we don't use it. In a normal Blood program, model calls do use it, so don't send anything over it that you can't afford to leak.

## License

MIT. By sending a change, you agree that it has the same license.
