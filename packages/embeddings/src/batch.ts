import { createHash } from "node:crypto";
import type { EmbeddingProvider, EmbeddingResult } from "./provider";

export const DEFAULT_EMBEDDING_BATCH_SIZE = 32;

export interface EmbeddingInputHashInput {
  modelId: string;
  templateVersion: string;
  renderedInput: string;
}

export function computeEmbeddingInputHash(
  input: EmbeddingInputHashInput
): string {
  return createHash("sha256")
    .update(
      JSON.stringify([
        input.modelId,
        input.templateVersion,
        input.renderedInput,
      ])
    )
    .digest("hex");
}

export function normalizeEmbeddingVector(vector: number[]): number[] {
  let sumOfSquares = 0;
  for (const value of vector) {
    if (!Number.isFinite(value)) {
      throw new Error("Embedding vector contains a non-finite value");
    }
    sumOfSquares += value * value;
  }
  const norm = Math.sqrt(sumOfSquares);
  if (!Number.isFinite(norm) || norm === 0) {
    throw new Error("Embedding vector cannot be normalized");
  }
  return vector.map((value) => value / norm);
}

export interface BatchEmbeddingProgress {
  batchIndex: number;
  batchCount: number;
  start: number;
  count: number;
}

export interface BatchEmbeddingOptions {
  batchSize?: number;
  onBatch?: (progress: BatchEmbeddingProgress) => void;
}

export async function embedDocumentsInBatches(
  provider: EmbeddingProvider,
  texts: string[],
  templateVersion: string,
  options: BatchEmbeddingOptions = {}
): Promise<EmbeddingResult[]> {
  const batchSize = options.batchSize ?? DEFAULT_EMBEDDING_BATCH_SIZE;
  if (!Number.isInteger(batchSize) || batchSize <= 0) {
    throw new Error("batchSize must be a positive integer");
  }
  if (texts.length === 0) {
    return [];
  }

  const batchCount = Math.ceil(texts.length / batchSize);
  const results: EmbeddingResult[] = [];

  for (
    let start = 0, batchIndex = 0;
    start < texts.length;
    start += batchSize, batchIndex += 1
  ) {
    const batch = texts.slice(start, start + batchSize);
    const batchResults = await provider.embedDocuments(batch, templateVersion);
    if (batchResults.length !== batch.length) {
      throw new Error(
        `Embedding provider returned ${batchResults.length} embeddings for ${batch.length} inputs`
      );
    }

    for (const result of batchResults) {
      if (result.modelId !== provider.modelId) {
        throw new Error(
          `Embedding provider returned unexpected model "${result.modelId}"`
        );
      }
      if (result.dimensions !== provider.dimensions) {
        throw new Error(
          `Embedding provider returned unexpected dimensions ${result.dimensions}`
        );
      }
      if (result.templateVersion !== templateVersion) {
        throw new Error(
          `Embedding provider returned unexpected template version "${result.templateVersion}"`
        );
      }
      if (result.embedding.length !== provider.dimensions) {
        throw new Error(
          `Embedding provider returned ${result.embedding.length} values; expected ${provider.dimensions}`
        );
      }
      results.push({
        ...result,
        embedding: normalizeEmbeddingVector(result.embedding),
      });
    }

    options.onBatch?.({
      batchIndex,
      batchCount,
      start,
      count: batch.length,
    });
  }

  return results;
}
