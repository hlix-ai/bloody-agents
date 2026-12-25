using Workerd = import "/workerd/workerd.capnp";

const config :Workerd.Config = (
  services = [
    (
      name = "main",
      worker = (
        modules = [
          (name = "worker.mjs", esModule = embed "worker.mjs"),
          (name = "worker.wasm", wasm = embed "worker.wasm")
        ],
        compatibilityDate = "2026-12-01",
        bindings = [
          (name = "RUNS", durableObjectNamespace = "RunDurableObject")
        ],
        durableObjectNamespaces = [
          (className = "RunDurableObject", uniqueKey = "bloody-workers-runs", enableSql = true)
        ],
        durableObjectStorage = (inMemory = void)
      )
    )
  ],
  sockets = [
    (name = "http", address = "127.0.0.1:8787", http = (), service = "main")
  ]
);
