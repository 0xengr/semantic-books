import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DEFAULT_EVAL_THRESHOLDS,
  evaluateThresholdChecks,
  formatMarkdownReport,
  writeEvaluationReports,
  type EvaluationReport,
  type EvaluationSummary,
  type ManualReview,
} from "./report";

function makeSummary(overrides: Partial<EvaluationSummary> = {}): EvaluationSummary {
  return {
    discovery: {
      queryCount: 60,
      modes: {
        lexical: {
          precisionAt10: 0.2,
          recallAt20: 0.5,
          ndcgAt10: 0.45,
          mrr: 0.5,
        },
        semantic: {
          precisionAt10: 0.3,
          recallAt20: 0.6,
          ndcgAt10: 0.55,
          mrr: 0.6,
        },
        hybrid: {
          precisionAt10: 0.4,
          recallAt20: 0.7,
          ndcgAt10: 0.6,
          mrr: 0.7,
        },
      },
      semanticContribution: {
        semanticBeatsLexicalCount: 12,
        semanticHybridWinCount: 8,
      },
    },
    exact: {
      title: { total: 6, correct: 6, accuracy: 1 },
      isbn: { total: 9, correct: 9, accuracy: 1 },
      combined: { total: 15, correct: 15, accuracy: 1 },
    },
    author: { total: 5, passed: 5 },
    similar: {
      seeds: 10,
      totalResults: 500,
      duplicateEditions: 0,
      sourceLeaks: 0,
    },
    manualReview: { required: true, completed: true },
    ...overrides,
  };
}

function makeReport(overrides: Partial<EvaluationReport> = {}): EvaluationReport {
  const summary = overrides.summary ?? makeSummary();
  const checks =
    overrides.checks ?? evaluateThresholdChecks(summary, DEFAULT_EVAL_THRESHOLDS);
  return {
    schemaVersion: 1,
    generatedAt: "2026-12-17T12:00:00.000Z",
    evalSet: {
      path: "eval/eval-set.json",
      revision: 1,
      frozenAt: "2026-12-17",
      snapshotSha256: "a".repeat(64),
    },
    index: {
      dbPath: ".data/lancedb",
      rowCount: 2000,
      modelId: "qwen3-embedding-8b",
      dimensions: 4096,
    },
    thresholds: DEFAULT_EVAL_THRESHOLDS,
    summary,
    checks,
    passed: checks.every((check) => check.passed),
    discoveryResults: [
      {
        id: "discovery-01",
        query: "a beginner-friendly guide to programming with Python",
        intent: "category",
        categories: ["technology"],
        relevantWorkIds: ["w1", "w2"],
        metrics: summary.discovery.modes,
        retrievedCounts: { lexical: 50, semantic: 50, hybrid: 50 },
        reviewTopResults: {
          semantic: [
            { workId: "w1", title: "Python Basics", authors: ["A. Writer"], grade: 2 },
          ],
          hybrid: [
            { workId: "w1", title: "Python Basics", authors: ["A. Writer"], grade: 2 },
            { workId: "z0", title: "Off Topic Book", authors: ["B. Writer"], grade: 0 },
          ],
        },
      },
    ],
    exactResults: [
      {
        id: "exact-title-01",
        kind: "title",
        query: "The Hobbit",
        variant: "plain",
        expectedWorkId: "w1",
        expectedTitle: "The Hobbit",
        topWorkId: "w1",
        topTitle: "The Hobbit",
        exactMatchStatus: "matched",
        exactMatchWorkIds: ["w1"],
        passed: true,
      },
    ],
    authorResults: [
      {
        id: "exact-author-01",
        query: "Agatha Christie",
        expectedAuthor: "Agatha Christie",
        expectedWorkIds: ["w1"],
        topResults: [
          {
            workId: "w1",
            title: "The Murder of Roger Ackroyd",
            authors: ["Agatha Christie"],
            intendedAuthor: true,
          },
        ],
        intendedInTop5: 1,
        firstUnrelatedRank: null,
        lastIntendedRank: 1,
        passed: true,
      },
    ],
    similarResults: [
      {
        id: "similar-01",
        sourceWorkId: "w1",
        sourceTitle: "The Hobbit",
        resultCount: 50,
        sourceReturned: false,
        duplicateEditions: 0,
        duplicateWorkIds: [],
        duplicateEditionIds: [],
        duplicateEditionKeys: [],
        topNeighbors: [
          {
            rank: 1,
            workId: "w2",
            title: "The Two Towers",
            authors: ["J.R.R. Tolkien"],
            similarity: 0.93,
            grade: 2,
          },
        ],
        passed: true,
      },
    ],
    manualReview: {
      completed: true,
      reviewer: "implementation agent",
      reviewedAt: "2026-12-17",
      scope: "Top semantic and hybrid results for all discovery queries.",
      summary: "Reviewed top results; noted one near-miss.",
      falsePositives: [
        {
          queryId: "discovery-01",
          workId: "z0",
          title: "Off Topic Book",
          issue: "Appeared at rank 7 in hybrid results despite grade 0.",
        },
      ],
      knownFailures: [
        {
          queryId: "discovery-02",
          issue: "Missing-book alternative ranks a partial match ahead of a strong match.",
        },
      ],
    },
    ...overrides,
  };
}

