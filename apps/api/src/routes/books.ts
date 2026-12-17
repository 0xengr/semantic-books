import { Hono } from "hono";
import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ZodError } from "zod";
import {
  EmbeddingError,
  EmbeddingRequestError,
  type EmbeddingProvider,
  type EmbeddingResult,
} from "@semantic-books/embeddings";
import { bookRowToWork, searchBooks } from "@semantic-books/engine";
import {
  BookDetailResponseSchema,
  type ErrorEnvelope,
} from "@semantic-books/schemas";
import type { ApiContext } from "../context";

export type ApiContextResolver = () => ApiContext | Promise<ApiContext>;

const SINGLE_SEARCH_PARAMS = [
  "q",
  "mode",
  "author",
  "yearFrom",
  "yearTo",
  "minRating",
  "maxRating",
  "page",
  "limit",
] as const;

export function createBooksRoutes(
  resolveContext: ApiContextResolver
): Hono {
  const routes = new Hono();

  routes.get("/search", async (c) => {
    try {
      const context = await resolveContext();
      const input = parseSearchQuery(new URL(c.req.url).searchParams);
      const response = await searchBooks(input, {
        repository: context.repository,
        provider: mapProviderErrors(context.provider),
      });
      return c.json(response);
    } catch (error) {
      return handleRouteError(c, error);
    }
  });

  routes.get("/:id", async (c) => {
    try {
      const context = await resolveContext();
      const row = await context.repository.getById(c.req.param("id"));
      if (row === null) {
        return jsonError(c, 404, "not_found", "Book not found");
      }

      let work;
      try {
        work = BookDetailResponseSchema.parse(bookRowToWork(row));
      } catch {
        return jsonError(c, 500, "internal_error", "Internal server error");
      }
      return c.json(work);
    } catch (error) {
      return handleRouteError(c, error);
    }
  });

  return routes;
}

function parseSearchQuery(searchParams: URLSearchParams): Record<string, unknown> {
  const input: Record<string, unknown> = {};

  for (const key of SINGLE_SEARCH_PARAMS) {
    const value = searchParams.get(key);
    if (value !== null) {
      input[key] = value;
    }
  }

  const categories = searchParams.getAll("category");
  if (categories.length > 0) {
    input.category = categories.flatMap((value) =>
      value.split(",").map((part) => part.trim())
    );
  }

  return input;
}

function mapProviderErrors(provider: EmbeddingProvider): EmbeddingProvider {
  const wrap = async <T>(operation: () => Promise<T>): Promise<T> => {
    try {
      return await operation();
    } catch (error) {
      if (error instanceof EmbeddingError) {
        throw error;
      }
      throw new EmbeddingRequestError("Embedding provider request failed");
    }
  };

  return {
    modelId: provider.modelId,
    dimensions: provider.dimensions,
    embedDocuments(
      texts: string[],
      templateVersion: string
    ): Promise<EmbeddingResult[]> {
      return wrap(() => provider.embedDocuments(texts, templateVersion));
    },
    embedQuery(
      text: string,
      templateVersion: string
    ): Promise<EmbeddingResult> {
      return wrap(() => provider.embedQuery(text, templateVersion));
    },
  };
}

function handleRouteError(c: Context, error: unknown) {
  if (error instanceof ZodError) {
    return jsonError(
      c,
      400,
      "invalid_request",
      "Invalid request parameters",
      {
        issues: error.issues.map((issue) => ({
          path: issue.path.map((part) => String(part)),
          code: issue.code,
          message: issue.message,
        })),
      }
    );
  }

  if (error instanceof EmbeddingError) {
    return jsonError(
      c,
      502,
      "embedding_upstream_error",
      "Embedding provider request failed",
      { retryable: error.retryable }
    );
  }

  return jsonError(c, 500, "internal_error", "Internal server error");
}

function jsonError(
  c: Context,
  status: ContentfulStatusCode,
  code: string,
  message: string,
  details?: unknown
) {
  const envelope: ErrorEnvelope = {
    error: {
      code,
      message,
      ...(details !== undefined ? { details } : {}),
    },
  };
  return c.json(envelope, status);
}
