import { readFile } from "node:fs/promises";
import {
  OpenCodeGoEmbeddingProvider,
  type EmbeddingProvider,
  type EmbeddingResult,
} from "../packages/embeddings/src/index";
import {
  BookRepository,
  getSimilarBooks,
  searchBooks,
  type BookRow,
  type SearchRepository,
  type SimilarBooksInput,
  type SimilarBooksRepository,
} from "../packages/engine/src/index";
import type {
  SearchResponse,
  SimilarBooksResponse,
} from "../packages/schemas/src/index";
import { computeRankingMetrics, meanMetrics } from "./metrics";
import {
  DEFAULT_EVAL_THRESHOLDS,
  evaluateThresholdChecks,
  parseManualReview,
  writeEvaluationReports,
  type AuthorLookupRankedWork,
  type AuthorLookupReport,
  type DiscoveryQueryReport,
  type EvaluationMode,
  type EvaluationReport,
  type EvaluationSummary,
  type EvaluationThresholdConfig,
  type ExactLookupReport,
  type ManualReview,
  type ModeMetricSummary,
  type ReviewResultSnapshot,
  type SimilarNeighborSnapshot,
  type SimilarSeedReport,
} from "./report";
import {
  parseEvalSet,
  type DiscoveryQuery,
  type EvalSet,
  type ExactLookup,
  type SimilarSeed,
} from "./schema";

const EPSILON = 1e-9;
const DISCOVERY_LIMIT = 50;
const REVIEW_TOP_N = 5;
const AUTHOR_TOP_N = 5;

export interface EvaluationWork {
  id: string;
  title: string;
  authors: string[];
  isbn10: string[];
  isbn13: string[];
  editionIds: string[];
}

export interface EvaluationEngine {
  search(input: unknown): Promise<SearchResponse>;
  similar(input: SimilarBooksInput): Promise<SimilarBooksResponse | null>;
  getWork(id: string): Promise<EvaluationWork | null>;
}

export interface EvaluationRepository
  extends SearchRepository, SimilarBooksRepository {}

export interface EvaluationIndexInfo {
  dbPath: string;
  rowCount: number | null;
  modelId: string;
  dimensions: number;
}

export interface RunEvaluationOptions {
  evalSet: EvalSet;
  evalSetPath?: string;
  engine: EvaluationEngine;
  index: EvaluationIndexInfo;
  manualReview?: ManualReview | null;
  thresholds?: EvaluationThresholdConfig;
  reportsDir?: string;
  now?: () => Date;
}

export interface EvaluationRunResult {
  report: EvaluationReport;
  jsonPath?: string;
  markdownPath?: string;
}

export interface EvaluationCliArgs {
  evalSetPath: string;
  dbPath: string;
  reportsDir: string;
  manualReviewPath: string;
}

export interface EvaluationCliDependencies {
  engine?: EvaluationEngine;
  provider?: EmbeddingProvider;
  index?: EvaluationIndexInfo;
  thresholds?: EvaluationThresholdConfig;
  stdout?: (text: string) => void;
  now?: () => Date;
}

export function createEvaluationEngine(dependencies: {
  repository: EvaluationRepository;
  provider: EmbeddingProvider;
}): EvaluationEngine {
  return {
    search(input) {
      return searchBooks(input, {
        repository: dependencies.repository,
        provider: dependencies.provider,
      });
    },
    similar(input) {
      return getSimilarBooks(input, {
        repository: dependencies.repository,
      });
    },
    async getWork(id) {
      const row = await dependencies.repository.getById(id);
      return row === null ? null : bookRowToEvaluationWork(row);
    },
  };
}