describe("evaluateThresholdChecks", () => {
  test("passes all checks when every threshold is met", () => {
    const checks = evaluateThresholdChecks(makeSummary(), DEFAULT_EVAL_THRESHOLDS);

    expect(checks.every((check) => check.passed)).toBe(true);
    expect(checks.map((check) => check.id)).toEqual([
      "hybrid_ndcg10_gain",
      "hybrid_not_below_semantic",
      "semantic_contribution",
      "exact_title_top1_accuracy",
      "exact_isbn_top1_accuracy",
      "author_lookup_quality",
      "similar_duplicate_editions",
      "manual_review_completed",
    ]);
  });

  test("fails hybrid NDCG gain when hybrid is less than lexical + 0.10", () => {
    const summary = makeSummary();
    summary.discovery.modes.hybrid.ndcgAt10 = 0.54;
    const checks = evaluateThresholdChecks(summary, DEFAULT_EVAL_THRESHOLDS);
    const check = checks.find((item) => item.id === "hybrid_ndcg10_gain");

    expect(check?.passed).toBe(false);
  });

  test("fails whether hybrid underperforms semantic or misses a semantic win", () => {
    const underperforms = makeSummary();
    underperforms.discovery.modes.hybrid.ndcgAt10 = 0.5;
    underperforms.discovery.modes.semantic.ndcgAt10 = 0.55;
    expect(
      evaluateThresholdChecks(underperforms, DEFAULT_EVAL_THRESHOLDS).find(
        (check) => check.id === "hybrid_not_below_semantic"
      )?.passed
    ).toBe(false);

    const noWin = makeSummary();
    noWin.discovery.semanticContribution.semanticHybridWinCount = 0;
    expect(
      evaluateThresholdChecks(noWin, DEFAULT_EVAL_THRESHOLDS).find(
        (check) => check.id === "semantic_contribution"
      )?.passed
    ).toBe(false);
  });

  test("fails exact, author, duplicate-edition, and manual-review thresholds", () => {
    const summary = makeSummary();
    summary.exact.title.accuracy = 0.5;
    summary.exact.isbn.accuracy = 0.5;
    summary.author.passed = 4;
    summary.similar.duplicateEditions = 1;
    summary.manualReview.completed = false;

    const checks = evaluateThresholdChecks(summary, DEFAULT_EVAL_THRESHOLDS);
    const byId = new Map(checks.map((check) => [check.id, check]));

    expect(byId.get("exact_title_top1_accuracy")?.passed).toBe(false);
    expect(byId.get("exact_isbn_top1_accuracy")?.passed).toBe(false);
    expect(byId.get("author_lookup_quality")?.passed).toBe(false);
    expect(byId.get("similar_duplicate_editions")?.passed).toBe(false);
    expect(byId.get("manual_review_completed")?.passed).toBe(false);
  });
});

