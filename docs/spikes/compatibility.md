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

**Status:** Verified under Bun — no Node fallback required.  
**API/script runtime decision:** Use **Bun** for the API and ingestion/embedding/evaluation scripts. The planned Next.js + Hono workspace co-residency check passed under Bun.

### Probe command

```bash
bun scripts/spikes/lancedb-probe.ts
```

Package installed: `@lancedb/lancedb@0.42.1` (native module; Bun reported blocked lifecycle scripts for `onnxruntime-node` and `protobufjs`, but the prebuilt LanceDB native binding loaded and all checks passed without running them).

### Recorded facts

| Fact | Result |
|---|---|
| Runtime | Bun `1.4.5`, Linux x64 |
| Database path | Temporary local directory created with `mkdtemp`, then deleted after the probe |
| Table creation / insert | `connect(dir)` → `createTable("books", rows)`; 5 rows stored |
| FTS index | `table.createIndex("text", { config: lancedb.Index.fts() })`; `listIndices()` reported `name: "text_idx"`, `columns: ["text"]`, `indexType: "FTS"` |
| Cosine vector search | `table.search([1,0,0,0]).distanceType("cosine")` returned results ordered by ascending `_distance`: `exact` `0`, `close` `~0.2`, `orthogonal` `1`, `physics` `1`, `opposite` `2` |
| Distance → similarity | `1 - _distance` produced `exact ≈ 1.0`, `close ≈ 0.8`, `orthogonal ≈ 0.0`, `physics ≈ 0.0`, `opposite ≈ -1.0` (verified within `1e-4`) |
| Vector metadata filter | `.where("category = 'Technology'")` restricted cosine results to `exact`, `close`, `opposite` in that order |
| FTS query | `table.query().fullTextSearch("software", { columns: ["text"] }).select(["id", "category", "text", "_score"])` returned `exact`, `close`, `opposite` with numeric `_score`; `Lifestyle`/`Science` rows excluded |
| Filtered FTS | `.where("category = 'Technology' AND publishedYear >= 2018")` returned only `exact` and `close` |
| Persistence | Reopened the same directory with a fresh `connect` + `openTable("books")`; row count remained 5, FTS returned the 3 matching rows, and cosine search top result remained `exact` |
| Probe result | Exit `0`; all 8 checks passed (`tableCreated`, `ftsIndexListed`, `vectorSearchOrder`, `similaritySemantics`, `vectorFilter`, `ftsQuery`, `ftsFilter`, `persistence`) |

### Next.js + Hono workspace co-residency check

Performed in a disposable Bun workspace at `/tmp/opencode/next-hono-check` (not committed; the repository restructure happens in Tasks 3–4) with root `workspaces: ["apps/*"]` and two workspace packages:

- `apps/web`: Next.js `16.4.6`, React `19.3.1`, minimal App Router page.
- `apps/api`: Hono `5.0.3`, `GET /health` returning `{ "ok": true }`, a `bun:test` request test, and a `bun build --target=bun` script.

Results:

- `bun install` recognized both packages as workspaces (`api@workspace:apps/api`, `web@workspace:apps/web`).
- `apps/web`: `bun run build` (Next.js 16.4.6 / Turbopack) succeeded and generated `/` output.
- `apps/api`: `bun run test` passed 1 test / 2 assertions; `bun run build` bundled `src/app.ts` for Bun successfully.
- **Co-residency: PASS.** Next.js and Hono can coexist in the planned `apps/*` Bun workspace; no workspace-level blocker found.

### Adapter facts for Task 12

- `@lancedb/lancedb` exports `connect`, `Index`, and typed table/query builders under Bun.
- `table.search(vector).distanceType("cosine")` returns `_distance` values where `similarity = 1 - _distance`, matching `identical ≈ 1`, `orthogonal ≈ 0`, `opposite ≈ -1`.
- `table.query().where(...)` works on both vector search and `.query().fullTextSearch(...)`; SQL-style predicates such as `category = 'Technology' AND publishedYear >= 2018` work as pre-filters.
- `table.listIndices()` reports the FTS index (`columns`, `indexType`) and can be used by index-build verification.
- `table.createTable(name, rows)` infers numeric array columns as vectors; `number[]` field works for cosine search without an explicit Arrow schema in this probe.
- Reopening a persisted local directory works with a fresh `connect` + `openTable`; no close call was needed in the probe.
- Node fallback is documented but not required: if a future Bun/LanceDB regression occurs, run the same probe with `node scripts/spikes/lancedb-probe.ts` and record the result before switching API scripts to Node.