export async function runEvaluation(
  options: RunEvaluationOptions
): Promise<EvaluationRunResult> {
  const thresholds = options.thresholds ?? DEFAULT_EVAL_THRESHOLDS;
  const generatedAt = (options.now ?? (() => new Date()))().toISOString();
  const workCache = new Map<string, EvaluationWork | null>();

  const discoveryResults: DiscoveryQueryReport[] = [];
  for (const query of options.evalSet.discoveryQueries) {
    discoveryResults.push(
      await evaluateDiscoveryQuery(query, options.engine)
    );
  }

  const exactResults: ExactLookupReport[] = [];
  for (const lookup of options.evalSet.exactLookups) {
    if (lookup.kind === "title" || lookup.kind === "isbn") {
      exactResults.push(
        await evaluateExactLookup(lookup, options.engine, workCache)
      );
    }
  }

  const authorResults: AuthorLookupReport[] = [];
  for (const lookup of options.evalSet.exactLookups) {
    if (lookup.kind === "author") {
      authorResults.push(await evaluateAuthorLookup(lookup, options.engine));
    }
  }

  const similarResults: SimilarSeedReport[] = [];
  for (const seed of options.evalSet.similarSeeds) {
    similarResults.push(
      await evaluateSimilarSeed(seed, options.engine, workCache)
    );
  }

  const titleResults = exactResults.filter((result) => result.kind === "title");
  const isbnResults = exactResults.filter((result) => result.kind === "isbn");
  const titleCorrect = titleResults.filter((result) => result.passed).length;
  const isbnCorrect = isbnResults.filter((result) => result.passed).length;
  const semanticContribution = countSemanticContribution(discoveryResults);
  const manualReview = options.manualReview ?? null;

  const summary: EvaluationSummary = {
    discovery: {
      queryCount: discoveryResults.length,
      modes: summarizeDiscoveryModes(discoveryResults),
      semanticContribution,
    },
    exact: {
      title: accuracySummary(titleCorrect, titleResults.length),
      isbn: accuracySummary(isbnCorrect, isbnResults.length),
      combined: accuracySummary(
        titleCorrect + isbnCorrect,
        titleResults.length + isbnResults.length
      ),
    },
    author: {
      total: authorResults.length,
      passed: authorResults.filter((result) => result.passed).length,
    },
    similar: {
      seeds: similarResults.length,
      totalResults: similarResults.reduce(
        (total, result) => total + result.resultCount,
        0
      ),
      duplicateEditions: similarResults.reduce(
        (total, result) => total + result.duplicateEditions,
        0
      ),
      sourceLeaks: similarResults.filter((result) => result.sourceReturned)
        .length,
    },
    manualReview: {
      required: thresholds.requireManualReview,
      completed: manualReview?.completed === true,
    },
  };

  const checks = evaluateThresholdChecks(summary, thresholds);
  const passed = checks.every((check) => check.passed);
  const report: EvaluationReport = {
    schemaVersion: 1,
    generatedAt,
    evalSet: {
      path: options.evalSetPath ?? "eval/eval-set.json",
      revision: options.evalSet.revision,
      frozenAt: options.evalSet.frozenAt,
      snapshotSha256: options.evalSet.snapshot.sha256,
    },
    index: options.index,
    thresholds,
    summary,
    checks,
    passed,
    discoveryResults,
    exactResults,
    authorResults,
    similarResults,
    manualReview,
  };

  if (options.reportsDir !== undefined) {
    const paths = await writeEvaluationReports(report, {
      reportsDir: options.reportsDir,
    });
    return { report, ...paths };
  }
  return { report };
}

export async function runEvaluationCli(
  argv: readonly string[],
  dependencies: EvaluationCliDependencies = {}
): Promise<number> {
  const args = parseEvaluationCliArgs(argv);
  const evalSet = await loadEvalSet(args.evalSetPath);
  const manualReview = await loadManualReview(args.manualReviewPath);

  let repository: BookRepository | null = null;
  let engine = dependencies.engine;
  let index = dependencies.index;

  try {
    if (engine === undefined) {
      const provider = createCachingProvider(
        dependencies.provider ?? createProviderFromEnv()
      );
      repository = await BookRepository.openExisting({
        dbPath: args.dbPath,
        dimensions: provider.dimensions,
      });
      if (repository === null) {
        throw new Error(
          `LanceDB index not found at ${args.dbPath}. Run bun run embed first.`
        );
      }
      engine = createEvaluationEngine({ repository, provider });
      if (index === undefined) {
        index = {
          dbPath: args.dbPath,
          rowCount: await repository.countRows(),
          modelId: provider.modelId,
          dimensions: provider.dimensions,
        };
      }
    } else if (index === undefined) {
      const provider = dependencies.provider ?? createProviderFromEnv();
      index = {
        dbPath: args.dbPath,
        rowCount: null,
        modelId: provider.modelId,
        dimensions: provider.dimensions,
      };
    }

    if (engine === undefined || index === undefined) {
      throw new Error("Evaluation engine and index info are required");
    }

    const result = await runEvaluation({
      evalSet,
      evalSetPath: args.evalSetPath,
      engine,
      index,
      ...(manualReview !== null ? { manualReview } : {}),
      ...(dependencies.thresholds !== undefined
        ? { thresholds: dependencies.thresholds }
        : {}),
      reportsDir: args.reportsDir,
      ...(dependencies.now !== undefined ? { now: dependencies.now } : {}),
    });
    const failedChecks = result.report.checks
      .filter((check) => !check.passed)
      .map((check) => check.id);
    const writeStdout =
      dependencies.stdout ??
      ((text: string) => {
        process.stdout.write(`${text}\n`);
      });
    writeStdout(
      JSON.stringify(
        {
          passed: result.report.passed,
          checksPassed: result.report.checks.filter((check) => check.passed)
            .length,
          checksTotal: result.report.checks.length,
          failedChecks,
          jsonPath: result.jsonPath ?? null,
          markdownPath: result.markdownPath ?? null,
        },
        null,
        2
      )
    );
    return result.report.passed ? 0 : 1;
  } finally {
    repository?.close();
  }
}