describe("formatMarkdownReport", () => {
  test("renders summary tables, checks, per-query results, and manual review", () => {
    const markdown = formatMarkdownReport(makeReport());

    expect(markdown).toContain("# Evaluation Report");
    expect(markdown).toContain("PASS");
    expect(markdown).toContain("| Mode | Precision@10 | Recall@20 | NDCG@10 | MRR |");
    expect(markdown).toContain("| hybrid | 0.400 | 0.700 | 0.600 | 0.700 |");
    expect(markdown).toContain("hybrid_ndcg10_gain");
    expect(markdown).toContain("discovery-01");
    expect(markdown).toContain("exact-title-01");
    expect(markdown).toContain("exact-author-01");
    expect(markdown).toContain("similar-01");
    expect(markdown).toContain("Manual Review");
    expect(markdown).toContain("Off Topic Book");
    expect(markdown).toContain("Missing-book alternative");
  });

  test("renders FAIL and notes missing manual review when checks fail", () => {
    const summary = makeSummary({ manualReview: { required: true, completed: false } });
    const checks = evaluateThresholdChecks(summary, DEFAULT_EVAL_THRESHOLDS);
    const report = makeReport({ summary, checks, passed: false, manualReview: null });
    const markdown = formatMarkdownReport(report);

    expect(markdown).toContain("FAIL");
    expect(markdown).toContain("not recorded");
  });
});

