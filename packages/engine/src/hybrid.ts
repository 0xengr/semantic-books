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
export const HYBRID_QUERY_EXPANSION_HITS = 3;
export const HYBRID_QUERY_EXPANSION_SUBJECTS = 4;
export const HYBRID_QUERY_EXPANSION_KEYWORDS = 2;
export const HYBRID_QUERY_EXPANSION_DESCRIPTION_TOKENS = 15;

const EXPANSION_STOP_WORDS = new Set(
  "a an and are as at be been being book books but by can could did do does for from had has have he her his how i if in into is it its may might more most not of on or our over said she should so some such than that the their them then there these they this those to too under up was we were what when where which while who will with would you your".split(
    " "
  )
);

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
  expandLexicalQuery?: boolean;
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

  if (options.expandLexicalQuery === true) {
    const semanticHits = await retrieveVectorCandidates(
      options.queryVector,
      candidateOptions
    );
    const lexicalQueryText = buildHybridLexicalQuery(
      options.queryText,
      semanticHits
    );
    const lexicalHits = await retrieveLexicalCandidates(
      lexicalQueryText,
      candidateOptions
    );
    return fuseHybridResults({
      queryText: options.queryText,
      semanticHits,
      lexicalHits,
      ...(options.limit !== undefined ? { limit: options.limit } : {}),
    });
  }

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

export function buildHybridLexicalQuery(
  queryText: string,
  semanticHits: readonly BookVectorSearchHit[]
): string {
  if (semanticHits.length === 0) {
    return queryText;
  }
  const parts: string[] = [queryText];
  for (const hit of semanticHits.slice(0, HYBRID_QUERY_EXPANSION_HITS)) {
    const row = hit.row;
    parts.push(...row.subjects.slice(0, HYBRID_QUERY_EXPANSION_SUBJECTS));
    parts.push(...row.keywords.slice(0, HYBRID_QUERY_EXPANSION_KEYWORDS));
    const descriptionTokens = tokenizeForExpansion(row.description).slice(
      0,
      HYBRID_QUERY_EXPANSION_DESCRIPTION_TOKENS
    );
    if (descriptionTokens.length > 0) {
      parts.push(descriptionTokens.join(" "));
    }
  }
  return parts
    .map((part) => part.trim())
    .filter((part) => part !== "")
    .join(" ");
}

function tokenizeForExpansion(text: string): string[] {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(
      (token) =>
        token.length >= 3 && !EXPANSION_STOP_WORDS.has(token)
    );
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