export function parseEvaluationCliArgs(
  argv: readonly string[]
): EvaluationCliArgs {
  let evalSetPath = "eval/eval-set.json";
  let dbPath = ".data/lancedb";
  let reportsDir = "eval/reports";
  let manualReviewPath = "eval/manual-review.json";

  const args = [...argv];
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index]!;
    if (!raw.startsWith("--")) {
      throw new Error(`Unexpected argument: ${raw}`);
    }
    const equalsIndex = raw.indexOf("=");
    const name = equalsIndex === -1 ? raw : raw.slice(0, equalsIndex);
    const inlineValue =
      equalsIndex === -1 ? undefined : raw.slice(equalsIndex + 1);
    const takeValue = (): string => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      index += 1;
      const value = args[index];
      if (value === undefined) {
        throw new Error(`Missing value for ${name}`);
      }
      return value;
    };
    switch (name) {
      case "--eval-set":
        evalSetPath = takeValue();
        break;
      case "--db-path":
        dbPath = takeValue();
        break;
      case "--reports-dir":
        reportsDir = takeValue();
        break;
      case "--manual-review":
        manualReviewPath = takeValue();
        break;
      default:
        throw new Error(`Unknown argument: ${name}`);
    }
  }

  return { evalSetPath, dbPath, reportsDir, manualReviewPath };
}

async function evaluateDiscoveryQuery(
  query: DiscoveryQuery,
  engine: EvaluationEngine
): Promise<DiscoveryQueryReport> {
  const gradeById = new Map(
    query.judgments.map((judgment) => [judgment.workId, judgment.grade])
  );

  const lexicalResponse = await engine.search({
    q: query.query,
    mode: "lexical",
    page: 1,
    limit: DISCOVERY_LIMIT,
  });
  const semanticResponse = await engine.search({
    q: query.query,
    mode: "semantic",
    page: 1,
    limit: DISCOVERY_LIMIT,
  });
  const hybridResponse = await engine.search({
    q: query.query,
    mode: "auto",
    page: 1,
    limit: DISCOVERY_LIMIT,
  });

  const lexicalIds = lexicalResponse.results.map((item) => item.book.id);
  const semanticIds = semanticResponse.results.map((item) => item.book.id);
  const hybridIds = hybridResponse.results.map((item) => item.book.id);

  const metrics: ModeMetricSummary = {
    lexical: computeRankingMetrics(lexicalIds, query.judgments),
    semantic: computeRankingMetrics(semanticIds, query.judgments),
    hybrid: computeRankingMetrics(hybridIds, query.judgments),
  };
  const retrievedCounts: Record<EvaluationMode, number> = {
    lexical: lexicalResponse.results.length,
    semantic: semanticResponse.results.length,
    hybrid: hybridResponse.results.length,
  };

  return {
    id: query.id,
    query: query.query,
    intent: query.intent,
    categories: query.categories,
    relevantWorkIds: query.judgments
      .filter((judgment) => judgment.grade > 0)
      .map((judgment) => judgment.workId),
    metrics,
    retrievedCounts,
    reviewTopResults: {
      semantic: semanticResponse.results
        .slice(0, REVIEW_TOP_N)
        .map((item) => toReviewSnapshot(item, gradeById)),
      hybrid: hybridResponse.results
        .slice(0, REVIEW_TOP_N)
        .map((item) => toReviewSnapshot(item, gradeById)),
    },
  };
}

