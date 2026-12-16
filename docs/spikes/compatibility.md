# Compatibility Spikes

**Date:** 2026-12-16  
**Environment:** Linux, Bun 1.4.5

This file records the Phase 0 compatibility gates. Task 2 (LanceDB + workspace) will append its findings below.

---

## Task 1 — OpenCode Go embeddings access

**Status:** Verified — live authenticated probe passed.  
`qwen3-embedding-8b` is reachable through OpenCode Go with the owner's Go subscription and returns 4096-dimensional unit-norm vectors for both document-style and query-style inputs.

### Probe command

```bash
OPENCODE_API_KEY=... bun scripts/spikes/embedding-probe.ts
```

Optional environment overrides for approved fallback probing:

- `OPENCODE_EMBEDDINGS_URL` (default `https://opencode.ai/inference/go/openai/v1/embeddings`)
- `OPENCODE_EMBEDDING_MODEL` (default `qwen3-embedding-8b`)
- `OPENCODE_EMBEDDING_DIMENSIONS` (default `4096`)

The probe prints a machine-readable JSON summary to stdout and exits non-zero if the key is missing, the request fails, or the response shape does not match two inputs with the requested vector dimensions. It never writes files, never prints request headers, prints only redacted response headers, and replaces the API key with `[REDACTED]` in any error output.

### Recorded facts

| Fact | Result |
|---|---|
| Endpoint | `https://opencode.ai/inference/go/openai/v1/embeddings` |
| Model ID | `qwen3-embedding-8b` |
| Requested dimensions | `4096` |
| Request method / headers | `POST`, `content-type: application/json`, `authorization: Bearer <OPENCODE_API_KEY>` |
| Request body shape | `{ "model": string, "input": [documentText, queryText], "dimensions": 4096 }` |
| Document input style | Plain labeled text: `Title:`, `Authors:`, `Categories:`, `Subjects:`, `Keywords:`, `Description:` lines |
| Query input style | Qwen instruction format: `Instruct: Given a web search query, retrieve relevant passages that answer the query\nQuery: <query>` (to be re-confirmed against model documentation in Task 11) |
| Live HTTP result | `200`, `content-type: application/json`, `server: cloudflare`, ~909 ms for the 2-input batch |
| Live response top-level fields | `object`, `model`, `data`, `usage` |
| Live response `model` value | `qwen3-embedding-8b` |
| Live data item fields | `object`, `index`, `embedding` |
| Live vectors | 2 vectors (document and query), each 4096 finite numbers, L2 norm exactly `1` (provider already returns unit-norm vectors; adapter will still normalize defensively) |
| Live usage / metering | `usage.prompt_tokens: 83`, `usage.total_tokens: 83`, `usage.cost: 0`; `usage.opencode.billing_source: "go"`, `list_cost: 8.3e-7`, `allowance: 0.00000498`, token breakdown `{ input: 83, output: 0, reasoning: 0, cache_read: 0, cache_write_5m: 0, cache_write_1h: 0 }` |
| Live response headers | No rate-limit/quota headers were returned; only `content-type`, `date`, and `server` were relevant. |
| Live error behavior observed | Unauthenticated request to the endpoint returned HTTP `401` after ~0.39 s with `content-type: application/json` and body `{"error":{"type":"authentication_error","message":"OpenCode Go requires an API key"}}`. No rate-limit/quota/usage headers were present on this response. |

### Adapter facts for Task 11

- Batch input arrays are supported: one request with two string inputs returned two vectors in matching order with `data[i].index` equal to `i`.
- Request body can be kept minimal: `{ model, input, dimensions }`; no `encoding_format` is required and embeddings come back as JSON number arrays.
- The endpoint returns provider-side billing metadata under `usage.opencode`; logs should not assume `usage.cost` alone represents spend.
- The response model matches the requested model ID.
- `OPENCODE_API_KEY` authenticates via `Authorization: Bearer <key>`.
- No model fallback is required; the approved `qwen3-embedding-8b` model works at 4096 dimensions.

### Script self-validation (not a provider check)

The probe logic was verified against a local mock HTTP server:

- Batch request with two inputs and `dimensions: 8` returned two valid vectors; the probe reported response fields `object`, `data`, `model`, `usage`, data item fields `object`, `index`, `embedding`, token usage, per-vector L2 norms, and relevant rate-limit response headers, and exited `0`.
- A mock `401` whose error body echoed the Authorization header exited `1` and produced `"Bearer [REDACTED]"`; a grep check confirmed the test secret never appeared in output.
- Running without `OPENCODE_API_KEY` exits `1` with a clear message and makes no network request.

### Unavailable-model fallback

If the authenticated probe shows `qwen3-embedding-8b` is unavailable to the Go subscription (for example `401`/`403`/`404` or a model-not-found/maintenance response):

1. Check the embeddings models available to the OpenCode Go subscription using documented provider information.
2. Probe a candidate model with the same script using `OPENCODE_EMBEDDING_MODEL` and, if needed, `OPENCODE_EMBEDDING_DIMENSIONS` / `OPENCODE_EMBEDDINGS_URL`; keep `OPENCODE_API_KEY` in the environment only.
3. Record the candidate model, dimensions, request/response shape, latency, error behavior, and metering here.
4. Changing the embedding model or dimensions is a spec change and requires owner approval before evaluation or index build (see spec §17). The `EmbeddingProvider` interface remains unchanged, and if dimensions change, the LanceDB schema and embedding metadata must use the approved new dimension.
5. Rerun the live probe and update this file before proceeding past Checkpoint A.

### Secret-handling notes

- `OPENCODE_API_KEY` is read only from the process environment by the spike script.
- The script never writes tracked files and never logs the key or request headers.
- Any error body or header value printed by the script is passed through secret redaction first.
- No secret has been added to any file in this repository.

---

## Task 2 — LanceDB vector + FTS and workspace runtime

**Status:** Not started.
