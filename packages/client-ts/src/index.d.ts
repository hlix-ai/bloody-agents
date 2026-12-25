export interface BloodyClientOptions {
  baseUrl: string;
  token?: string;
  fetch?: typeof globalThis.fetch;
}

export interface HealthReply {
  status: string;
}

export interface RunReply {
  id: string;
  status: string;
  output?: string | null;
  step?: string | null;
  ask?: string | null;
}

export interface SseEvent {
  id?: string;
  event: string;
  data: string;
}

export interface WatchOptions {
  signal?: AbortSignal;
}

export interface StreamOptions {
  maxReconnects?: number;
  signal?: AbortSignal;
}

export declare class BloodyClientError extends Error {
  readonly status: number;
  readonly body: string;
  constructor(message: string, status: number, body?: string);
}

export declare function parseSse(
  readable: ReadableStream<Uint8Array> | AsyncIterable<Uint8Array | string>
): AsyncGenerator<SseEvent>;

export declare class BloodyClient {
  constructor(options: BloodyClientOptions);
  health(): Promise<HealthReply>;
  run(id: string, body?: string): Promise<RunReply>;
  answer(id: string, step: string, value: unknown): Promise<RunReply>;
  watch(id: string, from?: number, options?: WatchOptions): AsyncGenerator<SseEvent>;
  stream(id: string, body?: string, options?: StreamOptions): AsyncGenerator<SseEvent>;
}
