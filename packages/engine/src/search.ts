import {
  QUERY_TEMPLATE_VERSION,
  normalizeEmbeddingVector,
  renderQuery,
  type EmbeddingProvider,
} from "@semantic-books/embeddings";
import {
  BookSummarySchema,
  SearchFiltersSchema,
  SearchRequestSchema,
  SearchResponseSchema,
  type BookSummary,
  type ExactMatch,
  type MatchType,
  type SearchFilters,
  type SearchResponse,
  type SearchResultItem,
} from "@semantic-books/schemas";
import { findExactMatch, type ExactMatchRepository } from "./exact";
import { buildFilterWhereClause, hasActiveFilters } from "./filters";
import {
  RETRIEVAL_DEPTH,
  boostLexicalHits,
  retrieveHybrid,
  retrieveLexicalCandidates,
  retrieveVectorCandidates,
  type HybridSearchRepository,
} from "./hybrid";
import { SEARCH_RESULT_WINDOW, paginateResults } from "./pagination";
import type { BookQueryOptions } from "./repository";
import type { BookRow } from "./schema";

export { SEARCH_RESULT_WINDOW } from "./pagination";

export interface SearchRepository
  extends ExactMatchRepository, HybridSearchRepository {
  query(options?: BookQueryOptions): Promise<BookRow[]>;
}

export interface SearchBooksDependencies {
  repository: SearchRepository;
  provider: EmbeddingProvider;
}

export async function searchBooks(
  input: unknown,
  dependencies: SearchBooksDependencies
): Promise<SearchResponse> {
  const request = SearchRequestSchema.parse(input);
  const filters = extractFilters(request);
  const queryText = request.q ?? "";
  const hasQuery = queryText !== "";
  const isBrowse = !hasQuery && hasActiveFilters(filters);
  const where = buildFilterWhereClause(filters);

  let retrievalMode: SearchResponse["retrievalMode"];
  let exactMatch: ExactMatch;
  let ranked: SearchResultItem[];
  let capRetrievalWindow = true;

  if (isBrowse) {
    const rows = await dependencies.repository.query(
      where !== undefined ? { where } : {}
    );
    rows.sort(compareBrowseRows);
    ranked = rows.map((row) => toResultItem(row, null, ["lexical"]));
    exactMatch = notApplicableExactMatch();
    retrievalMode = "browse";
    capRetrievalWindow = false;
  } else if (request.mode === "semantic") {
    const queryVector = await embedSearchQuery(
      dependencies.provider,
      queryText
    );
    const hits = await retrieveVectorCandidates(queryVector, {
      repository: dependencies.repository,
      depth: RETRIEVAL_DEPTH,
      ...(where !== undefined ? { where } : {}),
    });
    ranked = hits.map((hit) =>
      toResultItem(hit.row, hit.similarity, ["semantic"])
    );
    exactMatch = notApplicableExactMatch();
    retrievalMode = "semantic";
  } else if (request.mode === "lexical") {
    const exact = await findExactMatch({
      repository: dependencies.repository,
      query: queryText,
      filters,
    });
    exactMatch = exact.exactMatch;
    const exactIds = new Set(exact.rows.map((row) => row.id));
    const lexicalHits = await retrieveLexicalCandidates(queryText, {
      repository: dependencies.repository,
      depth: RETRIEVAL_DEPTH,
      ...(where !== undefined ? { where } : {}),
    });
    const boostedHits = boostLexicalHits(queryText, lexicalHits);
    ranked = [
      ...exact.rows.map((row) => toResultItem(row, null, ["exact"])),
      ...boostedHits
        .filter((hit) => !exactIds.has(hit.row.id))
        .map((hit) => toResultItem(hit.row, null, ["lexical"])),
    ];
    retrievalMode = "lexical";
  } else {
    const exact = await findExactMatch({
      repository: dependencies.repository,
      query: queryText,
      filters,
    });
    exactMatch = exact.exactMatch;
    const exactIds = new Set(exact.rows.map((row) => row.id));
    const queryVector = await embedSearchQuery(
      dependencies.provider,
      queryText
    );
    const hybridResults = await retrieveHybrid({
      repository: dependencies.repository,
      queryText,
      queryVector,
      depth: RETRIEVAL_DEPTH,
      expandLexicalQuery: true,
      ...(where !== undefined ? { where } : {}),
    });
    ranked = [
      ...exact.rows.map((row) => toResultItem(row, null, ["exact"])),
      ...hybridResults
        .filter((result) => !exactIds.has(result.row.id))
        .map((result) =>
          toResultItem(result.row, result.similarity, result.matchTypes)
        ),
    ];
    retrievalMode = "hybrid";
  }

  const windowed = capRetrievalWindow
    ? ranked.slice(0, SEARCH_RESULT_WINDOW)
    : ranked;
  const { items, pagination } = paginateResults(windowed, {
    page: request.page,
    limit: request.limit,
  });

  return SearchResponseSchema.parse({
    query: queryText,
    mode: request.mode,
    retrievalMode,
    exactMatch,
    results: items,
    pagination,
    filters,
  });
}

async function embedSearchQuery(
  provider: EmbeddingProvider,
  queryText: string
): Promise<number[]> {
  const rendered = renderQuery(queryText);
  const result = await provider.embedQuery(rendered, QUERY_TEMPLATE_VERSION);
  return normalizeEmbeddingVector(result.embedding);
}

function extractFilters(
  request: ReturnType<typeof SearchRequestSchema.parse>
): SearchFilters {
  return SearchFiltersSchema.parse({
    ...(request.category !== undefined ? { category: request.category } : {}),
    ...(request.author !== undefined ? { author: request.author } : {}),
    ...(request.yearFrom !== undefined ? { yearFrom: request.yearFrom } : {}),
    ...(request.yearTo !== undefined ? { yearTo: request.yearTo } : {}),
    ...(request.minRating !== undefined
      ? { minRating: request.minRating }
      : {}),
    ...(request.maxRating !== undefined
      ? { maxRating: request.maxRating }
      : {}),
  });
}

function notApplicableExactMatch(): ExactMatch {
  return {
    status: "not_applicable",
    queryKind: null,
    workIds: [],
  };
}

function toResultItem(
  row: BookRow,
  similarity: number | null,
  matchTypes: MatchType[]
): SearchResultItem {
  return {
    book: toBookSummary(row),
    similarity,
    matchTypes,
  };
}

function toBookSummary(row: BookRow): BookSummary {
  return BookSummarySchema.parse({
    id: row.id,
    title: row.title,
    authors: [...row.authors],
    description: row.description,
    categories: [...row.categories],
    ...(row.coverUrl !== null ? { coverUrl: row.coverUrl } : {}),
    ...(row.rating !== null ? { rating: row.rating } : {}),
    ...(row.ratingsCount !== null ? { ratingsCount: row.ratingsCount } : {}),
    ...(row.publishedYear !== null ? { publishedYear: row.publishedYear } : {}),
  });
}

function compareBrowseRows(left: BookRow, right: BookRow): number {
  const ratingOrder = compareNullableDescending(left.rating, right.rating);
  if (ratingOrder !== 0) {
    return ratingOrder;
  }
  const countOrder = compareNullableDescending(
    left.ratingsCount,
    right.ratingsCount
  );
  if (countOrder !== 0) {
    return countOrder;
  }
  return left.id.localeCompare(right.id);
}

function compareNullableDescending(
  left: number | null,
  right: number | null
): number {
  if (left === right) {
    return 0;
  }
  if (left === null) {
    return 1;
  }
  if (right === null) {
    return -1;
  }
  return right - left;
}
