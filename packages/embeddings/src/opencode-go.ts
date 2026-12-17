import { z } from "zod";
import {
  EmbeddingConfigurationError,
  EmbeddingHttpError,
  EmbeddingInputError,
  EmbeddingRequestError,
  EmbeddingResponseError,
  type EmbeddingProvider,
  type EmbeddingResult,
} from "./provider";

export const OPENCODE_GO_DEFAULT_ENDPOINT =
  "https://opencode.ai/inference/go/openai/v1/embeddings";
export const OPENCODE_GO_DEFAULT_MODEL_ID = "qwen3-embedding-8b";
export const OPENCODE_GO_DEFAULT_DIMENSIONS = 4096;

const DEFAULT_TIMEOUT_MS = 60_000;

export type EmbeddingFetch = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export interface OpenCodeGoEmbeddingProviderOptions {
  apiKey?: string;
  endpoint?: string;
  modelId?: string;
  dimensions?: number;
  fetchImpl?: EmbeddingFetch;
  timeoutMs?: number;
}

const EmbeddingsResponseSchema = z.object({
  model: z.string().min(1),
  data: z
    .array(
      z.object({
        index: z.number().int().min(0),
        embedding: z.array(z.number()),
      })
    )
    .min(1),
});

export class OpenCodeGoEmbeddingProvider implements EmbeddingProvider {
  readonly modelId: string;
  readonly dimensions: number;

  readonly #apiKey: string;
  private readonly endpoint: string;
  private readonly fetchImpl: EmbeddingFetch;
  private readonly timeoutMs: number;

  constructor(options: OpenCodeGoEmbeddingProviderOptions = {}) {
    const apiKey = (
      options.apiKey ??
      process.env.OPENCODE_API_KEY ??
      ""
    ).trim();
    if (apiKey === "") {
      throw new EmbeddingConfigurationError(
        "OPENCODE_API_KEY is required for OpenCode Go embeddings"
      );
    }
    this.#apiKey = apiKey;

    const endpoint = (options.endpoint ?? OPENCODE_GO_DEFAULT_ENDPOINT).trim();
    assertHttpEndpoint(endpoint);
    this.endpoint = endpoint;

    const modelId = (
      options.modelId ?? OPENCODE_GO_DEFAULT_MODEL_ID
    ).trim();
    if (modelId === "") {
      throw new EmbeddingConfigurationError(
        "OpenCode Go embedding model ID must not be empty"
      );
    }
    this.modelId = modelId;

    const dimensions = options.dimensions ?? OPENCODE_GO_DEFAULT_DIMENSIONS;
    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new EmbeddingConfigurationError(
        "OpenCode Go embedding dimensions must be a positive integer"
      );
    }
    this.dimensions = dimensions;

