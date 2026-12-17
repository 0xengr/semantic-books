import { describe, expect, test } from "bun:test";
import {
  OPENCODE_GO_DEFAULT_DIMENSIONS,
  OPENCODE_GO_DEFAULT_ENDPOINT,
  OPENCODE_GO_DEFAULT_MODEL_ID,
  OpenCodeGoEmbeddingProvider,
  type EmbeddingFetch,
} from "./opencode-go";
import {
  EmbeddingConfigurationError,
  EmbeddingHttpError,
  EmbeddingInputError,
  EmbeddingRequestError,
  EmbeddingResponseError,
} from "./provider";
import {
  DESCRIPTION_CHAR_CAP,
  DOCUMENT_TEMPLATE_VERSION,
  QUERY_INSTRUCTION,
  QUERY_TEMPLATE_VERSION,
  renderDocument,
  renderQuery,
} from "./templates";

describe("document template", () => {
  test("exposes a pinned version identifier", () => {
    expect(DOCUMENT_TEMPLATE_VERSION).toBe("doc-v1");
  });

  test("renders only approved fields as labeled lines", () => {
    const text = renderDocument({
      title: "Effective TypeScript",
      subtitle: "62 Specific Ways to Improve Your TypeScript",
      authors: ["Dan Vanderkam"],
      categories: ["Technology", "Software Engineering"],
      subjects: ["TypeScript", "JavaScript", "Type Systems"],
      keywords: ["programming", "type safety"],
      description: "A practical guide to TypeScript.",
    });

    expect(text).toBe(
      [
        "Title: Effective TypeScript",
        "Subtitle: 62 Specific Ways to Improve Your TypeScript",
        "Authors: Dan Vanderkam",
        "Categories: Technology, Software Engineering",
        "Subjects: TypeScript, JavaScript, Type Systems",
        "Keywords: programming, type safety",
        "Description: A practical guide to TypeScript.",
      ].join("\n")
    );
  });

  test("omits missing and empty fields", () => {
    const text = renderDocument({
      title: "Minimal Book",
      authors: ["Ada Lovelace"],
      categories: ["Science"],
      subjects: [],
      keywords: [],
      description: "   ",
    });

    expect(text).toBe(
      ["Title: Minimal Book", "Authors: Ada Lovelace", "Categories: Science"].join(
        "\n"
      )
    );
    expect(text).not.toContain("Subtitle:");
    expect(text).not.toContain("Subjects:");
    expect(text).not.toContain("Keywords:");
    expect(text).not.toContain("Description:");
  });

  test("normalizes whitespace in every rendered field", () => {
    const text = renderDocument({
      title: "  Effective\n  TypeScript  ",
      subtitle: " Ways   to\tImprove ",
      authors: ["  Dan   Vanderkam "],
      categories: [" Technology ", "  Software\tEngineering"],
      subjects: ["Type   Systems"],
      keywords: ["type   safety"],
      description: "Line one.\n\n   Line   two.  ",
    });

    expect(text).toBe(
      [
        "Title: Effective TypeScript",
        "Subtitle: Ways to Improve",
        "Authors: Dan Vanderkam",
        "Categories: Technology, Software Engineering",
        "Subjects: Type Systems",
        "Keywords: type safety",
        "Description: Line one. Line two.",
      ].join("\n")
    );
  });

  test("caps normalized description at 6,000 characters", () => {
    expect(DESCRIPTION_CHAR_CAP).toBe(6000);
    const longDescription = `${"a".repeat(3000)} \n ${"b".repeat(5000)}`;
    const text = renderDocument({
      title: "Long Book",
      authors: ["Author"],
      categories: ["Fiction"],
      subjects: [],
      keywords: [],
      description: longDescription,
    });

    const descriptionLine = text
      .split("\n")
      .find((line) => line.startsWith("Description: "));
    expect(descriptionLine).toBeDefined();
    const renderedDescription = descriptionLine!.slice("Description: ".length);
    expect(renderedDescription.length).toBe(6000);
    expect(renderedDescription).not.toContain("\n");
    expect(renderedDescription).toBe(
      "a".repeat(3000) + " " + "b".repeat(2999)
    );
  });

  test("ignores unapproved fields passed at runtime", () => {
    const input = {
      title: "Scoped Book",
      authors: ["Author"],
      categories: ["Fiction"],
      subjects: [],
      keywords: [],
      description: "Description.",
      rating: 4.8,
      ratingsCount: 12,
      isbn13: ["9780000000002"],
      coverUrl: "https://example.test/cover.jpg",
      publishedDate: "2020-01-01",
    };

    const text = renderDocument(input);

    expect(text).not.toContain("4.8");
    expect(text).not.toContain("9780000000002");
    expect(text).not.toContain("cover.jpg");
    expect(text).not.toContain("2020-01-01");
    expect(text).not.toContain("Rating");
    expect(text).not.toContain("ISBN");
  });
});

