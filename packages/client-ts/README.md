# `@bloody-agents/client`

Zero-dependency TypeScript and ESM client SDK for `bloody-agents` HTTP and Server-Sent Events endpoints. Works directly in Node.js 18+ and modern browsers with no build step required.

## Usage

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

## Streaming and Reconnection

`stream()` opens `POST /runs/:id/stream`. If the connection closes or errors before a terminal event (`done`, `waiting`, or `error`) and an event `id` has been received, it automatically reconnects via `GET /runs/:id/watch` with the `Last-Event-ID` header up to `maxReconnects` times (default: `3`).

```js
for await (const event of client.stream("run-1", "Draft release notes", { maxReconnects: 3 })) {
  console.log(event.id, event.event, event.data);
}
```

To resume watching directly from a known event offset:

```js
for await (const event of client.watch("run-1", 4)) {
  console.log(event.id, event.event, event.data);
}
```

## API

- `new BloodyClient({ baseUrl, token?, fetch? })`
  - `health(): Promise<{ status: string }>` — `GET /health`
  - `run(id: string, body?: string): Promise<RunReply>` — `POST /runs/:id`
  - `answer(id: string, step: string, value: unknown): Promise<RunReply>` — `POST /runs/:id/answer` sending `{ step, value: JSON.stringify(value) }`
  - `watch(id: string, from?: number, options?: { signal?: AbortSignal }): AsyncGenerator<SseEvent>` — `GET /runs/:id/watch` with `?from=` and `Last-Event-ID` when `from` is provided
  - `stream(id: string, body?: string, options?: { maxReconnects?: number, signal?: AbortSignal }): AsyncGenerator<SseEvent>` — `POST /runs/:id/stream` with automatic reconnect on premature close or stream error
- `parseSse(readable)` — async generator parsing SSE frames (`id`, `event`, multiline `data`) across arbitrary chunk boundaries.
- `BloodyClientError` — thrown on HTTP `>= 400` responses with `status` and `body` properties.

## Testing

```sh
node --test packages/client-ts/tests/client.test.mjs
```