    const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
      throw new EmbeddingConfigurationError(
        "OpenCode Go embedding timeout must be a positive number"
      );
    }
    this.timeoutMs = timeoutMs;

    this.fetchImpl = options.fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async embedDocuments(
    texts: string[],
    templateVersion: string
  ): Promise<EmbeddingResult[]> {
    const version = validateTemplateVersion(templateVersion);
    if (texts.length === 0) {
      return [];
    }
    for (const text of texts) {
      validateEmbeddingText(text);
    }
    return this.requestEmbeddings(texts, version);
  }

  async embedQuery(
    text: string,
    templateVersion: string
  ): Promise<EmbeddingResult> {
    const version = validateTemplateVersion(templateVersion);
    validateEmbeddingText(text);
    const results = await this.requestEmbeddings([text], version);
    const result = results[0];
    if (!result) {
      throw new EmbeddingResponseError(
        "OpenCode Go returned no embedding for the query"
      );
    }
    return result;
  }

  private async requestEmbeddings(
    texts: string[],
    templateVersion: string
  ): Promise<EmbeddingResult[]> {
    const requestBody = {
      model: this.modelId,
      input: texts,
      dimensions: this.dimensions,
    };

    let response: Response;
    try {
      response = await this.fetchImpl(this.endpoint, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${this.#apiKey}`,
        },
        body: JSON.stringify(requestBody),
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      throw new EmbeddingRequestError(
        `OpenCode Go embedding request failed: ${redactSecret(
          describeError(error),
          this.#apiKey
        )}`
      );
    }

    let rawText: string;
    try {
      rawText = await response.text();
    } catch (error) {
      throw new EmbeddingRequestError(
        `Failed to read OpenCode Go embedding response: ${redactSecret(
          describeError(error),
          this.#apiKey
        )}`
      );
    }

    if (!response.ok) {
      const safeBody = truncate(
        redactSecret(rawText, this.#apiKey),
        500
      );
      const suffix = safeBody === "" ? "" : `: ${safeBody}`;
      throw new EmbeddingHttpError(
        `OpenCode Go embedding request failed with HTTP ${response.status}${suffix}`,
        {
          status: response.status,
          retryable: response.status === 429 || response.status >= 500,
        }
      );
    }

    let payload: unknown;
    try {
      payload = JSON.parse(rawText);
    } catch {
      throw new EmbeddingResponseError(
        "OpenCode Go returned a non-JSON embeddings response"
      );
    }

    const parsed = EmbeddingsResponseSchema.safeParse(payload);
    if (!parsed.success) {
      throw new EmbeddingResponseError(
        "OpenCode Go returned an invalid embeddings response"
      );
    }

    const { model, data } = parsed.data;
    if (model !== this.modelId) {
      throw new EmbeddingResponseError(
        `OpenCode Go returned model "${model}" instead of "${this.modelId}"`
      );
    }
    if (data.length !== texts.length) {
      throw new EmbeddingResponseError(
        `OpenCode Go returned ${data.length} embeddings for ${texts.length} inputs`
      );
    }

    const embeddings = new Array<number[] | undefined>(texts.length);
    for (const item of data) {
      if (item.index >= texts.length || embeddings[item.index] !== undefined) {
        throw new EmbeddingResponseError(
          "OpenCode Go returned invalid or duplicate embedding indexes"
        );
      }
      if (item.embedding.length !== this.dimensions) {
        throw new EmbeddingResponseError(
          `OpenCode Go returned ${item.embedding.length} dimensions; expected ${this.dimensions}`
        );
      }
      embeddings[item.index] = normalizeVector(item.embedding);
    }

    return embeddings.map((embedding, position) => {
      if (embedding === undefined) {
        throw new EmbeddingResponseError(
          `OpenCode Go embedding response is missing index ${position}`
        );
      }
      return {
        embedding,
        modelId: model,
        dimensions: this.dimensions,
        templateVersion,
      };
    });
  }
}

function assertHttpEndpoint(endpoint: string): void {
  let url: URL;
  try {
    url = new URL(endpoint);
  } catch {
    throw new EmbeddingConfigurationError(
      "OpenCode Go embedding endpoint must be a valid URL"
    );
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new EmbeddingConfigurationError(
      "OpenCode Go embedding endpoint must use HTTP or HTTPS"
    );
  }
}

function validateTemplateVersion(templateVersion: string): string {
  if (typeof templateVersion !== "string" || templateVersion.trim() === "") {
    throw new EmbeddingInputError(
      "Embedding template version must be a non-empty string"
    );
  }
  return templateVersion.trim();
}

function validateEmbeddingText(text: string): void {
  if (typeof text !== "string" || text.trim() === "") {
    throw new EmbeddingInputError("Embedding input text must not be empty");
  }
}

function normalizeVector(values: number[]): number[] {
  let sumOfSquares = 0;
  for (const value of values) {
    if (!Number.isFinite(value)) {
      throw new EmbeddingResponseError(
        "OpenCode Go returned a non-finite embedding value"
      );
    }
    sumOfSquares += value * value;
  }
  const norm = Math.sqrt(sumOfSquares);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new EmbeddingResponseError(
      "OpenCode Go returned a vector that cannot be normalized"
    );
  }
  return values.map((value) => value / norm);
}

function redactSecret(value: string, secret: string): string {
  if (secret === "") {
    return value;
  }
  return value.split(secret).join("[REDACTED]");
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return `${error.name}: ${error.message}`;
  }
  return String(error);
}

function truncate(text: string, maxLength: number): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength)}...`;
}
