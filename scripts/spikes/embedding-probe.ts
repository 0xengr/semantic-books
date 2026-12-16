#!/usr/bin/env bun
/**
 * Compatibility spike for OpenCode Go's OpenAI-compatible embeddings endpoint.
 *
 * Usage:
 *   OPENCODE_API_KEY=... bun scripts/spikes/embedding-probe.ts
 *
 * Optional overrides (useful when evaluating an approved fallback model):
 *   OPENCODE_EMBEDDINGS_URL
 *   OPENCODE_EMBEDDING_MODEL
 *   OPENCODE_EMBEDDING_DIMENSIONS
 *
 * The script only prints a redacted JSON summary to stdout. It never writes
 * files and never prints request headers or the API key.
 */

const DEFAULT_ENDPOINT =
  "https://opencode.ai/inference/go/openai/v1/embeddings";
const DEFAULT_MODEL = "qwen3-embedding-8b";
const DEFAULT_DIMENSIONS = 4096;
const REQUEST_TIMEOUT_MS = 60_000;

const DOCUMENT_TEXT = [
  "Title: The Pragmatic Programmer",
  "Authors: Andrew Hunt, David Thomas",
  "Categories: Technology",
  "Subjects: Software Engineering, Programming",
  "Keywords: software craftsmanship, debugging",
  "Description: A practical guide to software development habits, from DRY and orthogonality to testing and automation.",
].join("\n");

const QUERY_TEXT =
  "Instruct: Given a web search query, retrieve relevant passages that answer the query\n" +
  "Query: books about writing reliable software";

function redact(value: string, secret: string): string {
  if (!secret) return value;
  return value.split(secret).join("[REDACTED]");
}

function headerSummary(headers: Headers, secret: string): Record<string, string> {
  const interesting = new Set([
    "content-type",
    "date",
    "server",
    "retry-after",
    "x-request-id",
  ]);
  const summary: Record<string, string> = {};
  headers.forEach((value, name) => {
    const lower = name.toLowerCase();
    if (
      interesting.has(lower) ||
      lower.includes("ratelimit") ||
      lower.includes("rate-limit") ||
      lower.includes("quota") ||
      lower.includes("usage")
    ) {
      summary[lower] = redact(value, secret);
    }
  });
  return summary;
}

function parseErrorBody(body: string, secret: string): unknown {
  if (!body) return null;
  try {
    return JSON.parse(redact(body, secret));
  } catch {
    return redact(body.slice(0, 1000), secret);
  }
}

function positiveIntFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new Error(`${name} must be a positive integer`);
  }
  return parsed;
}

async function main(): Promise<number> {
  const apiKey = process.env.OPENCODE_API_KEY;
  if (!apiKey) {
    console.error(
      "OPENCODE_API_KEY is not set. Export it in the shell and rerun; the key is never logged.",
    );
    return 1;
  }

  const endpoint = process.env.OPENCODE_EMBEDDINGS_URL ?? DEFAULT_ENDPOINT;
  const model = process.env.OPENCODE_EMBEDDING_MODEL ?? DEFAULT_MODEL;
  const dimensions = positiveIntFromEnv(
    "OPENCODE_EMBEDDING_DIMENSIONS",
    DEFAULT_DIMENSIONS,
  );

  const requestBody = {
    model,
    input: [DOCUMENT_TEXT, QUERY_TEXT],
    dimensions,
  };

  const startedAt = performance.now();
  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (error) {
    const message = redact(
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
      apiKey,
    );
    console.log(
      JSON.stringify(
        {
          ok: false,
          phase: "request",
          endpoint,
          model,
          dimensions,
          latencyMs: Math.round(performance.now() - startedAt),
          error: message,
        },
        null,
        2,
      ),
    );
    return 1;
  }
  const latencyMs = Math.round(performance.now() - startedAt);
  const rawText = await response.text();

  if (!response.ok) {
    console.log(
      JSON.stringify(
        {
          ok: false,
          phase: "http",
          endpoint,
          model,
          requestedDimensions: dimensions,
          requestFields: Object.keys(requestBody),
          inputCount: requestBody.input.length,
          httpStatus: response.status,
          latencyMs,
          responseHeaders: headerSummary(response.headers, apiKey),
          errorBody: parseErrorBody(rawText, apiKey),
        },
        null,
        2,
      ),
    );
    return 1;
  }

  let payload: unknown;
  try {
    payload = JSON.parse(rawText);
  } catch {
    console.log(
      JSON.stringify(
        {
          ok: false,
          phase: "decode",
          endpoint,
          model,
          httpStatus: response.status,
          latencyMs,
          error: "Response body was not valid JSON",
          bodyPreview: redact(rawText.slice(0, 500), apiKey),
        },
        null,
        2,
      ),
    );
    return 1;
  }

  const body = payload as Record<string, unknown>;
  const data = Array.isArray(body.data) ? body.data : [];
  const vectors = data.map((item) => {
    if (!item || typeof item !== "object") return null;
    const entry = item as Record<string, unknown>;
    return {
      index: typeof entry.index === "number" ? entry.index : null,
      fields: Object.keys(entry),
      embedding: Array.isArray(entry.embedding) ? entry.embedding : null,
    };
  });

  const shapeProblems: string[] = [];
  if (vectors.length !== requestBody.input.length) {
    shapeProblems.push(
      `expected ${requestBody.input.length} data items, received ${vectors.length}`,
    );
  }
  const vectorFacts = vectors.map((item, position) => {
    if (!item || !item.embedding) {
      shapeProblems.push(`data[${position}] is missing an embedding array`);
      return null;
    }
    const values = item.embedding.filter(
      (value): value is number => typeof value === "number" && Number.isFinite(value),
    );
    if (values.length !== item.embedding.length) {
      shapeProblems.push(`data[${position}] has non-numeric embedding values`);
    }
    if (item.embedding.length !== dimensions) {
      shapeProblems.push(
        `data[${position}] embedding length ${item.embedding.length} != requested ${dimensions}`,
      );
    }
    const norm = Math.sqrt(
      item.embedding.reduce(
        (sum, value) =>
          sum + (typeof value === "number" ? value * value : Number.NaN),
        0,
      ),
    );
    return {
      dataIndex: position,
      responseIndex: item.index,
      fields: item.fields,
      dimensions: item.embedding.length,
      finiteValues: values.length === item.embedding.length,
      l2Norm: Number.isFinite(norm) ? Number(norm.toFixed(6)) : null,
      sampleFirst3: item.embedding.slice(0, 3),
    };
  });

  const ok = shapeProblems.length === 0;
  console.log(
    JSON.stringify(
      {
        ok,
        endpoint,
        model,
        requestedDimensions: dimensions,
        requestFields: Object.keys(requestBody),
        inputCount: requestBody.input.length,
        inputKinds: ["document", "query"],
        httpStatus: response.status,
        latencyMs,
        responseHeaders: headerSummary(response.headers, apiKey),
        responseFields: Object.keys(body),
        returnedModel: typeof body.model === "object" && body.model !== null
          ? Object.keys(body.model as Record<string, unknown>)
          : body.model ?? null,
        usage: body.usage ?? null,
        dataItemFields: vectors[0]?.fields ?? [],
        vectorCount: vectors.length,
        vectors: vectorFacts,
        shapeProblems,
      },
      null,
      2,
    ),
  );
  return ok ? 0 : 1;
}

export {};

process.exit(await main());
