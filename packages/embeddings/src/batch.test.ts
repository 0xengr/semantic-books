import { describe, expect, test } from "bun:test";
import {
  computeEmbeddingInputHash,
  embedDocumentsInBatches,
  normalizeEmbeddingVector,
} from "./batch";
import type {
  EmbeddingProvider,
  EmbeddingResult,
} from "./provider";

interface BatchEmbeddingCall {
  texts: string[];
  templateVersion: string;
}

function makeFakeProvider(
  options: {
    modelId?: string;
    dimensions?: number;
    onDocuments?: (texts: string[], templateVersion: string) => number[][];
  } = {}
): {
  provider: EmbeddingProvider;
  calls: BatchEmbeddingCall[];
} {
  const modelId = options.modelId ?? "fake-embedding";
  const dimensions = options.dimensions ?? 2;
  const calls: BatchEmbeddingCall[] = [];
  const provider: EmbeddingProvider = {
    modelId,
    dimensions,
    async embedDocuments(
      texts: string[],
      templateVersion: string
    ): Promise<EmbeddingResult[]> {
      calls.push({ texts: [...texts], templateVersion });
      const vectors =
        options.onDocuments?.(texts, templateVersion) ??
        texts.map((_, index) => {
          const vector = new Array<number>(dimensions).fill(0);
          vector[index % dimensions] = 1;
          return vector;
        });
      return vectors.map((embedding) => ({
        embedding,
        modelId,
        dimensions,
        templateVersion,
      }));
    },
    async embedQuery(text: string, templateVersion: string) {
      calls.push({ texts: [text], templateVersion });
      const vector = new Array<number>(dimensions).fill(0);
      vector[0] = 1;
      return {
        embedding: vector,
        modelId,
        dimensions,
        templateVersion,
      };
    },
  };
  return { provider, calls };
}

describe("computeEmbeddingInputHash", () => {
  test("is deterministic and covers model, template version, and rendered input", () => {
    const base = {
      modelId: "qwen3-embedding-8b",
      templateVersion: "doc-v1",
      renderedInput: "Title: Example",
    };
    const first = computeEmbeddingInputHash(base);
    const second = computeEmbeddingInputHash({ ...base });

    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(
      computeEmbeddingInputHash({ ...base, modelId: "another-model" })
    ).not.toBe(first);
    expect(
      computeEmbeddingInputHash({ ...base, templateVersion: "doc-v2" })
    ).not.toBe(first);
    expect(
      computeEmbeddingInputHash({
        ...base,
        renderedInput: "Title: Example 2",
      })
    ).not.toBe(first);
  });
});

describe("normalizeEmbeddingVector", () => {
  test("L2-normalizes a vector", () => {
    const normalized = normalizeEmbeddingVector([3, 4]);
    expect(normalized[0]).toBeCloseTo(0.6, 12);
    expect(normalized[1]).toBeCloseTo(0.8, 12);
    expect(
      Math.sqrt(normalized.reduce((sum, value) => sum + value * value, 0))
    ).toBeCloseTo(1, 12);
  });

  test("rejects zero and non-finite vectors", () => {
    expect(() => normalizeEmbeddingVector([0, 0])).toThrow(
      "cannot be normalized"
    );
    expect(() => normalizeEmbeddingVector([1, Number.NaN])).toThrow(
      "non-finite"
    );
    expect(() => normalizeEmbeddingVector([1, Number.POSITIVE_INFINITY])).toThrow(
      "non-finite"
    );
  });
});

