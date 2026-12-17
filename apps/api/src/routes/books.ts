import { Hono } from "hono";
import { z } from "zod";
import {
  EmbeddingError,
  EmbeddingRequestError,
  type EmbeddingProvider,
  type EmbeddingResult,
} from "@semantic-books/embeddings";
import {
  DEFAULT_POPULAR_LIMIT,
  bookRowToWork,
  getPopularBooks,
  getSimilarBooks,
  searchBooks,
} from "@semantic-books/engine";
import {
  BookDetailResponseSchema,
  SearchRequestSchema,
} from "@semantic-books/schemas";
import type { ApiContext } from "../context";
import { handleRouteError, jsonError } from "../errors";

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

const PopularQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(50)
    .default(DEFAULT_POPULAR_LIMIT),
  category: z.string().trim().min(1).optional(),
});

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

  routes.get("/popular", async (c) => {
    try {
      const context = await resolveContext();
      const searchParams = new URL(c.req.url).searchParams;
      const raw: Record<string, unknown> = {};
      const limit = searchParams.get("limit");
      if (limit !== null) {
        raw.limit = limit;
      }
      const category = searchParams.get("category");
      if (category !== null) {
        raw.category = category;
      }
      const input = PopularQuerySchema.parse(raw);
      const response = await getPopularBooks(
        {
          limit: input.limit,
          ...(input.category !== undefined
            ? { category: input.category }
            : {}),
        },
        { repository: context.repository }
      );
      return c.json(response);
    } catch (error) {
      return handleRouteError(c, error);
    }
  });

  routes.get("/:id/similar", async (c) => {
    try {
      const context = await resolveContext();
      const input = parseSimilarQuery(
        c.req.param("id"),
        new URL(c.req.url).searchParams
      );
      const response = await getSimilarBooks(input, {
        repository: context.repository,
      });
      if (response === null) {
        return jsonError(c, 404, "not_found", "Book not found");
      }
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

function parseSimilarQuery(workId: string, searchParams: URLSearchParams) {
  const raw: Record<string, unknown> = {};
  for (const key of [
    "author",
    "yearFrom",
    "yearTo",
    "minRating",
    "maxRating",
    "page",
    "limit",
  ] as const) {
    const value = searchParams.get(key);
    if (value !== null) {
      raw[key] = value;
    }
  }

  const categories = searchParams.getAll("category");
  if (categories.length > 0) {
    raw.category = categories.flatMap((value) =>
      value.split(",").map((part) => part.trim())
    );
  }

  const validated = SearchRequestSchema.parse({
    ...raw,
    q: "__similar_route_validation__",
  });

  return {
    workId,
    ...(validated.category !== undefined
      ? { category: validated.category }
      : {}),
    ...(validated.author !== undefined ? { author: validated.author } : {}),
    ...(validated.yearFrom !== undefined
      ? { yearFrom: validated.yearFrom }
      : {}),
    ...(validated.yearTo !== undefined ? { yearTo: validated.yearTo } : {}),
    ...(validated.minRating !== undefined
      ? { minRating: validated.minRating }
      : {}),
    ...(validated.maxRating !== undefined
      ? { maxRating: validated.maxRating }
      : {}),
    page: validated.page,
    limit: validated.limit,
  };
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