function toReviewSnapshot(
  item: SearchResponse["results"][number],
  gradeById: ReadonlyMap<string, 0 | 1 | 2>
): ReviewResultSnapshot {
  return {
    workId: item.book.id,
    title: item.book.title,
    authors: [...item.book.authors],
    grade: gradeById.get(item.book.id) ?? null,
  };
}

async function evaluateExactLookup(
  lookup: ExactLookup,
  engine: EvaluationEngine,
  workCache: Map<string, EvaluationWork | null>
): Promise<ExactLookupReport> {
  if (lookup.kind !== "title" && lookup.kind !== "isbn") {
    throw new Error(`Lookup ${lookup.id} is not a title or ISBN lookup`);
  }
  const expectedWorkId = lookup.expectedWorkId;
  if (expectedWorkId === undefined) {
    throw new Error(`Lookup ${lookup.id} is missing expectedWorkId`);
  }

  const response = await engine.search({
    q: lookup.query,
    mode: "lexical",
    page: 1,
    limit: 10,
  });
  const top = response.results[0];
  const expectedWork = await getCachedWork(
    engine,
    expectedWorkId,
    workCache
  );
  const topWorkId = top?.book.id ?? null;

  return {
    id: lookup.id,
    kind: lookup.kind,
    query: lookup.query,
    ...(lookup.variant !== undefined ? { variant: lookup.variant } : {}),
    ...(lookup.isbnForm !== undefined ? { isbnForm: lookup.isbnForm } : {}),
    expectedWorkId,
    expectedTitle: expectedWork?.title ?? expectedWorkId,
    topWorkId,
    topTitle: top?.book.title ?? null,
    exactMatchStatus: response.exactMatch.status,
    exactMatchWorkIds: [...response.exactMatch.workIds],
    passed: topWorkId === expectedWorkId,
  };
}

async function evaluateAuthorLookup(
  lookup: ExactLookup,
  engine: EvaluationEngine
): Promise<AuthorLookupReport> {
  const expectedAuthor = lookup.expectedAuthor;
  if (expectedAuthor === undefined) {
    throw new Error(`Author lookup ${lookup.id} is missing expectedAuthor`);
  }
  const response = await engine.search({
    q: lookup.query,
    mode: "lexical",
    page: 1,
    limit: AUTHOR_TOP_N,
  });
  const expectedNormalized = normalizeAuthor(expectedAuthor);
  const topResults: AuthorLookupRankedWork[] = response.results
    .slice(0, AUTHOR_TOP_N)
    .map((item) => ({
      workId: item.book.id,
      title: item.book.title,
      authors: [...item.book.authors],
      intendedAuthor: item.book.authors.some(
        (author) => normalizeAuthor(author) === expectedNormalized
      ),
    }));

  const intendedRanks: number[] = [];
  const unrelatedRanks: number[] = [];
  topResults.forEach((result, index) => {
    if (result.intendedAuthor) {
      intendedRanks.push(index + 1);
    } else {
      unrelatedRanks.push(index + 1);
    }
  });
  const firstUnrelatedRank =
    unrelatedRanks.length > 0 ? unrelatedRanks[0]! : null;
  const lastIntendedRank =
    intendedRanks.length > 0 ? intendedRanks[intendedRanks.length - 1]! : null;
  const passed =
    intendedRanks.length > 0 &&
    (firstUnrelatedRank === null ||
      (lastIntendedRank !== null && lastIntendedRank < firstUnrelatedRank));

  return {
    id: lookup.id,
    query: lookup.query,
    expectedAuthor,
    expectedWorkIds: [...(lookup.expectedWorkIds ?? [])],
    topResults,
    intendedInTop5: intendedRanks.length,
    firstUnrelatedRank,
    lastIntendedRank,
    passed,
  };
}