describe("embedDocumentsInBatches", () => {
  test("splits documents into batches, preserves order, and normalizes vectors", async () => {
    const progress: Array<{ batchIndex: number; batchCount: number }> = [];
    const { provider, calls } = makeFakeProvider({
      onDocuments: (texts) =>
        texts.map((text) => {
          const value = Number(text.replace("doc-", ""));
          return [3 * value, 4 * value];
        }),
    });

    const results = await embedDocumentsInBatches(
      provider,
      ["doc-1", "doc-2", "doc-3", "doc-4", "doc-5"],
      "doc-v1",
      {
        batchSize: 2,
        onBatch: (event) => {
          progress.push({
            batchIndex: event.batchIndex,
            batchCount: event.batchCount,
          });
        },
      }
    );

    expect(calls.map((call) => call.texts)).toEqual([
      ["doc-1", "doc-2"],
      ["doc-3", "doc-4"],
      ["doc-5"],
    ]);
    expect(calls.every((call) => call.templateVersion === "doc-v1")).toBe(true);
    expect(progress).toEqual([
      { batchIndex: 0, batchCount: 3 },
      { batchIndex: 1, batchCount: 3 },
      { batchIndex: 2, batchCount: 3 },
    ]);
    expect(results).toHaveLength(5);
    expect(results[0]).toEqual({
      embedding: [0.6, 0.8],
      modelId: "fake-embedding",
      dimensions: 2,
      templateVersion: "doc-v1",
    });
    expect(results[4]?.embedding[0]).toBeCloseTo(0.6, 12);
    for (const result of results) {
      const norm = Math.sqrt(
        result.embedding.reduce((sum, value) => sum + value * value, 0)
      );
      expect(norm).toBeCloseTo(1, 12);
    }
  });

  test("returns an empty list without provider calls for empty input", async () => {
    const { provider, calls } = makeFakeProvider();
    expect(
      await embedDocumentsInBatches(provider, [], "doc-v1")
    ).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  test("rejects an invalid batch size before calling the provider", async () => {
    const { provider, calls } = makeFakeProvider();
    await expect(
      embedDocumentsInBatches(provider, ["doc-1"], "doc-v1", { batchSize: 0 })
    ).rejects.toThrow("batchSize must be a positive integer");
    expect(calls).toHaveLength(0);
  });

  test("rejects mismatched provider results and metadata", async () => {
    const texts = ["doc-1", "doc-2"];
    const scenarios: Array<{
      name: string;
      provider: EmbeddingProvider;
      message: string;
    }> = [
      {
        name: "wrong vector count",
        provider: {
          modelId: "fake-embedding",
          dimensions: 2,
          async embedDocuments() {
            return [
              {
                embedding: [1, 0],
                modelId: "fake-embedding",
                dimensions: 2,
                templateVersion: "doc-v1",
              },
            ];
          },
          async embedQuery() {
            throw new Error("unused");
          },
        },
        message: "returned 1 embeddings for 2 inputs",
      },
      {
        name: "wrong model",
        provider: {
          modelId: "fake-embedding",
          dimensions: 2,
          async embedDocuments() {
            return texts.map(() => ({
              embedding: [1, 0],
              modelId: "other-model",
              dimensions: 2,
              templateVersion: "doc-v1",
            }));
          },
          async embedQuery() {
            throw new Error("unused");
          },
        },
        message: "unexpected model",
      },
      {
        name: "wrong dimensions",
        provider: {
          modelId: "fake-embedding",
          dimensions: 2,
          async embedDocuments() {
            return texts.map(() => ({
              embedding: [1, 0],
              modelId: "fake-embedding",
              dimensions: 3,
              templateVersion: "doc-v1",
            }));
          },
          async embedQuery() {
            throw new Error("unused");
          },
        },
        message: "unexpected dimensions",
      },
      {
        name: "wrong template version",
        provider: {
          modelId: "fake-embedding",
          dimensions: 2,
          async embedDocuments() {
            return texts.map(() => ({
              embedding: [1, 0],
              modelId: "fake-embedding",
              dimensions: 2,
              templateVersion: "doc-v0",
            }));
          },
          async embedQuery() {
            throw new Error("unused");
          },
        },
        message: "unexpected template version",
      },
    ];

    for (const scenario of scenarios) {
      await expect(
        embedDocumentsInBatches(scenario.provider, texts, "doc-v1"),
        scenario.name
      ).rejects.toThrow(scenario.message);
    }
  });
});
