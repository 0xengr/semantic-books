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