async function evaluateSimilarSeed(
  seed: SimilarSeed,
  engine: EvaluationEngine,
  workCache: Map<string, EvaluationWork | null>
): Promise<SimilarSeedReport> {
  const source = await getCachedWork(engine, seed.sourceWorkId, workCache);
  const response = await engine.similar({
    workId: seed.sourceWorkId,
    page: 1,
    limit: 50,
  });
  if (response === null) {
    throw new Error(
      `Similar seed ${seed.id} source work not found: ${seed.sourceWorkId}`
    );
  }

  const gradeById = new Map(
    seed.neighbors.map((neighbor) => [neighbor.workId, neighbor.grade])
  );
  const resultIds = response.results.map((item) => item.book.id);
  const duplicateWorkIds = collectDuplicateWorkIds(resultIds);
  const sourceReturned = resultIds.includes(seed.sourceWorkId);

  const seenIdentityKeys = new Map<string, string>();
  if (source !== null) {
    for (const key of buildEditionIdentityKeys(source)) {
      seenIdentityKeys.set(key, seed.sourceWorkId);
    }
  }
  const duplicateEditionIds = new Set<string>();
  const duplicateEditionKeys = new Set<string>();
  let duplicateEditions = 0;

  for (const item of response.results) {
    const work =
      (await getCachedWork(engine, item.book.id, workCache)) ??
      workFromSummary(item.book);
    const keys = buildEditionIdentityKeys(work);
    let duplicate = false;
    for (const key of keys) {
      if (seenIdentityKeys.has(key)) {
        duplicate = true;
        duplicateEditionKeys.add(key);
        if (key.startsWith("edition:")) {
          duplicateEditionIds.add(key.slice("edition:".length));
        }
      }
    }
    if (duplicate) {
      duplicateEditions += 1;
    }
    for (const key of keys) {
      if (!seenIdentityKeys.has(key)) {
        seenIdentityKeys.set(key, item.book.id);
      }
    }
  }

  const topNeighbors: SimilarNeighborSnapshot[] = response.results
    .slice(0, REVIEW_TOP_N)
    .map((item, index) => ({
      rank: index + 1,
      workId: item.book.id,
      title: item.book.title,
      authors: [...item.book.authors],
      similarity: item.similarity,
      grade: gradeById.get(item.book.id) ?? null,
    }));

  return {
    id: seed.id,
    sourceWorkId: seed.sourceWorkId,
    sourceTitle: source?.title ?? seed.sourceWorkId,
    resultCount: response.results.length,
    sourceReturned,
    duplicateEditions,
    duplicateWorkIds,
    duplicateEditionIds: [...duplicateEditionIds].sort(),
    duplicateEditionKeys: [...duplicateEditionKeys].sort(),
    topNeighbors,
    passed: duplicateEditions === 0 && !sourceReturned,
  };
}

function summarizeDiscoveryModes(
  results: readonly DiscoveryQueryReport[]
): ModeMetricSummary {
  return {
    lexical: meanMetrics(results.map((result) => result.metrics.lexical)),
    semantic: meanMetrics(results.map((result) => result.metrics.semantic)),
    hybrid: meanMetrics(results.map((result) => result.metrics.hybrid)),
  };
}

function countSemanticContribution(
  results: readonly DiscoveryQueryReport[]
): { semanticBeatsLexicalCount: number; semanticHybridWinCount: number } {
  let semanticBeatsLexicalCount = 0;
  let semanticHybridWinCount = 0;
  for (const result of results) {
    const lexical = result.metrics.lexical.ndcgAt10;
    const semantic = result.metrics.semantic.ndcgAt10;
    const hybrid = result.metrics.hybrid.ndcgAt10;
    const semanticBeatsLexical = semantic > lexical + EPSILON;
    if (semanticBeatsLexical) {
      semanticBeatsLexicalCount += 1;
      if (hybrid > lexical + EPSILON) {
        semanticHybridWinCount += 1;
      }
    }
  }
  return { semanticBeatsLexicalCount, semanticHybridWinCount };
}

function accuracySummary(
  correct: number,
  total: number
): { total: number; correct: number; accuracy: number } {
  return {
    total,
    correct,
    accuracy: total === 0 ? 0 : correct / total,
  };
}

async function getCachedWork(
  engine: EvaluationEngine,
  workId: string,
  cache: Map<string, EvaluationWork | null>
): Promise<EvaluationWork | null> {
  if (cache.has(workId)) {
    return cache.get(workId) ?? null;
  }
  const work = await engine.getWork(workId);
  cache.set(workId, work);
  return work;
}

function buildEditionIdentityKeys(work: EvaluationWork): Set<string> {
  const keys = new Set<string>();
  for (const editionId of work.editionIds) {
    const trimmed = editionId.trim();
    if (trimmed !== "") {
      keys.add(`edition:${trimmed}`);
    }
  }
  for (const isbn of work.isbn10) {
    const trimmed = isbn.trim().toUpperCase();
    if (trimmed !== "") {
      keys.add(`isbn10:${trimmed}`);
    }
  }
  for (const isbn of work.isbn13) {
    const trimmed = isbn.trim().toUpperCase();
    if (trimmed !== "") {
      keys.add(`isbn13:${trimmed}`);
    }
  }
  const title = normalizeIdentity(work.title);
  const firstAuthor = normalizeIdentity(work.authors[0] ?? "");
  if (title !== "" && firstAuthor !== "") {
    keys.add(`title:${title}|${firstAuthor}`);
  }
  return keys;
}

