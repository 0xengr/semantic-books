import type { MatchType } from "@semantic-books/schemas";
import { normalizeTitle } from "./query-normalize";
import type {
  BookTextSearchHit,
  BookTextSearchOptions,
  BookVectorSearchHit,
  BookVectorSearchOptions,
} from "./repository";
import { reciprocalRankFusion, type RrfCandidate } from "./rrf";
import type { BookRow } from "./schema";

export const RETRIEVAL_DEPTH = 50;
export const HYBRID_RESULT_LIMIT = 50;

export interface HybridSearchRepository {
  vectorSearch(
    vector: number[],
    options?: BookVectorSearchOptions
  ): Promise<BookVectorSearchHit[]>;
  fullTextSearch(
    queryText: string,
    options?: BookTextSearchOptions
  ): Promise<BookTextSearchHit[]>;
}

export interface CandidateRetrievalOptions {
  repository: HybridSearchRepository;
  where?: string;
  depth?: number;
}

export interface HybridRetrievalOptions {
  repository: HybridSearchRepository;
  queryText: string;
  queryVector: number[];
  where?: string;
  depth?: number;
  limit?: number;
}

export interface FuseHybridOptions {
  queryText: string;
  semanticHits: readonly BookVectorSearchHit[];
  lexicalHits: readonly BookTextSearchHit[];
  limit?: number;
}

export interface HybridSearchResult {
  row: BookRow;
  similarity: number | null;
  matchTypes: MatchType[];
  fusedScore: number;
  semanticRank: number | null;
  lexicalRank: number | null;
}

interface CandidateWithId<T> extends RrfCandidate {
  hit: T;
}

export async function retrieveVectorCandidates(
  vector: number[],
  options: CandidateRetrievalOptions
): Promise<BookVectorSearchHit[]> {
  const depth = options.depth ?? RETRIEVAL_DEPTH;
  assertPositiveInteger("depth", depth);
  return options.repository.vectorSearch(vector, {
    limit: depth,
    ...(options.where?.trim() ? { where: options.where } : {}),
  });
}

export async function retrieveLexicalCandidates(
  queryText: string,
  options: CandidateRetrievalOptions
): Promise<BookTextSearchHit[]> {
  const depth = options.depth ?? RETRIEVAL_DEPTH;
  assertPositiveInteger("depth", depth);
  return options.repository.fullTextSearch(queryText, {
    limit: depth,
    ...(options.where?.trim() ? { where: options.where } : {}),
  });
}

export async function retrieveHybrid(
  options: HybridRetrievalOptions
): Promise<HybridSearchResult[]> {
  const candidateOptions: CandidateRetrievalOptions = {
    repository: options.repository,
    ...(options.where !== undefined ? { where: options.where } : {}),
    ...(options.depth !== undefined ? { depth: options.depth } : {}),
  };

  const [semanticHits, lexicalHits] = await Promise.all([
    retrieveVectorCandidates(options.queryVector, candidateOptions),
    retrieveLexicalCandidates(options.queryText, candidateOptions),
  ]);

  return fuseHybridResults({
    queryText: options.queryText,
    semanticHits,
    lexicalHits,
    ...(options.limit !== undefined ? { limit: options.limit } : {}),
  });
}

export function boostLexicalHits<T extends { row: BookRow }>(
  queryText: string,
  hits: readonly T[]
): T[] {
  const normalizedQuery = normalizeTitle(queryText);
  if (normalizedQuery === "") {
    return [...hits];
  }

  const boosted: T[] = [];
  const rest: T[] = [];
  for (const hit of hits) {
    const matchesAuthor = hit.row.authors.some(
      (author) => normalizeTitle(author) === normalizedQuery
    );
    const matchesPublisher =
      hit.row.publisher !== null &&
      normalizeTitle(hit.row.publisher) === normalizedQuery;
    if (matchesAuthor || matchesPublisher) {
      boosted.push(hit);
    } else {
      rest.push(hit);
    }
  }
  return [...boosted, ...rest];
}

export function fuseHybridResults(
  options: FuseHybridOptions
): HybridSearchResult[] {
  const limit = options.limit ?? HYBRID_RESULT_LIMIT;
  assertPositiveInteger("limit", limit);

  const semantic: Array<CandidateWithId<BookVectorSearchHit>> =
    options.semanticHits.map((hit) => ({ id: hit.row.id, hit }));
  const lexical: Array<CandidateWithId<BookTextSearchHit>> = boostLexicalHits(
    options.queryText,
    options.lexicalHits
  ).map((hit) => ({ id: hit.row.id, hit }));

  const fused = reciprocalRankFusion(semantic, lexical);
  const results = fused.map((entry): HybridSearchResult => {
    const semanticHit = entry.semantic?.hit ?? null;
    const lexicalHit = entry.lexical?.hit ?? null;
    const row = semanticHit?.row ?? lexicalHit?.row;
    if (row === undefined) {
      throw new Error(`Fused result ${entry.id} is missing a book row`);
    }

    const matchTypes: MatchType[] = [];
    if (semanticHit !== null) {
      matchTypes.push("semantic");
    }
    if (lexicalHit !== null) {
      matchTypes.push("lexical");
    }

    return {
      row,
      similarity: semanticHit !== null ? semanticHit.similarity : null,
      matchTypes,
      fusedScore: entry.score,
      semanticRank: entry.semanticRank,
      lexicalRank: entry.lexicalRank,
    };
  });

  results.sort(compareHybridResults);
  return results.slice(0, limit);
}

export function compareHybridResults(
  left: HybridSearchResult,
  right: HybridSearchResult
): number {
  if (left.fusedScore !== right.fusedScore) {
    return right.fusedScore - left.fusedScore;
  }
  const ratingOrder = compareNullableDescending(
    left.row.rating,
    right.row.rating
  );
  if (ratingOrder !== 0) {
    return ratingOrder;
  }
  const ratingsCountOrder = compareNullableDescending(
    left.row.ratingsCount,
    right.row.ratingsCount
  );
  if (ratingsCountOrder !== 0) {
    return ratingsCountOrder;
  }
  return left.row.id.localeCompare(right.row.id);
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

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
}
