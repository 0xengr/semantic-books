import type { Context } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { ZodError } from "zod";
import { EmbeddingError } from "@semantic-books/embeddings";
import type { ErrorEnvelope } from "@semantic-books/schemas";

export function handleRouteError(c: Context, error: unknown) {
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

export function jsonError(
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
