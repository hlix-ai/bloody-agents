import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { BloodyClient, BloodyClientError, parseSse } from "../src/index.js";

const enc = new TextEncoder();

function streamFromChunks(chunks, errorAfter) {
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i < chunks.length) {
        const chunk = chunks[i++];
        controller.enqueue(typeof chunk === "string" ? enc.encode(chunk) : chunk);
        return;
      }
      if (errorAfter) {
        controller.error(errorAfter);
      } else {
        controller.close();
      }
    },
  });
}

async function collect(iterable) {
  const items = [];
  for await (const item of iterable) {
    items.push(item);
  }
  return items;
}

describe("BloodyClient", () => {
  it("strips trailing slashes and calls GET /health", async () => {
    const calls = [];
    const client = new BloodyClient({
      baseUrl: "https://example.test///",
      fetch: async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ status: "ok" }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    const reply = await client.health();
    assert.deepEqual(reply, { status: "ok" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://example.test/health");
    assert.equal(calls[0].init.method, "GET");
    assert.equal(calls[0].init.headers.Authorization, undefined);
  });

  it("injects Bearer Authorization header when token is set", async () => {
    const calls = [];
    const authValue = ["demo", "bearer", "value"].join("-");
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      token: authValue,
      fetch: async (url, init) => {
        calls.push({ url, init });
        return new Response(JSON.stringify({ status: "ok" }), { status: 200 });
      },
    });

    await client.health();
    assert.equal(calls[0].init.headers.Authorization, `Bearer ${authValue}`);
  });

  it("returns parsed JSON for 200 done, 202 waiting, and 202 sleeping", async () => {
    const responses = [
      { status: 200, body: { id: "r1", status: "done", output: "complete" } },
      { status: 202, body: { id: "r2", status: "waiting", step: "approve", ask: "Ship it?" } },
      { status: 202, body: { id: "r3", status: "sleeping", step: "delay" } },
    ];
    let index = 0;
    const calls = [];

    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async (url, init) => {
        calls.push({ url, init });
        const next = responses[index++];
        return new Response(JSON.stringify(next.body), {
          status: next.status,
          headers: { "content-type": "application/json" },
        });
      },
    });

    assert.deepEqual(await client.run("r1", "hello"), responses[0].body);
    assert.deepEqual(await client.run("r2", "deploy"), responses[1].body);
    assert.deepEqual(await client.run("r3"), responses[2].body);
    assert.equal(calls[0].url, "https://example.test/runs/r1");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.body, "hello");
    assert.equal(calls[2].init.body, "");
  });

  it("encodes run IDs in URL paths", async () => {
    let seenUrl = "";
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async (url) => {
        seenUrl = url;
        return new Response(JSON.stringify({ id: "a/b c", status: "done", output: "ok" }), {
          status: 200,
        });
      },
    });

    await client.run("a/b c", "hi");
    assert.equal(seenUrl, "https://example.test/runs/a%2Fb%20c");
  });

  it("serializes answer value as a JSON string", async () => {
    let seenCall;
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      token: "tok",
      fetch: async (url, init) => {
        seenCall = { url, init };
        return new Response(JSON.stringify({ id: "r1", status: "answered", step: "approve" }), {
          status: 200,
        });
      },
    });

    const value = { approved: true, note: "looks good" };
    const reply = await client.answer("r1", "approve", value);
    assert.deepEqual(reply, { id: "r1", status: "answered", step: "approve" });
    assert.equal(seenCall.url, "https://example.test/runs/r1/answer");
    assert.equal(seenCall.init.method, "POST");
    assert.equal(seenCall.init.headers.Authorization, "Bearer tok");
    assert.equal(seenCall.init.headers["Content-Type"], "application/json");
    assert.deepEqual(JSON.parse(seenCall.init.body), {
      step: "approve",
      value: JSON.stringify(value),
    });
  });

  it("throws BloodyClientError with status and body for 404 and 409", async () => {
    const responses = [
      { status: 404, body: JSON.stringify({ error: "not found" }) },
      { status: 409, body: JSON.stringify({ error: "run is busy" }) },
    ];
    let index = 0;

    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async () => {
        const next = responses[index++];
        return new Response(next.body, { status: next.status });
      },
    });

    await assert.rejects(
      () => client.run("missing"),
      (err) => {
        assert.ok(err instanceof BloodyClientError);
        assert.equal(err.name, "BloodyClientError");
        assert.equal(err.status, 404);
        assert.equal(err.body, responses[0].body);
        assert.match(err.message, /not found/);
        return true;
      }
    );

    await assert.rejects(
      () => client.answer("r1", "approve", true),
      (err) => {
        assert.ok(err instanceof BloodyClientError);
        assert.equal(err.status, 409);
        assert.equal(err.body, responses[1].body);
        assert.match(err.message, /run is busy/);
        return true;
      }
    );
  });

  it("watches a run from a given offset with query parameter and Last-Event-ID header", async () => {
    let seenCall;
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      token: "tok",
      fetch: async (url, init) => {
        seenCall = { url, init };
        return new Response(
          streamFromChunks([
            "id: 5\nevent: delta\ndata: resumed\n\n",
            'id: 6\nevent: done\ndata: {"id":"r1","status":"done","output":"ok"}\n\n',
          ]),
          { status: 200, headers: { "content-type": "text/event-stream" } }
        );
      },
    });

    const controller = new AbortController();
    const events = await collect(client.watch("r1", 4, { signal: controller.signal }));
    assert.equal(seenCall.url, "https://example.test/runs/r1/watch?from=4");
    assert.equal(seenCall.init.method, "GET");
    assert.equal(seenCall.init.headers.Authorization, "Bearer tok");
    assert.equal(seenCall.init.headers["Last-Event-ID"], "4");
    assert.equal(seenCall.init.signal, controller.signal);
    assert.deepEqual(events, [
      { id: "5", event: "delta", data: "resumed" },
      { id: "6", event: "done", data: '{"id":"r1","status":"done","output":"ok"}' },
    ]);
  });

  it("reconnects stream via GET /runs/:id/watch using Last-Event-ID on premature close", async () => {
    const calls = [];
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async (url, init) => {
        calls.push({ url, init });
        if (calls.length === 1) {
          return new Response(
            streamFromChunks([
              "id: 1\nevent: delta\ndata: hel\n\n",
              "id: 2\nevent: delta\ndata: lo\n\n",
            ]),
            { status: 200 }
          );
        }
        return new Response(
          streamFromChunks([
            "id: 3\nevent: delta\ndata: !\n\n",
            'id: 4\nevent: done\ndata: {"id":"r1","status":"done","output":"hello!"}\n\n',
          ]),
          { status: 200 }
        );
      },
    });

    const events = await collect(client.stream("r1", "greet", { maxReconnects: 2 }));
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://example.test/runs/r1/stream");
    assert.equal(calls[0].init.method, "POST");
    assert.equal(calls[0].init.body, "greet");
    assert.equal(calls[1].url, "https://example.test/runs/r1/watch?from=2");
    assert.equal(calls[1].init.method, "GET");
    assert.equal(calls[1].init.headers["Last-Event-ID"], "2");
    assert.deepEqual(events, [
      { id: "1", event: "delta", data: "hel" },
      { id: "2", event: "delta", data: "lo" },
      { id: "3", event: "delta", data: "!" },
      { id: "4", event: "done", data: '{"id":"r1","status":"done","output":"hello!"}' },
    ]);
  });

  it("reconnects stream after a mid-stream error and stops after terminal waiting event", async () => {
    const calls = [];
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async (url, init) => {
        calls.push({ url, init });
        if (calls.length === 1) {
          return new Response(
            streamFromChunks(["id: 10\nevent: delta\ndata: working\n\n"], new Error("connection reset")),
            { status: 200 }
          );
        }
        return new Response(
          streamFromChunks(['id: 11\nevent: waiting\ndata: {"id":"r1","status":"waiting","step":"s1"}\n\n']),
          { status: 200 }
        );
      },
    });

    const events = await collect(client.stream("r1", "go", { maxReconnects: 1 }));
    assert.equal(calls.length, 2);
    assert.equal(calls[1].init.headers["Last-Event-ID"], "10");
    assert.equal(events.length, 2);
    assert.equal(events[1].event, "waiting");
  });

  it("respects maxReconnects and does not exceed configured limit", async () => {
    let calls = 0;
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async () => {
        calls += 1;
        return new Response(
          streamFromChunks([`id: ${calls}\nevent: delta\ndata: part-${calls}\n\n`]),
          { status: 200 }
        );
      },
    });

    const events = await collect(client.stream("r1", "go", { maxReconnects: 2 }));
    assert.equal(calls, 3);
    assert.equal(events.length, 3);
  });

  it("throws BloodyClientError immediately on non-OK stream response", async () => {
    let calls = 0;
    const client = new BloodyClient({
      baseUrl: "https://example.test",
      fetch: async () => {
        calls += 1;
        return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
      },
    });

    await assert.rejects(
      () => collect(client.stream("r1", "go", { maxReconnects: 3 })),
      (err) => err instanceof BloodyClientError && err.status === 401
    );
    assert.equal(calls, 1);
  });
});

describe("parseSse", () => {
  it("parses id, event, and multiline data across split chunks and CRLF boundaries", async () => {
    const emoji = enc.encode("😀");
    const stream = streamFromChunks([
      ": keep-alive\r\n",
      "id: 7\r",
      "\nevent: del",
      "ta\r\ndata: line one\n",
      "data:  line two\r\n",
      "data: ",
      emoji.slice(0, 2),
      emoji.slice(2),
      "\r\n\r\n",
      "data: plain message\n\n",
      "data: incomplete without terminator\n",
    ]);

    const events = await collect(parseSse(stream));
    assert.deepEqual(events, [
      { id: "7", event: "delta", data: "line one\n line two\n😀" },
      { event: "message", data: "plain message" },
    ]);
  });

  it("ignores empty frames and id values containing null characters", async () => {
    const stream = streamFromChunks([
      "event: delta\n\n",
      "id: bad\0id\nevent: delta\ndata: ok\n\n",
    ]);

    const events = await collect(parseSse(stream));
    assert.deepEqual(events, [{ event: "delta", data: "ok" }]);
  });
});