describe("query template", () => {
  test("exposes a pinned version identifier", () => {
    expect(QUERY_TEMPLATE_VERSION).toBe("query-v1");
  });

  test("renders the Qwen query instruction format with normalized query text", () => {
    const text = renderQuery("  human   psychology\n books ");

    expect(text).toBe(
      [
        `Instruct: ${QUERY_INSTRUCTION}`,
        "Query: human psychology books",
      ].join("\n")
    );
    expect(QUERY_INSTRUCTION).toBe(
      "Given a web search query, retrieve relevant passages that answer the query"
    );
  });

  test("rejects an empty normalized query", () => {
    expect(() => renderQuery("   \n\t ")).toThrow("Query text must not be empty");
  });
});

const TEST_API_KEY = "oc_test_secret_key_never_log_me";

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: {
      "content-type": "application/json",
      ...init?.headers,
    },
  });
}

function embeddingsResponse(
  model: string,
  vectors: number[][],
  indices?: number[]
): Response {
  return jsonResponse({
    object: "list",
    model,
    data: vectors.map((embedding, position) => ({
      object: "embedding",
      index: indices?.[position] ?? position,
      embedding,
    })),
    usage: { prompt_tokens: 12, total_tokens: 12 },
  });
}

function unitVector(dimensions: number, offset: number): number[] {
  const vector = new Array<number>(dimensions).fill(0);
  vector[offset] = 1;
  return vector;
}

function createProvider(
  fetchImpl: EmbeddingFetch,
  options: { dimensions?: number } = {}
): OpenCodeGoEmbeddingProvider {
  return new OpenCodeGoEmbeddingProvider({
    apiKey: TEST_API_KEY,
    fetchImpl,
    dimensions: options.dimensions ?? 4096,
  });
}

