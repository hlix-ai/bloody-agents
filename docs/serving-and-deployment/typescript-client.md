# TypeScript Client

`@bloody-agents/client` (`packages/client-ts`) is a zero-dependency TypeScript and ESM client SDK for `bloody-agents` HTTP and Server-Sent Events endpoints. It runs directly in Node.js 18+ and modern browsers with no build step required.

See [`packages/client-ts/README.md`](../../packages/client-ts/README.md) for the package README.

## Basic usage

```js
import { BloodyClient, BloodyClientError } from "@bloody-agents/client";

const client = new BloodyClient({
  baseUrl: "https://your-service.example",
  token: process.env.BLOODY_TOKEN,
});

const health = await client.health();
// { status: "ok" }

const reply = await client.run("run-1", "Summarize the report");
// { id: "run-1", status: "done", output: "..." }
// or { id: "run-1", status: "waiting", step: "approve", ask: "..." }

if (reply.status === "waiting" && reply.step) {
  await client.answer(reply.id, reply.step, { approved: true });
}
```

## Streaming and automatic reconnection

`stream()` calls `POST /runs/:id/stream`. If the connection closes or errors before a terminal event (`done`, `waiting`, or `error`) and an event `id` has been received, it automatically reconnects via `GET /runs/:id/watch` with the `Last-Event-ID` header up to `maxReconnects` times (default: `3`):

```js
for await (const event of client.stream("run-1", "Draft release notes", { maxReconnects: 3 })) {
  console.log(event.id, event.event, event.data);
}
```

To resume watching directly from a known log offset:

```js
for await (const event of client.watch("run-1", 4)) {
  console.log(event.id, event.event, event.data);
}
```

## API surface

| Export / Method | Signature | HTTP Route |
| --- | --- | --- |
| `new BloodyClient(opts)` | `{ baseUrl, token?, fetch? }` | — |
| `health()` | `Promise<{ status: string }>` | `GET /health` |
| `run(id, body?)` | `Promise<RunReply>` | `POST /runs/:id` |
| `answer(id, step, value)` | `Promise<RunReply>` | `POST /runs/:id/answer` (`{ step, value: JSON.stringify(value) }`) |
| `watch(id, from?, options?)` | `AsyncGenerator<SseEvent>` | `GET /runs/:id/watch` (`?from=` and `Last-Event-ID`) |
| `stream(id, body?, options?)` | `AsyncGenerator<SseEvent>` | `POST /runs/:id/stream` (reconnects via `watch`) |
| `parseSse(readable)` | `AsyncGenerator<SseEvent>` | Parses `id`, `event`, and multiline `data` across arbitrary chunk boundaries |
| `BloodyClientError` | `extends Error` (`status`, `body`) | Thrown on HTTP `>= 400` responses |

## Testing

```sh
node --test packages/client-ts/tests/client.test.mjs
```

## Next steps

- [HTTP and SSE](http-and-sse.md) — Server-side routes, status codes, and `Auth`
- [Cloudflare and Edge](cloudflare-and-edge.md) — Deploy endpoints with `bloody.workers`
- [Feature Matrix](../features.md) — Compare with the roadmap
