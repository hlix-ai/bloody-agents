import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import { createD1Storage, D1_SCHEMA } from "../d1.mjs";
import { createDenoHandler, createInMemoryStorage } from "../deployers/deno.mjs";
import { createNetlifyHandler } from "../deployers/netlify.mjs";
import { createVercelHandler } from "../deployers/vercel.mjs";
import { RunDurableObject, createWorkerApp } from "../runtime.mjs";

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function createMockDurableObjectCtx() {
  const data = new Map();
  const alarms = [];
  let queue = Promise.resolve();

  const rawStorage = {
    async get(key) {
      return clone(data.get(key));
    },
    async put(key, value) {
      data.set(key, clone(value));
    },
    async delete(key) {
      return data.delete(key);
    },
  };

  const storage = {
    ...rawStorage,
    async setAlarm(wakeAtMs) {
      alarms.push(wakeAtMs);
    },
    async transaction(fn) {
      const next = queue.then(() => fn(rawStorage));
      queue = next.catch(() => {});
      return next;
    },
  };

  return {
    ctx: { storage },
    data,
    alarms,
  };
}

function postJson(path, payload) {
  return new Request(`https://runs.internal${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });
}

function createMockD1() {
  const queries = [];
  const locks = new Set();
  const entries = new Map();
  let hasLocksTable = false;
  let hasEntriesTable = false;

  const execute = (sql, params) => {
    queries.push({ sql, params: [...params] });

    if (/^CREATE TABLE IF NOT EXISTS bloody_locks/i.test(sql)) {
      hasLocksTable = true;
      return { success: true, meta: { changes: 0 }, results: [] };
    }
    if (/^CREATE TABLE IF NOT EXISTS bloody_entries/i.test(sql)) {
      hasEntriesTable = true;
      return { success: true, meta: { changes: 0 }, results: [] };
    }
    if (sql === "INSERT INTO bloody_locks (log_id) VALUES (?)") {
      if (!hasLocksTable) throw new Error("no such table: bloody_locks");
      const [logId] = params;
      if (locks.has(logId)) {
        throw new Error("UNIQUE constraint failed: bloody_locks.log_id");
      }
      locks.add(logId);
      return { success: true, meta: { changes: 1 }, results: [] };
    }
    if (sql === "SELECT entry FROM bloody_entries WHERE log_id = ? ORDER BY seq ASC") {
      if (!hasEntriesTable) throw new Error("no such table: bloody_entries");
      const [logId] = params;
      const logEntries = entries.get(logId) ?? new Map();
      const rows = Array.from(logEntries.entries())
        .sort(([a], [b]) => a - b)
        .map(([, entry]) => ({ entry }));
      return { success: true, meta: { changes: 0 }, results: rows };
    }
    if (sql.startsWith("INSERT INTO bloody_entries (log_id, seq, entry)")) {
      if (!hasEntriesTable || !hasLocksTable) throw new Error("missing schema");
      const [logId, seq, entry, lockCheckLogId, maxCheckLogId, expectedSeq] = params;
      if (!locks.has(lockCheckLogId)) {
        return { success: true, meta: { changes: 0 }, results: [] };
      }
      let logEntries = entries.get(maxCheckLogId);
      const nextSeq =
        logEntries && logEntries.size > 0 ? Math.max(...logEntries.keys()) + 1 : 0;
      if (nextSeq !== expectedSeq) {
        return { success: true, meta: { changes: 0 }, results: [] };
      }
      if (!logEntries) {
        logEntries = new Map();
        entries.set(logId, logEntries);
      }
      if (logEntries.has(seq)) {
        throw new Error("UNIQUE constraint failed: bloody_entries.log_id, bloody_entries.seq");
      }
      logEntries.set(seq, entry);
      return { success: true, meta: { changes: 1 }, results: [] };
    }
    if (sql === "DELETE FROM bloody_locks WHERE log_id = ?") {
      const [logId] = params;
      const deleted = locks.delete(logId) ? 1 : 0;
      return { success: true, meta: { changes: deleted }, results: [] };
    }

    throw new Error(`Unexpected SQL: ${sql}`);
  };

  const db = {
    prepare(sql) {
      let bound = [];
      const stmt = {
        bind(...params) {
          bound = params;
          return stmt;
        },
        async run() {
          return execute(sql, bound);
        },
        async all() {
          return execute(sql, bound);
        },
      };
      return stmt;
    },
    async batch(stmts) {
      const out = [];
      for (const stmt of stmts) {
        out.push(await stmt.run());
      }
      return out;
    },
  };

  return { db, queries, locks, entries };
}

describe("RunDurableObject", () => {
  it("opens a new log, enforces lease exclusivity, appends sequentially, and releases on close", async () => {
    const { ctx } = createMockDurableObjectCtx();
    const obj = new RunDurableObject(ctx, {});

    // First open returns empty log and grants lease.
    const open1 = await obj.fetch(postJson("/open", { owner: "owner-a", leaseMs: 5_000 }));
    assert.equal(open1.status, 200);
    assert.deepEqual(await open1.json(), { status: "ok", entries: [] });

    // Second owner while lease is active gets 409 busy.
    const openBusy = await obj.fetch(postJson("/open", { owner: "owner-b", leaseMs: 5_000 }));
    assert.equal(openBusy.status, 409);
    assert.deepEqual(await openBusy.json(), { status: "busy" });

    // Append at index 0 succeeds.
    const append0 = await obj.fetch(
      postJson("/append", { owner: "owner-a", at: 0, entry: "e0", leaseMs: 5_000 })
    );
    assert.equal(append0.status, 200);
    assert.deepEqual(await append0.json(), { status: "ok" });

    // Duplicate index returns 409 conflict.
    const appendDup = await obj.fetch(
      postJson("/append", { owner: "owner-a", at: 0, entry: "dup", leaseMs: 5_000 })
    );
    assert.equal(appendDup.status, 409);
    assert.deepEqual(await appendDup.json(), { status: "conflict" });

    // Gap index returns 409 conflict.
    const appendGap = await obj.fetch(
      postJson("/append", { owner: "owner-a", at: 2, entry: "gap", leaseMs: 5_000 })
    );
    assert.equal(appendGap.status, 409);
    assert.deepEqual(await appendGap.json(), { status: "conflict" });

    // Wrong owner returns 409 conflict.
    const appendWrongOwner = await obj.fetch(
      postJson("/append", { owner: "owner-b", at: 1, entry: "bad", leaseMs: 5_000 })
    );
    assert.equal(appendWrongOwner.status, 409);
    assert.deepEqual(await appendWrongOwner.json(), { status: "conflict" });

    // Close releases lock so another owner can open and replay stored entries.
    const closeRes = await obj.fetch(postJson("/close", { owner: "owner-a" }));
    assert.equal(closeRes.status, 200);
    assert.deepEqual(await closeRes.json(), { status: "ok" });

    const open2 = await obj.fetch(postJson("/open", { owner: "owner-b", leaseMs: 5_000 }));
    assert.equal(open2.status, 200);
    assert.deepEqual(await open2.json(), { status: "ok", entries: ["e0"] });
  });

  it("allows lease takeover after expiration", async () => {
    const { ctx } = createMockDurableObjectCtx();
    const obj = new RunDurableObject(ctx, {});

    const open1 = await obj.fetch(postJson("/open", { owner: "owner-a", leaseMs: -1 }));
    assert.equal(open1.status, 200);

    const open2 = await obj.fetch(postJson("/open", { owner: "owner-b", leaseMs: 5_000 }));
    assert.equal(open2.status, 200);
    assert.deepEqual(await open2.json(), { status: "ok", entries: [] });
  });

  it("schedules alarms, clears them on wake, records lastAlarm, and invokes callback", async () => {
    const { ctx, data, alarms } = createMockDurableObjectCtx();
    const received = [];
    const obj = new RunDurableObject(ctx, {
      ALARM_CALLBACK: async (saved) => {
        received.push(saved);
      },
    });

    const wakeAtMs = Date.now() + 60_000;
    const requestJson = JSON.stringify({ method: "POST", path: "/runs/r1" });

    const schedRes = await obj.fetch(postJson("/schedule-alarm", { wakeAtMs, requestJson }));
    assert.equal(schedRes.status, 200);
    assert.deepEqual(await schedRes.json(), { status: "ok", wakeAtMs });
    assert.deepEqual(alarms, [wakeAtMs]);
    assert.deepEqual(data.get("alarm"), { wakeAtMs, requestJson });

    const beforeWake = Date.now();
    await obj.alarm();
    const afterWake = Date.now();

    assert.equal(data.has("alarm"), false);
    const lastAlarm = data.get("lastAlarm");
    assert.equal(lastAlarm.requestJson, requestJson);
    assert.ok(lastAlarm.wokeAtMs >= beforeWake && lastAlarm.wokeAtMs <= afterWake);
    assert.deepEqual(received, [{ wakeAtMs, requestJson }]);
  });

  it("prefers options.onAlarm over env.ALARM_CALLBACK and rejects non-POST /schedule-alarm", async () => {
    const { ctx } = createMockDurableObjectCtx();
    const hookCalls = [];
    const envCalls = [];
    const obj = new RunDurableObject(
      ctx,
      { ALARM_CALLBACK: async (saved) => envCalls.push(saved) },
      { onAlarm: async (saved) => hookCalls.push(saved) }
    );

    const getRes = await obj.fetch(new Request("https://runs.internal/schedule-alarm"));
    assert.equal(getRes.status, 405);

    const wakeAtMs = Date.now() + 1_000;
    await obj.fetch(postJson("/schedule-alarm", { wakeAtMs, requestJson: "{}" }));
    await obj.alarm();

    assert.equal(hookCalls.length, 1);
    assert.equal(envCalls.length, 0);
  });
});

describe("createD1Storage", () => {
  it("initializes schema and uses parameterized queries for open, append, conflict, busy, and close", async () => {
    const { db, queries } = createMockD1();
    const storage = createD1Storage(db);

    assert.match(D1_SCHEMA, /CREATE TABLE IF NOT EXISTS bloody_locks/);
    assert.match(D1_SCHEMA, /CREATE TABLE IF NOT EXISTS bloody_entries/);

    await storage.initSchema();

    const logId = "run'; DROP TABLE bloody_locks; --";
    const open1 = await storage.open(logId);
    assert.deepEqual(open1, { status: 0, entries: [] });

    // Concurrent open returns Busy (-1).
    const busy = await storage.open(logId);
    assert.deepEqual(busy, { status: -1, entries: [] });

    // Sequential append succeeds; duplicate and gap return Conflict (-1).
    assert.equal(await storage.append(logId, 0, "step-0"), 0);
    assert.equal(await storage.append(logId, 0, "dup"), -1);
    assert.equal(await storage.append(logId, 2, "gap"), -1);
    assert.equal(await storage.append(logId, 1, "step-1"), 0);

    // Close unlocks and re-open replays entries in order.
    await storage.close(logId);
    const open2 = await storage.open(logId);
    assert.deepEqual(open2, { status: 2, entries: ["step-0", "step-1"] });

    // Verify no query ever interpolated the untrusted logId into SQL.
    for (const q of queries) {
      assert.equal(q.sql.includes(logId), false, `logId interpolated into SQL: ${q.sql}`);
    }
  });
});

describe("deployers", () => {
  it("serves /jspi from Vercel, Netlify, and Deno handlers", async () => {
    const expected = {
      suspending: typeof WebAssembly.Suspending,
      promising: typeof WebAssembly.promising,
    };

    const vercel = createVercelHandler();
    const netlify = createNetlifyHandler();
    const deno = createDenoHandler();

    for (const res of [
      await vercel(new Request("https://example.com/jspi")),
      await netlify(new Request("https://example.com/jspi"), {}),
      await deno(new Request("https://example.com/jspi")),
    ]) {
      assert.equal(res.status, 200);
      assert.deepEqual(await res.json(), expected);
    }
  });

  it("enforces exclusive locking and sequential appends in createInMemoryStorage", async () => {
    const storage = createInMemoryStorage();

    assert.deepEqual(await storage.open("r1"), { status: 0, entries: [] });
    assert.deepEqual(await storage.open("r1"), { status: -1, entries: [] });
    assert.equal(await storage.append("r1", 0, "first"), 0);
    assert.equal(await storage.append("r1", 0, "dup"), -1);
    assert.equal(await storage.append("r1", 2, "gap"), -1);
    await storage.close("r1");
    assert.equal(await storage.append("r1", 1, "unlocked"), -1);
    assert.deepEqual(await storage.open("r1"), { status: 1, entries: ["first"] });
  });
});

describe("createWorkerApp", () => {
  it("invokes onScheduled and registers the task with ctx.waitUntil", async () => {
    const calls = [];
    const waited = [];
    const app = createWorkerApp(null, {
      onScheduled: async (controller, env, ctx) => {
        calls.push({ scheduledTime: controller.scheduledTime, cron: controller.cron, env, ctx });
        return { ok: true };
      },
    });

    const controller = { scheduledTime: 1700000000000, cron: "0 * * * *" };
    const env = { MARK: "test" };
    const ctx = { waitUntil: (promise) => waited.push(promise) };

    const result = await app.scheduled(controller, env, ctx);
    assert.deepEqual(result, { ok: true });
    assert.equal(waited.length, 1);
    assert.deepEqual(await waited[0], { ok: true });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].scheduledTime, 1700000000000);
    assert.equal(calls[0].cron, "0 * * * *");
    assert.equal(calls[0].env, env);
  });

  it("runs GET /probe when BLOOD_WASM_PATH is set", async (t) => {
    const hasJspi =
      typeof WebAssembly.Suspending === "function" &&
      typeof WebAssembly.promising === "function";
    console.log(`Node JSPI supported: ${hasJspi}`);

    const wasmPath = process.env.BLOOD_WASM_PATH;
    if (!wasmPath) {
      t.skip("BLOOD_WASM_PATH not set");
      return;
    }

    const bytes = await readFile(wasmPath);
    const mod = await WebAssembly.compile(bytes);
    const app = createWorkerApp(mod);
    const res = await app.fetch(new Request("https://example.com/probe"), {});
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.ok(body.length > 0, `expected probe length > 0, got ${body.length}`);
  });

  it("dispatches /health and durable POST /runs/:id via JSPI when BLOOD_WASM_PATH is set", async (t) => {
    const wasmPath = process.env.BLOOD_WASM_PATH;
    if (!wasmPath) {
      t.skip("BLOOD_WASM_PATH not set");
      return;
    }
    if (!WebAssembly.Suspending || typeof WebAssembly.promising !== "function") {
      t.skip("WebAssembly JSPI not supported");
      return;
    }

    const bytes = await readFile(wasmPath);
    const mod = await WebAssembly.compile(bytes);
    const app = createWorkerApp(mod);

    const instances = new Map();
    const env = {
      RUNS: {
        idFromName(name) {
          return name;
        },
        get(id) {
          if (!instances.has(id)) {
            const { ctx } = createMockDurableObjectCtx();
            instances.set(id, new RunDurableObject(ctx, {}));
          }
          return instances.get(id);
        },
      },
    };

    const healthRes = await app.fetch(new Request("https://example.com/health"), env);
    assert.equal(healthRes.status, 200);
    assert.deepEqual(await healthRes.json(), { status: "ok" });

    const runRes = await app.fetch(
      new Request("https://example.com/runs/wasm-e2e", {
        method: "POST",
        body: "hello-wasm",
      }),
      env
    );
    assert.equal(runRes.status, 200);
    const runBody = await runRes.json();
    assert.equal(runBody.status, "done");
    assert.equal(runBody.output, "hello-wasm");

    const watchRes = await app.fetch(
      new Request("https://example.com/runs/wasm-e2e/watch?from=0"),
      env
    );
    assert.equal(watchRes.status, 200);
    assert.match(watchRes.headers.get("content-type") ?? "", /text\/event-stream/);
    const watchBody = await watchRes.text();
    assert.ok(watchBody.includes("hello-wasm"), `expected watch body to include hello-wasm, got ${watchBody}`);
  });
});