describe("writeEvaluationReports", () => {
  test("writes latest.json and latest.md to the reports directory", async () => {
    const dir = await mkdtemp(join(tmpdir(), "semantic-books-eval-report-"));
    try {
      const report = makeReport();
      await writeEvaluationReports(report, { reportsDir: dir });

      const json = JSON.parse(await readFile(join(dir, "latest.json"), "utf8"));
      const markdown = await readFile(join(dir, "latest.md"), "utf8");

      expect(json.schemaVersion).toBe(1);
      expect(json.passed).toBe(true);
      expect(markdown).toContain("# Evaluation Report");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import type { EvalSet } from "./schema";
import type {
  EvaluationEngine,
  EvaluationIndexInfo,
  EvaluationWork,
} from "./run";
import { runEvaluation, runEvaluationCli } from "./run";

const TEST_WORKS: EvaluationWork[] = [
  {
    id: "a",
    title: "Alpha",
    authors: ["Ada Lovelace"],
    isbn10: ["0306406152"],
    isbn13: ["9780306406157"],
    editionIds: ["ed-a"],
  },
  {
    id: "b",
    title: "Beta",
    authors: ["Ada Lovelace"],
    isbn10: [],
    isbn13: [],
    editionIds: ["ed-b"],
  },
  {
    id: "c",
    title: "Gamma",
    authors: ["Bob Writer"],
    isbn10: [],
    isbn13: [],
    editionIds: ["ed-c"],
  },
  {
    id: "d",
    title: "Delta",
    authors: ["Other Author"],
    isbn10: [],
    isbn13: [],
    editionIds: ["ed-d"],
  },
  {
    id: "x",
    title: "External Work",
    authors: ["Unrelated Author"],
    isbn10: [],
    isbn13: [],
    editionIds: ["ed-x"],
  },
];

function makeTestEvalSet(): EvalSet {
  return {
    schemaVersion: 1,
    revision: 1,
    frozen: true,
    frozenAt: "2026-12-17",
    snapshot: {
      path: "data/catalog/books.json",
      workCount: 5,
      sha256: createHash("sha256").update("test").digest("hex"),
    },
    changeLog: [],
    discoveryQueries: [
      {
        id: "discovery-01",
        query: "python programming",
        intent: "category",
        categories: ["technology"],
        notes: "Test discovery query.",
        judgments: [
          { workId: "a", grade: 2 },
          { workId: "b", grade: 2 },
          { workId: "c", grade: 1 },
          { workId: "d", grade: 0 },
        ],
      },
    ],
    exactLookups: [
      {
        id: "exact-title-01",
        kind: "title",
        query: "Alpha",
        variant: "plain",
        expectedWorkId: "a",
      },
      {
        id: "exact-isbn-01",
        kind: "isbn",
        query: "9780306406157",
        isbnForm: "isbn13",
        expectedWorkId: "a",
      },
      {
        id: "exact-author-01",
        kind: "author",
        query: "Ada Lovelace",
        expectedAuthor: "Ada Lovelace",
        expectedWorkIds: ["a", "b"],
      },
    ],
    similarSeeds: [
      {
        id: "similar-01",
        sourceWorkId: "a",
        notes: "Test similar seed.",
        neighbors: [
          { workId: "b", grade: 2 },
          { workId: "c", grade: 1 },
          { workId: "d", grade: 1 },
        ],
      },
    ],
  };
}

function makeManualReview(): ManualReview {
  return {
    completed: true,
    reviewer: "test reviewer",
    reviewedAt: "2026-12-17",
    scope: "Synthetic test results.",
    summary: "Reviewed synthetic results.",
    falsePositives: [],
    knownFailures: [],
  };
}

function makeIndexInfo(): EvaluationIndexInfo {
  return {
    dbPath: "test-db",
    rowCount: 5,
    modelId: "fake-embedding-8b",
    dimensions: 2,
  };
}

function makeBookSummary(work: EvaluationWork) {
  return {
    id: work.id,
    title: work.title,
    authors: [...work.authors],
    description: `Description for ${work.title}.`,
    categories: ["technology"],
  };
}

function makeSearchResponse(
  input: { mode?: string; q?: string },
  worksById: Map<string, EvaluationWork>,
  ids: string[],
  overrides: {
    retrievalMode?: "lexical" | "semantic" | "hybrid" | "browse";
    exactStatus?: "matched" | "not_in_catalog" | "excluded_by_filters" | "not_applicable";
    exactQueryKind?: "title" | "isbn" | null;
    exactWorkIds?: string[];
  } = {}
): Awaited<ReturnType<EvaluationEngine["search"]>> {
  return {
    query: input.q ?? "",
    mode: (input.mode ?? "auto") as "auto" | "lexical" | "semantic",
    retrievalMode: overrides.retrievalMode ?? "lexical",
    exactMatch: {
      status: overrides.exactStatus ?? "not_applicable",
      queryKind: overrides.exactQueryKind ?? null,
      workIds: overrides.exactWorkIds ?? [],
    },
    results: ids.map((id) => {
      const work = worksById.get(id);
      if (work === undefined) {
        throw new Error(`Unknown test work ${id}`);
      }
      return {
        book: makeBookSummary(work),
        similarity: null,
        matchTypes: ["lexical" as const],
      };
    }),
    pagination: {
      page: 1,
      limit: 50,
      total: ids.length,
      hasMore: false,
    },
    filters: {},
  };
}

class FakeEvaluationEngine implements EvaluationEngine {
  readonly worksById: Map<string, EvaluationWork>;
  readonly searchCalls: Array<{ q?: string; mode?: string }> = [];
  private readonly searchHandler: (
    input: { q?: string; mode?: string }
  ) => Awaited<ReturnType<EvaluationEngine["search"]>>;
  private readonly similarIds: string[];
  private readonly similarSourceId: string;

  constructor(options: {
    searchHandler: (
      input: { q?: string; mode?: string }
    ) => Awaited<ReturnType<EvaluationEngine["search"]>>;
    similarIds?: string[];
    similarSourceId?: string;
    works?: EvaluationWork[];
  }) {
    this.worksById = new Map(
      (options.works ?? TEST_WORKS).map((work) => [work.id, work])
    );
    this.searchHandler = options.searchHandler;
    this.similarIds = options.similarIds ?? ["b", "x"];
    this.similarSourceId = options.similarSourceId ?? "a";
  }

  async search(input: unknown) {
    const parsed = input as { q?: string; mode?: string };
    this.searchCalls.push(parsed);
    return this.searchHandler(parsed);
  }

  async similar(input: { workId: string }) {
    const ids = input.workId === this.similarSourceId ? this.similarIds : [];
    return {
      workId: input.workId,
      results: ids.map((id) => {
        const work = this.worksById.get(id)!;
        return {
          book: makeBookSummary(work),
          similarity: 0.8,
          matchTypes: ["semantic" as const],
        };
      }),
      pagination: { page: 1, limit: 50, total: ids.length, hasMore: false },
      filters: {},
    };
  }

  async getWork(id: string): Promise<EvaluationWork | null> {
    return this.worksById.get(id) ?? null;
  }
}

function makeFakeSearchHandler(options: { hybridSameAsLexical?: boolean } = {}) {
  return (input: { q?: string; mode?: string }) => {
    const worksById = new Map(TEST_WORKS.map((work) => [work.id, work]));
    if (input.q === "python programming") {
      if (input.mode === "semantic") {
        return makeSearchResponse(input, worksById, ["a", "d"], {
          retrievalMode: "semantic",
        });
      }
      if (
        (input.mode === "auto" || input.mode === "hybrid") &&
        !options.hybridSameAsLexical
      ) {
        return makeSearchResponse(input, worksById, ["a", "b"], {
          retrievalMode: "hybrid",
        });
      }
      return makeSearchResponse(input, worksById, ["d", "c"], {
        retrievalMode: "lexical",
      });
    }
    if (input.q === "Alpha") {
      return makeSearchResponse(input, worksById, ["a"], {
        exactStatus: "matched",
        exactQueryKind: "title",
        exactWorkIds: ["a"],
      });
    }
    if (input.q === "9780306406157") {
      return makeSearchResponse(input, worksById, ["a"], {
        exactStatus: "matched",
        exactQueryKind: "isbn",
        exactWorkIds: ["a"],
      });
    }
    if (input.q === "Ada Lovelace") {
      return makeSearchResponse(input, worksById, ["a", "b", "x"], {
        retrievalMode: "lexical",
      });
    }
    throw new Error(`Unexpected fake search query: ${input.q}`);
  };
}

describe("runEvaluation", () => {
  test("evaluates discovery modes, exact/author lookups, similar seeds, and writes reports", async () => {
    const dir = await mkdtemp(join(tmpdir(), "semantic-books-eval-run-"));
    try {
      const engine = new FakeEvaluationEngine({
        searchHandler: makeFakeSearchHandler(),
      });
      const result = await runEvaluation({
        evalSet: makeTestEvalSet(),
        evalSetPath: "eval/test-eval-set.json",
        engine,
        index: makeIndexInfo(),
        manualReview: makeManualReview(),
        reportsDir: dir,
        now: () => new Date("2026-12-17T12:00:00.000Z"),
      });

      expect(result.report.passed).toBe(true);
      expect(result.report.discoveryResults).toHaveLength(1);
      expect(result.report.discoveryResults[0]!.metrics.lexical.ndcgAt10).toBeLessThan(
        result.report.discoveryResults[0]!.metrics.hybrid.ndcgAt10
      );
      expect(result.report.summary.discovery.semanticContribution.semanticHybridWinCount).toBe(1);
      expect(result.report.summary.exact.title.accuracy).toBe(1);
      expect(result.report.summary.exact.isbn.accuracy).toBe(1);
      expect(result.report.summary.author.passed).toBe(1);
      expect(result.report.summary.similar.duplicateEditions).toBe(0);
      expect(result.jsonPath).toBe(join(dir, "latest.json"));
      expect(result.markdownPath).toBe(join(dir, "latest.md"));
      expect(engine.searchCalls.map((call) => call.mode)).toContain("lexical");
      expect(engine.searchCalls.map((call) => call.mode)).toContain("semantic");
      expect(engine.searchCalls.map((call) => call.mode)).toContain("auto");
      const markdown = await readFile(join(dir, "latest.md"), "utf8");
      expect(markdown).toContain("**Status:** PASS");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("fails when hybrid does not beat lexical by the required NDCG margin", async () => {
    const engine = new FakeEvaluationEngine({
      searchHandler: makeFakeSearchHandler({ hybridSameAsLexical: true }),
    });
    const result = await runEvaluation({
      evalSet: makeTestEvalSet(),
      evalSetPath: "eval/test-eval-set.json",
      engine,
      index: makeIndexInfo(),
      manualReview: makeManualReview(),
      now: () => new Date("2026-12-17T12:00:00.000Z"),
    });

    expect(result.report.passed).toBe(false);
    const failedChecks = result.report.checks
      .filter((check) => !check.passed)
      .map((check) => check.id);
    expect(failedChecks).toContain("hybrid_ndcg10_gain");
  });

  test("counts duplicate editions in similar results and fails the check", async () => {
    const works = TEST_WORKS.map((work) =>
      work.id === "c" ? { ...work, editionIds: ["ed-a"] } : work
    );
    const engine = new FakeEvaluationEngine({
      searchHandler: makeFakeSearchHandler(),
      similarIds: ["b", "c"],
      works,
    });
    const result = await runEvaluation({
      evalSet: makeTestEvalSet(),
      evalSetPath: "eval/test-eval-set.json",
      engine,
      index: makeIndexInfo(),
      manualReview: makeManualReview(),
      now: () => new Date("2026-12-17T12:00:00.000Z"),
    });

    expect(result.report.similarResults[0]!.duplicateEditions).toBe(1);
    expect(result.report.similarResults[0]!.duplicateEditionIds).toEqual(["ed-a"]);
    expect(result.report.summary.similar.duplicateEditions).toBe(1);
    expect(
      result.report.checks.find((check) => check.id === "similar_duplicate_editions")?.passed
    ).toBe(false);
    expect(result.report.passed).toBe(false);
  });
});

describe("runEvaluationCli", () => {
  test("returns zero when thresholds pass and writes latest reports", async () => {
    const dir = await mkdtemp(join(tmpdir(), "semantic-books-eval-cli-pass-"));
    try {
      const evalSetPath = join(dir, "eval-set.json");
      const manualReviewPath = join(dir, "manual-review.json");
      const reportsDir = join(dir, "reports");
      await writeFile(evalSetPath, JSON.stringify(makeTestEvalSet(), null, 2));
      await writeFile(manualReviewPath, JSON.stringify(makeManualReview(), null, 2));
      const engine = new FakeEvaluationEngine({
        searchHandler: makeFakeSearchHandler(),
      });

      const exitCode = await runEvaluationCli(
        [
          "--eval-set",
          evalSetPath,
          "--reports-dir",
          reportsDir,
          "--manual-review",
          manualReviewPath,
        ],
        { engine, index: makeIndexInfo(), now: () => new Date("2026-12-17T12:00:00.000Z") }
      );

      expect(exitCode).toBe(0);
      const markdown = await readFile(join(reportsDir, "latest.md"), "utf8");
      expect(markdown).toContain("**Status:** PASS");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("returns non-zero when thresholds fail", async () => {
    const dir = await mkdtemp(join(tmpdir(), "semantic-books-eval-cli-fail-"));
    try {
      const evalSetPath = join(dir, "eval-set.json");
      const manualReviewPath = join(dir, "manual-review.json");
      const reportsDir = join(dir, "reports");
      await writeFile(evalSetPath, JSON.stringify(makeTestEvalSet(), null, 2));
      await writeFile(manualReviewPath, JSON.stringify(makeManualReview(), null, 2));
      const engine = new FakeEvaluationEngine({
        searchHandler: makeFakeSearchHandler({ hybridSameAsLexical: true }),
      });

      const exitCode = await runEvaluationCli(
        [
          "--eval-set",
          evalSetPath,
          "--reports-dir",
          reportsDir,
          "--manual-review",
          manualReviewPath,
        ],
        { engine, index: makeIndexInfo(), stdout: () => {} }
      );

      expect(exitCode).toBe(1);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
