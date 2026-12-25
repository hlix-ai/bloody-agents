const enc = new TextEncoder();
const dec = new TextDecoder();

const DEFAULT_LEASE_MS = 30_000;
const STORAGE_OPEN_BUSY = -1;
const STORAGE_OPEN_FAILED = -2;
const STORAGE_APPEND_OK = 0;
const STORAGE_APPEND_CONFLICT = -1;
const STORAGE_APPEND_FAILED = -2;

/**
 * Durable Object storing one append-only run log with an exclusive lease lock
 * and optional alarm scheduling for sleeping runs.
 * Every state transition runs inside `ctx.storage.transaction` for atomicity.
 */
export class RunDurableObject {
  constructor(ctx, env, options = {}) {
    this.ctx = ctx;
    this.env = env;
    this.onAlarm = typeof options?.onAlarm === "function" ? options.onAlarm : null;
  }

  async fetch(req) {
    const url = new URL(req.url);

    if (url.pathname === "/schedule-alarm") {
      if (req.method !== "POST") {
        return Response.json({ status: "error", error: "method not allowed" }, { status: 405 });
      }
      const body = await req.json();
      return this.handleScheduleAlarm(body);
    }

    const body = await req.json();

    if (url.pathname === "/open") {
      return this.handleOpen(body);
    }
    if (url.pathname === "/append") {
      return this.handleAppend(body);
    }
    if (url.pathname === "/close") {
      return this.handleClose(body);
    }
    return Response.json({ status: "error", error: "not found" }, { status: 404 });
  }

  async handleOpen({ owner, leaseMs = DEFAULT_LEASE_MS }) {
    const result = await this.ctx.storage.transaction(async (txn) => {
      const now = Date.now();
      const meta = (await txn.get("meta")) ?? { count: 0, lockOwner: null, lockUntil: 0 };
      if (meta.lockOwner !== null && meta.lockOwner !== owner && meta.lockUntil > now) {
        return { status: "busy" };
      }
      meta.lockOwner = owner;
      meta.lockUntil = now + leaseMs;
      await txn.put("meta", meta);

      const entries = [];
      for (let i = 0; i < meta.count; i += 1) {
        const entry = await txn.get(`e:${i}`);
        if (entry !== undefined) {
          entries.push(entry);
        }
      }
      return { status: "ok", entries };
    });

    const httpStatus = result.status === "ok" ? 200 : 409;
    return Response.json(result, { status: httpStatus });
  }

  async handleAppend({ owner, at, entry, leaseMs = DEFAULT_LEASE_MS }) {
    const result = await this.ctx.storage.transaction(async (txn) => {
      const now = Date.now();
      const meta = (await txn.get("meta")) ?? { count: 0, lockOwner: null, lockUntil: 0 };
      if (meta.lockOwner !== owner || meta.lockUntil <= now) {
        return { status: "conflict" };
      }
      if (meta.count !== at) {
        return { status: "conflict" };
      }
      await txn.put(`e:${at}`, entry);
      meta.count = at + 1;
      meta.lockUntil = now + leaseMs;
      await txn.put("meta", meta);
      return { status: "ok" };
    });

    const httpStatus = result.status === "ok" ? 200 : 409;
    return Response.json(result, { status: httpStatus });
  }

  async handleClose({ owner }) {
    await this.ctx.storage.transaction(async (txn) => {
      const meta = await txn.get("meta");
      if (meta && meta.lockOwner === owner) {
        meta.lockOwner = null;
        meta.lockUntil = 0;
        await txn.put("meta", meta);
      }
    });
    return Response.json({ status: "ok" });
  }

  async handleScheduleAlarm({ wakeAtMs, requestJson }) {
    if (typeof wakeAtMs !== "number" || !Number.isFinite(wakeAtMs)) {
      return Response.json(
        { status: "error", error: "wakeAtMs must be a finite number" },
        { status: 400 }
      );
    }
    await this.ctx.storage.put("alarm", { wakeAtMs, requestJson });
    await this.ctx.storage.setAlarm?.(wakeAtMs);
    return Response.json({ status: "ok", wakeAtMs });
  }

  async alarm() {
    const saved = await this.ctx.storage.transaction(async (txn) => {
      const alarm = await txn.get("alarm");
      if (!alarm) {
        return null;
      }
      await txn.delete("alarm");
      await txn.put("lastAlarm", {
        wokeAtMs: Date.now(),
        requestJson: alarm.requestJson,
      });
      return alarm;
    });

    if (!saved) {
      return;
    }
    if (this.onAlarm) {
      await this.onAlarm(saved);
    } else if (typeof this.env?.ALARM_CALLBACK === "function") {
      await this.env.ALARM_CALLBACK(saved);
    }
  }
}