function collectDuplicateWorkIds(ids: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) {
      duplicates.add(id);
    }
    seen.add(id);
  }
  return [...duplicates].sort();
}

function workFromSummary(summary: {
  id: string;
  title: string;
  authors: string[];
}): EvaluationWork {
  return {
    id: summary.id,
    title: summary.title,
    authors: [...summary.authors],
    isbn10: [],
    isbn13: [],
    editionIds: [],
  };
}

function normalizeAuthor(value: string): string {
  return normalizeIdentity(value);
}

function normalizeIdentity(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function bookRowToEvaluationWork(row: BookRow): EvaluationWork {
  const editionIds: string[] = [];
  const isbn10 = new Set(row.isbn10);
  const isbn13 = new Set(row.isbn13);
  try {
    const editions = JSON.parse(row.editionsJson) as unknown;
    if (Array.isArray(editions)) {
      for (const edition of editions) {
        if (isRecord(edition)) {
          if (
            typeof edition.editionId === "string" &&
            edition.editionId.trim() !== ""
          ) {
            editionIds.push(edition.editionId);
          }
          if (Array.isArray(edition.isbn10)) {
            for (const isbn of edition.isbn10) {
              if (typeof isbn === "string" && isbn.trim() !== "") {
                isbn10.add(isbn);
              }
            }
          }
          if (Array.isArray(edition.isbn13)) {
            for (const isbn of edition.isbn13) {
              if (typeof isbn === "string" && isbn.trim() !== "") {
                isbn13.add(isbn);
              }
            }
          }
        }
      }
    }
  } catch {
    // Fall back to the work-level metadata if edition JSON is malformed.
  }

  return {
    id: row.id,
    title: row.title,
    authors: [...row.authors],
    isbn10: [...isbn10],
    isbn13: [...isbn13],
    editionIds,
  };
}

async function loadEvalSet(path: string): Promise<EvalSet> {
  const text = await readFile(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Invalid evaluation set JSON at ${path}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  return parseEvalSet(parsed);
}

async function loadManualReview(path: string): Promise<ManualReview | null> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return null;
    }
    throw error;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Invalid manual review JSON at ${path}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  return parseManualReview(parsed);
}

function createProviderFromEnv(): EmbeddingProvider {
  const dimensionsRaw = process.env.OPENCODE_EMBEDDING_DIMENSIONS;
  let dimensions: number | undefined;
  if (dimensionsRaw !== undefined && dimensionsRaw.trim() !== "") {
    dimensions = Number(dimensionsRaw);
    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new Error("OPENCODE_EMBEDDING_DIMENSIONS must be a positive integer");
    }
  }
  return new OpenCodeGoEmbeddingProvider({
    ...(process.env.OPENCODE_EMBEDDINGS_URL
      ? { endpoint: process.env.OPENCODE_EMBEDDINGS_URL }
      : {}),
    ...(process.env.OPENCODE_EMBEDDING_MODEL
      ? { modelId: process.env.OPENCODE_EMBEDDING_MODEL }
      : {}),
    ...(dimensions !== undefined ? { dimensions } : {}),
  });
}

function createCachingProvider(provider: EmbeddingProvider): EmbeddingProvider {
  const cache = new Map<string, EmbeddingResult>();
  return {
    modelId: provider.modelId,
    dimensions: provider.dimensions,
    embedDocuments(texts, templateVersion) {
      return provider.embedDocuments(texts, templateVersion);
    },
    async embedQuery(text, templateVersion) {
      const key = `${provider.modelId}\u0000${provider.dimensions}\u0000${templateVersion}\u0000${text}`;
      const cached = cache.get(key);
      if (cached !== undefined) {
        return cached;
      }
      const result = await provider.embedQuery(text, templateVersion);
      cache.set(key, result);
      return result;
    },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}

async function main(argv: readonly string[]): Promise<void> {
  try {
    const exitCode = await runEvaluationCli(argv);
    process.exitCode = exitCode;
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  void main(process.argv.slice(2));
}
