import { createHostHandler } from "./_host.mjs";

/**
 * Creates an in-memory host storage adapter for local development or single-isolate testing.
 * Implements the same `{ open, append, close }` contract as `createD1Storage`.
 */
export function createInMemoryStorage() {
  const logs = new Map();

  return {
    async open(log) {
      const record = logs.get(log);
      if (record && record.locked) {
        return { status: -1, entries: [] };
      }
      if (!record) {
        logs.set(log, { locked: true, entries: [] });
        return { status: 0, entries: [] };
      }
      record.locked = true;
      return { status: record.entries.length, entries: [...record.entries] };
    },

    async append(log, at, entry) {
      const record = logs.get(log);
      if (!record || !record.locked) {
        return -1;
      }
      const seq = Number(at);
      if (!Number.isInteger(seq) || seq !== record.entries.length) {
        return -1;
      }
      record.entries.push(entry);
      return 0;
    },

    async close(log) {
      const record = logs.get(log);
      if (record) {
        record.locked = false;
      }
    },
  };
}

/**
 * Creates a `(request) => Promise<Response>` handler compatible with `Deno.serve` and Deno Deploy.
 *
 * @param {object} options
 * @param {WebAssembly.Module | ArrayBuffer | ArrayBufferView | Promise<WebAssembly.Module | ArrayBuffer | ArrayBufferView>} options.wasmModule
 * @param {{ open(log: string): Promise<{ status: number, entries: string[] }>, append(log: string, at: number, entry: string): Promise<number>, close(log: string): Promise<void> }} [options.storage]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createDenoHandler({ wasmModule, storage, fetchImpl } = {}) {
  const handle = createHostHandler({ wasmModule, storage, fetchImpl });
  return async function denoHandler(request) {
    return handle(request);
  };
}