describe("OpenCodeGoEmbeddingProvider", () => {
  test("uses the verified endpoint, model, and 4096 dimensions by default", async () => {
    expect(OPENCODE_GO_DEFAULT_ENDPOINT).toBe(
      "https://opencode.ai/inference/go/openai/v1/embeddings"
    );
    expect(OPENCODE_GO_DEFAULT_MODEL_ID).toBe("qwen3-embedding-8b");
    expect(OPENCODE_GO_DEFAULT_DIMENSIONS).toBe(4096);

    const requests: Array<{ url: string; init?: RequestInit }> = [];
    const inputs = ["doc one", "doc two"];
    const provider = new OpenCodeGoEmbeddingProvider({
      apiKey: TEST_API_KEY,
      fetchImpl: async (url, init) => {
        requests.push({ url, init });
        return embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [
          unitVector(4096, 0),
          unitVector(4096, 1),
        ]);
      },
    });

    const results = await provider.embedDocuments(inputs, DOCUMENT_TEMPLATE_VERSION);

    expect(provider.modelId).toBe("qwen3-embedding-8b");
    expect(provider.dimensions).toBe(4096);
    expect(requests).toHaveLength(1);
    const request = requests[0]!;
    expect(request.url).toBe(
      "https://opencode.ai/inference/go/openai/v1/embeddings"
    );
    expect(request.init?.method).toBe("POST");
    const headers = new Headers(request.init?.headers);
    expect(headers.get("content-type")).toContain("application/json");
    expect(headers.get("authorization")).toBe(`Bearer ${TEST_API_KEY}`);
    expect(JSON.parse(String(request.init?.body))).toEqual({
      model: "qwen3-embedding-8b",
      input: inputs,
      dimensions: 4096,
    });

    expect(results).toHaveLength(2);
    expect(results[0]).toEqual({
      embedding: unitVector(4096, 0),
      modelId: "qwen3-embedding-8b",
      dimensions: 4096,
      templateVersion: "doc-v1",
    });
    expect(results[1]?.embedding).toEqual(unitVector(4096, 1));
  });

  test("embeds a query as a single input with query template metadata", async () => {
    let seenBody: unknown;
    const provider = createProvider(
      async (_url, init) => {
        seenBody = JSON.parse(String(init?.body));
        return embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [[1, 0]]);
      },
      { dimensions: 2 }
    );

    const result = await provider.embedQuery(
      "Instruct: test\nQuery: books about psychology",
      QUERY_TEMPLATE_VERSION
    );

    expect(seenBody).toEqual({
      model: "qwen3-embedding-8b",
      input: ["Instruct: test\nQuery: books about psychology"],
      dimensions: 2,
    });
    expect(result).toEqual({
      embedding: [1, 0],
      modelId: "qwen3-embedding-8b",
      dimensions: 2,
      templateVersion: "query-v1",
    });
  });

  test("normalizes vectors and restores response index order", async () => {
    const provider = createProvider(
      async () =>
        embeddingsResponse(
          OPENCODE_GO_DEFAULT_MODEL_ID,
          [
            [0, 4],
            [3, 4],
          ],
          [1, 0]
        ),
      { dimensions: 2 }
    );

    const results = await provider.embedDocuments(
      ["first", "second"],
      DOCUMENT_TEMPLATE_VERSION
    );

    expect(results[0]?.embedding[0]).toBeCloseTo(0.6, 12);
    expect(results[0]?.embedding[1]).toBeCloseTo(0.8, 12);
    expect(results[1]?.embedding).toEqual([0, 1]);
    const norm = Math.sqrt(
      results[0]!.embedding.reduce((sum, value) => sum + value * value, 0)
    );
    expect(norm).toBeCloseTo(1, 12);
  });

  test("returns an empty list without calling the provider for empty input", async () => {
    let calls = 0;
    const provider = createProvider(async () => {
      calls += 1;
      return embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [[1, 0]]);
    }, { dimensions: 2 });

    expect(await provider.embedDocuments([], DOCUMENT_TEMPLATE_VERSION)).toEqual(
      []
    );
    expect(calls).toBe(0);
  });

  test("fails clearly when OPENCODE_API_KEY is missing", () => {
    const previousKey = process.env.OPENCODE_API_KEY;
    delete process.env.OPENCODE_API_KEY;
    try {
      let caught: unknown;
      try {
        new OpenCodeGoEmbeddingProvider();
      } catch (error) {
        caught = error;
      }
      expect(caught).toBeInstanceOf(EmbeddingConfigurationError);
      const error = caught as EmbeddingConfigurationError;
      expect(error.code).toBe("configuration");
      expect(error.retryable).toBe(false);
      expect(error.message).toContain("OPENCODE_API_KEY");
      expect(error.message).not.toContain(TEST_API_KEY);
    } finally {
      if (previousKey === undefined) {
        delete process.env.OPENCODE_API_KEY;
      } else {
        process.env.OPENCODE_API_KEY = previousKey;
      }
    }
  });

  test("rejects invalid input before making a request", async () => {
    let calls = 0;
    const provider = createProvider(async () => {
      calls += 1;
      return embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [[1, 0]]);
    }, { dimensions: 2 });

    let caught: unknown;
    try {
      await provider.embedDocuments(["valid", "   "], DOCUMENT_TEMPLATE_VERSION);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EmbeddingInputError);
    expect((caught as EmbeddingInputError).code).toBe("invalid_input");
    expect(calls).toBe(0);
  });

  test("maps authentication errors to non-retryable typed errors without leaking the key", async () => {
    const provider = createProvider(async () =>
      jsonResponse(
        {
          error: {
            type: "authentication_error",
            message: `Invalid key ${TEST_API_KEY}`,
          },
        },
        { status: 401 }
      )
    );

    let caught: unknown;
    try {
      await provider.embedDocuments(["text"], DOCUMENT_TEMPLATE_VERSION);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EmbeddingHttpError);
    const error = caught as EmbeddingHttpError;
    expect(error.code).toBe("http_error");
    expect(error.status).toBe(401);
    expect(error.retryable).toBe(false);
    expect(error.message).not.toContain(TEST_API_KEY);
    expect(error.message).toContain("[REDACTED]");
  });

  test("maps rate-limit and server errors to retryable typed errors", async () => {
    for (const status of [429, 500, 503]) {
      const provider = createProvider(async () =>
        jsonResponse({ error: { message: "upstream unavailable" } }, { status })
      );

      let caught: unknown;
      try {
        await provider.embedDocuments(["text"], DOCUMENT_TEMPLATE_VERSION);
      } catch (error) {
        caught = error;
      }

      expect(caught).toBeInstanceOf(EmbeddingHttpError);
      const error = caught as EmbeddingHttpError;
      expect(error.status).toBe(status);
      expect(error.retryable).toBe(true);
    }
  });

  test("maps network failures to retryable errors and redacts the key", async () => {
    const provider = createProvider(async () => {
      throw new Error(`socket closed while using ${TEST_API_KEY}`);
    });

    let caught: unknown;
    try {
      await provider.embedQuery("Query text", QUERY_TEMPLATE_VERSION);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EmbeddingRequestError);
    const error = caught as EmbeddingRequestError;
    expect(error.code).toBe("request_failed");
    expect(error.retryable).toBe(true);
    expect(error.message).not.toContain(TEST_API_KEY);
    expect(error.message).toContain("[REDACTED]");
  });

  test("rejects non-JSON responses with an invalid response error", async () => {
    const provider = createProvider(
      async () => new Response("<html>bad gateway</html>", { status: 200 })
    );

    let caught: unknown;
    try {
      await provider.embedDocuments(["text"], DOCUMENT_TEMPLATE_VERSION);
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(EmbeddingResponseError);
    const error = caught as EmbeddingResponseError;
    expect(error.code).toBe("invalid_response");
    expect(error.retryable).toBe(false);
  });

  test("rejects dimension, count, model, and vector-shape mismatches", async () => {
    const cases: Array<{
      name: string;
      response: () => Response;
      embed: (provider: OpenCodeGoEmbeddingProvider) => Promise<unknown>;
    }> = [
      {
        name: "wrong dimensions",
        response: () => embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [[1]]),
        embed: (provider) =>
          provider.embedQuery("Query text", QUERY_TEMPLATE_VERSION),
      },
      {
        name: "wrong count",
        response: () =>
          embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [
            [1, 0],
            [0, 1],
          ]),
        embed: (provider) =>
          provider.embedQuery("Query text", QUERY_TEMPLATE_VERSION),
      },
      {
        name: "wrong model",
        response: () => embeddingsResponse("some-other-model", [[1, 0]]),
        embed: (provider) =>
          provider.embedQuery("Query text", QUERY_TEMPLATE_VERSION),
      },
      {
        name: "zero vector",
        response: () =>
          embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [[0, 0]]),
        embed: (provider) =>
          provider.embedQuery("Query text", QUERY_TEMPLATE_VERSION),
      },
      {
        name: "duplicate index",
        response: () =>
          embeddingsResponse(
            OPENCODE_GO_DEFAULT_MODEL_ID,
            [
              [1, 0],
              [0, 1],
            ],
            [0, 0]
          ),
        embed: (provider) =>
          provider.embedDocuments(["first", "second"], DOCUMENT_TEMPLATE_VERSION),
      },
    ];

    for (const testCase of cases) {
      const provider = createProvider(async () => testCase.response(), {
        dimensions: 2,
      });
      let caught: unknown;
      try {
        await testCase.embed(provider);
      } catch (error) {
        caught = error;
      }
      expect(caught, testCase.name).toBeInstanceOf(EmbeddingResponseError);
    }
  });

  test("never logs the API key on success or failure", async () => {
    const logged: unknown[] = [];
    const originalLog = console.log;
    const originalError = console.error;
    const originalWarn = console.warn;
    console.log = (...args: unknown[]) => logged.push(args);
    console.error = (...args: unknown[]) => logged.push(args);
    console.warn = (...args: unknown[]) => logged.push(args);

    try {
      const failing = createProvider(async () =>
        jsonResponse(
          { error: { message: `bad key ${TEST_API_KEY}` } },
          { status: 401 }
        )
      );
      try {
        await failing.embedDocuments(["text"], DOCUMENT_TEMPLATE_VERSION);
      } catch {
        // Expected failure; the assertion is about what was logged.
      }

      const succeeding = createProvider(
        async () =>
          embeddingsResponse(OPENCODE_GO_DEFAULT_MODEL_ID, [[1, 0]]),
        { dimensions: 2 }
      );
      await succeeding.embedQuery("Query text", QUERY_TEMPLATE_VERSION);

      expect(JSON.stringify(logged)).not.toContain(TEST_API_KEY);
    } finally {
      console.log = originalLog;
      console.error = originalError;
      console.warn = originalWarn;
    }
  });
});
