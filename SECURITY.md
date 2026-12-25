# Security Policy

## Reporting a Vulnerability

Do not open a public GitHub issue for security vulnerabilities.

Please report vulnerabilities privately using GitHub Private Vulnerability Reporting for `hlix-ai/bloody-agents`:

- https://github.com/hlix-ai/bloody-agents/security/advisories/new

Include as much of the following as you can:

- A description of the issue and its potential impact
- Affected package(s), file path(s), and commit or version
- Steps to reproduce or a minimal proof of concept
- Any suggested fix or mitigation

## Security Notes

- **Pre-alpha TLS in native Blood:** Blood is pre-alpha software and its native TLS implementation (`tls` / `tls.io`) has not been audited. On edge runtimes (Cloudflare Workers, Vercel, Netlify, Deno), outbound HTTPS terminates TLS via the platform `fetch` runtime.
- **Process execution (`bloody.verified`):** `packages/verified/verified.blood` invokes the Blood compiler (`check`, `lint`, `test`) on model-generated files inside an isolated temporary directory with `caps: []` and `test_caps: []`, fixed subcommand verbs, filename validation, and a 60-second per-command timeout.
- **WebAssembly host bridge (`bloody.workers.wasm`):** `packages/workers/wasm/package.blood` declares `ffi: Ffi { symbols: ["bloody_*"], common: Link { ld_flags: ["--allow-undefined"] } }` solely to link the 10 narrow `extern service Js` host imports implemented by `packages/workers/runtime.mjs` for Cloudflare Workers JSPI. It bundles no C code.