function parseHeaders(raw) {
  const headers = {};
  for (const line of raw.split("\n")) {
    const sep = line.indexOf(":");
    if (sep <= 0) continue;
    const name = line.slice(0, sep).trim();
    const value = line.slice(sep + 1).trim();
    if (name.length > 0) {
      headers[name] = value;
    }
  }
  return headers;
}

function createHostInstance(wasmModule, env, onEmit) {
  const owner = crypto.randomUUID();
  const openLogs = new Set();
  let reader = null;
  let lastChunk = new Uint8Array();
  let openEntries = [];

  let exportsRef;
  const viewBytes = (ptr, len) => new Uint8Array(exportsRef.memory.buffer, ptr >>> 0, len >>> 0);
  const readUtf8 = (ptr, len) => dec.decode(viewBytes(ptr, len));
  const stubFor = (log) => env.RUNS.get(env.RUNS.idFromName(log));

  const doPost = async (log, path, payload) => {
    const stub = stubFor(log);
    return stub.fetch(
      new Request(`https://runs.internal${path}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      }),
    );
  };

  const imports = {
    env: {
      bloody_fetch: new WebAssembly.Suspending(async (uPtr, uLen, hPtr, hLen, bPtr, bLen) => {
        if (reader) {
          try {
            await reader.cancel();
          } catch {
            // Ignore cancellation errors when replacing an active stream reader.
          }
          reader = null;
        }
        try {
          const res = await fetch(readUtf8(uPtr, uLen), {
            method: "POST",
            headers: parseHeaders(readUtf8(hPtr, hLen)),
            body: readUtf8(bPtr, bLen),
          });
          reader = res.body ? res.body.getReader() : null;
          return res.status;
        } catch {
          reader = null;
          return 0;
        }
      }),

      bloody_next_len: new WebAssembly.Suspending(async () => {
        if (!reader) {
          lastChunk = new Uint8Array();
          return 0;
        }
        const { done, value } = await reader.read();
        lastChunk = done || !value ? new Uint8Array() : value;
        if (done) {
          reader = null;
        }
        return lastChunk.length;
      }),

      bloody_next_take: (ptr, len) => {
        viewBytes(ptr, len).set(lastChunk.subarray(0, len >>> 0));
      },

      bloody_emit: (ptr, len) => {
        onEmit(readUtf8(ptr, len));
      },

      bloody_storage_open: new WebAssembly.Suspending(async (logPtr, logLen) => {
        if (!env.RUNS) return STORAGE_OPEN_FAILED;
        const log = readUtf8(logPtr, logLen);
        try {
          const res = await doPost(log, "/open", { owner, leaseMs: DEFAULT_LEASE_MS });
          const data = await res.json();
          if (data.status === "busy") return STORAGE_OPEN_BUSY;
          if (data.status !== "ok" || !Array.isArray(data.entries)) return STORAGE_OPEN_FAILED;
          openLogs.add(log);
          openEntries = data.entries.map((entry) => enc.encode(entry));
          return openEntries.length;
        } catch {
          return STORAGE_OPEN_FAILED;
        }
      }),

      bloody_storage_entry_len: (index) => {
        const idx = index >>> 0;
        return idx < openEntries.length ? openEntries[idx].length : 0;
      },

      bloody_storage_entry_take: (index, ptr, len) => {
        const idx = index >>> 0;
        if (idx >= openEntries.length) return;
        viewBytes(ptr, len).set(openEntries[idx].subarray(0, len >>> 0));
      },

      bloody_storage_append: new WebAssembly.Suspending(async (logPtr, logLen, at, entryPtr, entryLen) => {
        if (!env.RUNS) return STORAGE_APPEND_FAILED;
        const log = readUtf8(logPtr, logLen);
        const entry = readUtf8(entryPtr, entryLen);
        try {
          const res = await doPost(log, "/append", {
            owner,
            at: at >>> 0,
            entry,
            leaseMs: DEFAULT_LEASE_MS,
          });
          const data = await res.json();
          if (data.status === "ok") return STORAGE_APPEND_OK;
          if (data.status === "conflict") return STORAGE_APPEND_CONFLICT;
          return STORAGE_APPEND_FAILED;
        } catch {
          return STORAGE_APPEND_FAILED;
        }
      }),

      bloody_storage_close: new WebAssembly.Suspending(async (logPtr, logLen) => {
        if (!env.RUNS) return;
        const log = readUtf8(logPtr, logLen);
        openLogs.delete(log);
        try {
          await doPost(log, "/close", { owner });
        } catch {
          // Lease expiration recovers the log if release fails during shutdown.
        }
      }),

      bloody_now_ms: () => BigInt(Date.now()),
    },
  };

  const instance = new WebAssembly.Instance(wasmModule, imports);
  exportsRef = instance.exports;
  exportsRef.__wasm_call_ctors?.();

  const cleanup = async () => {
    if (reader) {
      try {
        await reader.cancel();
      } catch {
        // Ignore stream cancel errors during cleanup.
      }
      reader = null;
    }
    for (const log of Array.from(openLogs)) {
      openLogs.delete(log);
      try {
        await doPost(log, "/close", { owner });
      } catch {
        // Lease expiration will reclaim the lock.
      }
    }
  };

  const dispatch = async (requestJson) => {
    const payload = enc.encode(requestJson);
    const ptr = exportsRef.blood_alloc(payload.length, 16) >>> 0;
    viewBytes(ptr, payload.length).set(payload);
    try {
      return await WebAssembly.promising(exportsRef.bloody_dispatch)(ptr, payload.length);
    } finally {
      await cleanup();
    }
  };

  const probe = async () => {
    const length = await WebAssembly.promising(exportsRef.bloody_probe)();
    return { length, mem: exportsRef.memory.buffer.byteLength };
  };

  return { dispatch, probe };
}

function buildRequestPayload(req, body) {
  const url = new URL(req.url);
  const headers = [];
  req.headers.forEach((value, name) => {
    headers.push({ name, value });
  });
  return JSON.stringify({
    method: req.method,
    path: `${url.pathname}${url.search}`,
    headers,
    body,
  });
}

function buildHttpResponse(rawResponse) {
  const parsed = JSON.parse(rawResponse);
  const headers = new Headers();
  for (const h of parsed.headers ?? []) {
    headers.append(h.name, h.value);
  }
  return new Response(parsed.body ?? "", { status: parsed.status, headers });
}

async function maybeScheduleAlarm(env, rawEnvelope, requestJson) {
  if (!env?.RUNS || typeof env.RUNS.idFromName !== "function" || typeof env.RUNS.get !== "function") {
    return;
  }
  let envelope;
  try {
    envelope = JSON.parse(rawEnvelope);
  } catch {
    return;
  }
  if (envelope?.status !== 202) {
    return;
  }
  let body;
  try {
    body = typeof envelope.body === "string" ? JSON.parse(envelope.body) : envelope.body;
  } catch {
    return;
  }
  if (
    body?.status === "sleeping" &&
    typeof body.wake_at_ms === "number" &&
    Number.isFinite(body.wake_at_ms) &&
    typeof body.id === "string" &&
    body.id.length > 0
  ) {
    const stub = env.RUNS.get(env.RUNS.idFromName(body.id));
    await stub.fetch(
      new Request("https://runs.internal/schedule-alarm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ wakeAtMs: body.wake_at_ms, requestJson }),
      }),
    );
  }
}

/**
 * Creates a Cloudflare Workers module export (`fetch` and `scheduled`) for the given compiled Wasm module.
 *
 * @param {WebAssembly.Module} wasmModule
 * @param {object} [options]
 * @param {(controller: ScheduledController, env: object, ctx: ExecutionContext) => unknown} [options.onScheduled]
 */
export function createWorkerApp(wasmModule, options = {}) {
  async function handleFetch(req, env) {
    const url = new URL(req.url);

    if (url.pathname === "/jspi") {
      return Response.json({
        suspending: typeof WebAssembly.Suspending,
        promising: typeof WebAssembly.promising,
      });
    }

    if (url.pathname === "/probe") {
      const host = createHostInstance(wasmModule, env, () => {});
      const result = await host.probe();
      return Response.json(result, { status: result.length > 0 ? 200 : 500 });
    }

    const body = req.method === "GET" || req.method === "HEAD" ? "" : await req.text();
    const requestJson = buildRequestPayload(req, body);

    if (url.pathname.endsWith("/stream")) {
      const { readable, writable } = new TransformStream();
      const writer = writable.getWriter();
      const host = createHostInstance(wasmModule, env, (chunk) => {
        writer.write(enc.encode(`data: ${chunk}\n\n`));
      });
      host.dispatch(requestJson).finally(() => writer.close());
      return new Response(readable, {
        headers: {
          "content-type": "text/event-stream",
          "cache-control": "no-cache",
        },
      });
    }

    let emitted = "";
    const host = createHostInstance(wasmModule, env, (chunk) => {
      emitted += chunk;
    });
    const status = await host.dispatch(requestJson);
    if (emitted.length === 0) {
      return Response.json({ error: "empty host response" }, { status: status || 500 });
    }
    await maybeScheduleAlarm(env, emitted, requestJson);
    return buildHttpResponse(emitted);
  }

  async function scheduled(controller, env, ctx) {
    const run = async () => {
      if (typeof options.onScheduled === "function") {
        return options.onScheduled(controller, env, ctx);
      }
      const scheduledTime = controller?.scheduledTime ?? Date.now();
      const req = new Request(`https://scheduled.internal/runs/schedule-${scheduledTime}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          scheduledTime,
          cron: controller?.cron ?? "",
        }),
      });
      return handleFetch(req, env);
    };

    const task = run();
    ctx?.waitUntil?.(task);
    return task;
  }

  return { fetch: handleFetch, scheduled };
}
