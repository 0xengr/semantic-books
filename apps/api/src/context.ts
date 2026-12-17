import { OpenCodeGoEmbeddingProvider } from "@semantic-books/embeddings";
import type { EmbeddingProvider } from "@semantic-books/embeddings";
import { BookRepository } from "@semantic-books/engine";
import type { BookRow, SearchRepository } from "@semantic-books/engine";

export interface ApiRepository extends SearchRepository {
  getById(id: string): Promise<BookRow | null>;
}

export interface ApiContext {
  repository: ApiRepository;
  provider: EmbeddingProvider;
}

export interface CreateApiContextOptions {
  repository?: ApiRepository;
  provider?: EmbeddingProvider;
  dbPath?: string;
  env?: Record<string, string | undefined>;
}

export async function createApiContext(
  options: CreateApiContextOptions = {}
): Promise<ApiContext> {
  const env = options.env ?? process.env;

  if (options.repository !== undefined && options.provider !== undefined) {
    return {
      repository: options.repository,
      provider: options.provider,
    };
  }

  const provider = options.provider ?? createProviderFromEnv(env);
  if (options.repository !== undefined) {
    return { repository: options.repository, provider };
  }

  const dbPath = options.dbPath ?? env.LANCEDB_PATH ?? ".data/lancedb";
  const repository = await BookRepository.openExisting({
    dbPath,
    dimensions: provider.dimensions,
  });
  if (repository === null) {
    throw new Error(
      `LanceDB index not found at ${dbPath}. Run bun run embed first.`
    );
  }

  return { repository, provider };
}

function createProviderFromEnv(
  env: Record<string, string | undefined>
): EmbeddingProvider {
  const dimensionsRaw = env.OPENCODE_EMBEDDING_DIMENSIONS;
  let dimensions: number | undefined;
  if (dimensionsRaw !== undefined && dimensionsRaw.trim() !== "") {
    dimensions = Number(dimensionsRaw);
    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new Error("OPENCODE_EMBEDDING_DIMENSIONS must be a positive integer");
    }
  }

  const apiKey = env.OPENCODE_API_KEY;
  return new OpenCodeGoEmbeddingProvider({
    ...(apiKey !== undefined ? { apiKey } : {}),
    ...(env.OPENCODE_EMBEDDINGS_URL
      ? { endpoint: env.OPENCODE_EMBEDDINGS_URL }
      : {}),
    ...(env.OPENCODE_EMBEDDING_MODEL
      ? { modelId: env.OPENCODE_EMBEDDING_MODEL }
      : {}),
    ...(dimensions !== undefined ? { dimensions } : {}),
  });
}
