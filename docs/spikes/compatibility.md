# Compatibility Spikes

**Date:** 2026-12-16  
**Environment:** Linux, Bun 1.4.5

This file records the Phase 0 compatibility gates. Task 2 (LanceDB + workspace) will append its findings below.

---

## Task 1 — OpenCode Go embeddings access

**Status:** Blocked on owner credential — live authenticated probe not yet run.  
`OPENCODE_API_KEY` was not present in the implementation environment, so the probe could not verify `qwen3-embedding-8b` access or receive real 4096-dimensional vectors. Do not build on this provider until the live probe is run and the results below are updated.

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
| Live success response / returned dimensions / fields / latency / usage / metering | **Not verified — `OPENCODE_API_KEY` unavailable** |
| Live error behavior observed | Unauthenticated request to the endpoint returned HTTP `401` after ~0.39 s with `content-type: application/json` and body `{"error":{"type":"authentication_error","message":"OpenCode Go requires an API key"}}`. No rate-limit/quota/usage headers were present on this response. |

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
