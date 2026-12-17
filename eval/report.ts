import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { RankingMetrics } from "./metrics";
import type {
  DiscoveryIntent,
  RelevanceGrade,
} from "./schema";

export type EvaluationMode = "lexical" | "semantic" | "hybrid";

export interface ModeMetricSummary {
  lexical: RankingMetrics;
  semantic: RankingMetrics;
  hybrid: RankingMetrics;
}

export interface ReviewResultSnapshot {
  workId: string;
  title: string;
  authors: string[];
  grade: RelevanceGrade | null;
}

export interface DiscoveryQueryReport {
  id: string;
  query: string;
  intent: DiscoveryIntent;
  categories: string[];
  relevantWorkIds: string[];
  metrics: ModeMetricSummary;
  retrievedCounts: Record<EvaluationMode, number>;
  reviewTopResults: {
    semantic: ReviewResultSnapshot[];
    hybrid: ReviewResultSnapshot[];
  };
}

export interface ExactLookupReport {
  id: string;
  kind: "title" | "isbn";
  query: string;
  variant?: string;
  isbnForm?: "isbn10" | "isbn13";
  expectedWorkId: string;
  expectedTitle: string;
  topWorkId: string | null;
  topTitle: string | null;
  exactMatchStatus: string;
  exactMatchWorkIds: string[];
  passed: boolean;
}

export interface AuthorLookupRankedWork {
  workId: string;
  title: string;
  authors: string[];
  intendedAuthor: boolean;
}

export interface AuthorLookupReport {
  id: string;
  query: string;
  expectedAuthor: string;
  expectedWorkIds: string[];
  topResults: AuthorLookupRankedWork[];
  intendedInTop5: number;
  firstUnrelatedRank: number | null;
  lastIntendedRank: number | null;
  passed: boolean;
}

export interface SimilarNeighborSnapshot {
  rank: number;
  workId: string;
  title: string;
  authors: string[];
  similarity: number;
  grade: RelevanceGrade | null;
}

export interface SimilarSeedReport {
  id: string;
  sourceWorkId: string;
  sourceTitle: string;
  resultCount: number;
  sourceReturned: boolean;
  duplicateEditions: number;
  duplicateWorkIds: string[];
  duplicateEditionIds: string[];
  duplicateEditionKeys: string[];
  topNeighbors: SimilarNeighborSnapshot[];
  passed: boolean;
}

export interface ManualReviewFinding {
  queryId?: string;
  workId?: string;
  title?: string;
  issue: string;
}

export interface ManualReview {
  completed: boolean;
  reviewer: string;
  reviewedAt: string;
  scope: string;
  summary: string;
  falsePositives: ManualReviewFinding[];
  knownFailures: ManualReviewFinding[];
}

export interface EvaluationSummary {
  discovery: {
    queryCount: number;
    modes: ModeMetricSummary;
    semanticContribution: {
      semanticBeatsLexicalCount: number;
      semanticHybridWinCount: number;
    };
  };
  exact: {
    title: { total: number; correct: number; accuracy: number };
    isbn: { total: number; correct: number; accuracy: number };
    combined: { total: number; correct: number; accuracy: number };
  };
  author: { total: number; passed: number };
  similar: {
    seeds: number;
    totalResults: number;
    duplicateEditions: number;
    sourceLeaks: number;
  };
  manualReview: { required: boolean; completed: boolean };
}

export interface EvaluationThresholdConfig {
  hybridMinNdcg10Delta: number;
  minSemanticWinningScenarios: number;
  exactTop1Accuracy: number;
  authorLookupPassRate: number;
  maxSimilarDuplicateEditions: number;
  requireManualReview: boolean;
}

export const DEFAULT_EVAL_THRESHOLDS: EvaluationThresholdConfig = {
  hybridMinNdcg10Delta: 0.1,
  minSemanticWinningScenarios: 1,
  exactTop1Accuracy: 1,
  authorLookupPassRate: 1,
  maxSimilarDuplicateEditions: 0,
  requireManualReview: true,
};

export interface ThresholdCheck {
  id: string;
  description: string;
  passed: boolean;
  actual: number | string;
  expected: number | string;
  details?: string;
}

export interface EvaluationReport {
  schemaVersion: 1;
  generatedAt: string;
  evalSet: {
    path: string;
    revision: number;
    frozenAt: string;
    snapshotSha256: string;
  };
  index: {
    dbPath: string;
    rowCount: number | null;
    modelId: string;
    dimensions: number;
  };
  thresholds: EvaluationThresholdConfig;
  summary: EvaluationSummary;
  checks: ThresholdCheck[];
  passed: boolean;
  discoveryResults: DiscoveryQueryReport[];
  exactResults: ExactLookupReport[];
  authorResults: AuthorLookupReport[];
  similarResults: SimilarSeedReport[];
  manualReview: ManualReview | null;
}

const EPSILON = 1e-9;

export function evaluateThresholdChecks(
  summary: EvaluationSummary,
  thresholds: EvaluationThresholdConfig = DEFAULT_EVAL_THRESHOLDS
): ThresholdCheck[] {
  const { lexical, semantic, hybrid } = summary.discovery.modes;
  const exactTitleAccuracy = summary.exact.title.accuracy;
  const exactIsbnAccuracy = summary.exact.isbn.accuracy;
  const authorPassRate =
    summary.author.total === 0
      ? 0
      : summary.author.passed / summary.author.total;
  const hybridDelta = hybrid.ndcgAt10 - lexical.ndcgAt10;

  return [
    {
      id: "hybrid_ndcg10_gain",
      description: `Hybrid NDCG@10 must be at least lexical NDCG@10 + ${thresholds.hybridMinNdcg10Delta}`,
      passed:
        hybridDelta + EPSILON >= thresholds.hybridMinNdcg10Delta,
      actual: hybridDelta,
      expected: thresholds.hybridMinNdcg10Delta,
      details: `hybrid=${formatNumber(hybrid.ndcgAt10)}, lexical=${formatNumber(lexical.ndcgAt10)}`,
    },
    {
      id: "hybrid_not_below_semantic",
      description: "Hybrid NDCG@10 must not underperform semantic-only NDCG@10",
      passed: hybrid.ndcgAt10 + EPSILON >= semantic.ndcgAt10,
      actual: hybrid.ndcgAt10,
      expected: semantic.ndcgAt10,
      details: `hybrid=${formatNumber(hybrid.ndcgAt10)}, semantic=${formatNumber(semantic.ndcgAt10)}`,
    },
    {
      id: "semantic_contribution",
      description:
        "At least one discovery scenario must be won with semantic retrieval (semantic and hybrid beat lexical)",
      passed:
        summary.discovery.semanticContribution.semanticHybridWinCount >=
        thresholds.minSemanticWinningScenarios,
      actual: summary.discovery.semanticContribution.semanticHybridWinCount,
      expected: `>= ${thresholds.minSemanticWinningScenarios}`,
      details: `semantic beats lexical on ${summary.discovery.semanticContribution.semanticBeatsLexicalCount} queries; semantic+hybrid win on ${summary.discovery.semanticContribution.semanticHybridWinCount}`,
    },
    {
      id: "exact_title_top1_accuracy",
      description: "Exact title lookup top-1 accuracy must be 100%",
      passed: exactTitleAccuracy + EPSILON >= thresholds.exactTop1Accuracy,
      actual: exactTitleAccuracy,
      expected: thresholds.exactTop1Accuracy,
      details: `${summary.exact.title.correct}/${summary.exact.title.total}`,
    },
    {
      id: "exact_isbn_top1_accuracy",
      description: "Exact ISBN lookup top-1 accuracy must be 100%",
      passed: exactIsbnAccuracy + EPSILON >= thresholds.exactTop1Accuracy,
      actual: exactIsbnAccuracy,
      expected: thresholds.exactTop1Accuracy,
      details: `${summary.exact.isbn.correct}/${summary.exact.isbn.total}`,
    },
    {
      id: "author_lookup_quality",
      description:
        "Author lookups must place intended-author works ahead of unrelated authors",
      passed: authorPassRate + EPSILON >= thresholds.authorLookupPassRate,
      actual: authorPassRate,
      expected: thresholds.authorLookupPassRate,
      details: `${summary.author.passed}/${summary.author.total} author lookups passed`,
    },
    {
      id: "similar_duplicate_editions",
      description: "Similar-book results must contain zero duplicate editions",
      passed:
        summary.similar.duplicateEditions <=
        thresholds.maxSimilarDuplicateEditions,
      actual: summary.similar.duplicateEditions,
      expected: `<= ${thresholds.maxSimilarDuplicateEditions}`,
      details: `source leaks=${summary.similar.sourceLeaks}`,
    },
    {
      id: "manual_review_completed",
      description:
        "Manual false-positive review must be completed and recorded, including known failures",
      passed: thresholds.requireManualReview
        ? summary.manualReview.completed
        : true,
      actual: summary.manualReview.completed ? "completed" : "not recorded",
      expected: "completed",
    },
  ];
}

export function formatMarkdownReport(report: EvaluationReport): string {
  const lines: string[] = [];
  lines.push("# Evaluation Report");
  lines.push("");
  lines.push(`**Generated:** ${report.generatedAt}`);
  lines.push(`**Status:** ${report.passed ? "PASS" : "FAIL"}`);
  lines.push("");
  lines.push("## Evaluation Set");
  lines.push("");
  lines.push(`- Path: \`${report.evalSet.path}\``);
  lines.push(`- Revision: ${report.evalSet.revision}`);
  lines.push(`- Frozen at: ${report.evalSet.frozenAt}`);
  lines.push(`- Snapshot SHA-256: \`${report.evalSet.snapshotSha256}\``);
  lines.push("");
  lines.push("## Index");
  lines.push("");
  lines.push(`- Path: \`${report.index.dbPath}\``);
  lines.push(`- Rows: ${report.index.rowCount ?? "unknown"}`);
  lines.push(
    `- Model: \`${report.index.modelId}\` (${report.index.dimensions} dimensions)`
  );
  lines.push("");
  lines.push("## Discovery Metrics");
  lines.push("");
  lines.push("| Mode | Precision@10 | Recall@20 | NDCG@10 | MRR |");
  lines.push("| --- | ---: | ---: | ---: | ---: |");
  for (const mode of ["lexical", "semantic", "hybrid"] as const) {
    const metrics = report.summary.discovery.modes[mode];
    lines.push(
      `| ${mode} | ${formatNumber(metrics.precisionAt10)} | ${formatNumber(metrics.recallAt20)} | ${formatNumber(metrics.ndcgAt10)} | ${formatNumber(metrics.mrr)} |`
    );
  }
  lines.push("");
  lines.push(
    `Semantic beats lexical on ${report.summary.discovery.semanticContribution.semanticBeatsLexicalCount} queries; semantic+hybrid win on ${report.summary.discovery.semanticContribution.semanticHybridWinCount} queries.`
  );
  lines.push("");
  lines.push("## Other Metrics");
  lines.push("");
  lines.push("### Exact Lookups");
  lines.push("");
  lines.push("| Lookup | Total | Correct | Accuracy |");
  lines.push("| --- | ---: | ---: | ---: |");
  for (const [label, entry] of [
    ["Title", report.summary.exact.title],
    ["ISBN", report.summary.exact.isbn],
    ["Combined", report.summary.exact.combined],
  ] as const) {
    lines.push(
      `| ${label} | ${entry.total} | ${entry.correct} | ${formatNumber(entry.accuracy)} |`
    );
  }
  lines.push("");
  lines.push("### Author Lookups");
  lines.push("");
  lines.push(
    `Passed ${report.summary.author.passed}/${report.summary.author.total} author lookups.`
  );
  lines.push("");
  lines.push("### Similar Books");
  lines.push("");
  lines.push(`- Seeds: ${report.summary.similar.seeds}`);
  lines.push(`- Results checked: ${report.summary.similar.totalResults}`);
  lines.push(
    `- Duplicate editions: ${report.summary.similar.duplicateEditions}`
  );
  lines.push(`- Source work leaks: ${report.summary.similar.sourceLeaks}`);
  lines.push("");
  lines.push("## Threshold Checks");
  lines.push("");
  lines.push("| Check | Status | Actual | Expected | Description | Details |");
  lines.push("| --- | --- | ---: | ---: | --- | --- |");
  for (const check of report.checks) {
    lines.push(
      `| ${cell(check.id)} | ${check.passed ? "PASS" : "FAIL"} | ${cell(formatCheckValue(check.actual))} | ${cell(formatCheckValue(check.expected))} | ${cell(check.description)} | ${cell(check.details ?? "")} |`
    );
  }
  lines.push("");
  lines.push("## Discovery Queries");
  lines.push("");
  lines.push(
    "| ID | Intent | Query | Lexical NDCG@10 | Semantic NDCG@10 | Hybrid NDCG@10 |"
  );
  lines.push("| --- | --- | --- | ---: | ---: | ---: |");
  for (const result of report.discoveryResults) {
    lines.push(
      `| ${cell(result.id)} | ${cell(result.intent)} | ${cell(result.query)} | ${formatNumber(result.metrics.lexical.ndcgAt10)} | ${formatNumber(result.metrics.semantic.ndcgAt10)} | ${formatNumber(result.metrics.hybrid.ndcgAt10)} |`
    );
  }
  lines.push("");
  lines.push("## Exact Lookup Detail");
  lines.push("");
  lines.push("| ID | Kind | Query | Expected | Top-1 | Status | Passed |");
  lines.push("| --- | --- | --- | --- | --- | --- | --- |");
  for (const result of report.exactResults) {
    lines.push(
      `| ${cell(result.id)} | ${cell(result.kind)} | ${cell(result.query)} | ${cell(result.expectedWorkId)} | ${cell(result.topWorkId ?? "none")} | ${cell(result.exactMatchStatus)} | ${result.passed ? "PASS" : "FAIL"} |`
    );
  }
  lines.push("");
  lines.push("## Author Lookup Detail");
  lines.push("");
  lines.push(
    "| ID | Query | Intended in Top 5 | Passed | Top 5 |"
  );
  lines.push("| --- | --- | ---: | --- | --- |");
  for (const result of report.authorResults) {
    const top5 = result.topResults
      .map(
        (item) =>
          `${item.workId}${item.intendedAuthor ? "" : " (unrelated)"}`
      )
      .join(", ");
    lines.push(
      `| ${cell(result.id)} | ${cell(result.query)} | ${result.intendedInTop5} | ${result.passed ? "PASS" : "FAIL"} | ${cell(top5)} |`
    );
  }
  lines.push("");
  lines.push("## Similar-Book Detail");
  lines.push("");
  lines.push(
    "| ID | Source | Results | Duplicate editions | Source returned | Passed |"
  );
  lines.push("| --- | --- | ---: | ---: | --- | --- |");
  for (const result of report.similarResults) {
    lines.push(
      `| ${cell(result.id)} | ${cell(result.sourceWorkId)} | ${result.resultCount} | ${result.duplicateEditions} | ${result.sourceReturned ? "yes" : "no"} | ${result.passed ? "PASS" : "FAIL"} |`
    );
  }
  lines.push("");
  lines.push("## Manual Review");
  lines.push("");
  if (report.manualReview === null) {
    lines.push("Manual review not recorded.");
  } else {
    const review = report.manualReview;
    lines.push(`- Reviewer: ${review.reviewer}`);
    lines.push(`- Reviewed at: ${review.reviewedAt}`);
    lines.push(`- Completed: ${review.completed ? "yes" : "no"}`);
    lines.push(`- Scope: ${review.scope}`);
    lines.push("");
    lines.push(review.summary);
    lines.push("");
    lines.push("### False Positives");
    lines.push("");
    if (review.falsePositives.length === 0) {
      lines.push("None recorded.");
    } else {
      for (const finding of review.falsePositives) {
        lines.push(`- ${formatFinding(finding)}`);
      }
    }
    lines.push("");
    lines.push("### Known Failures");
    lines.push("");
    if (review.knownFailures.length === 0) {
      lines.push("None recorded.");
    } else {
      for (const finding of review.knownFailures) {
        lines.push(`- ${formatFinding(finding)}`);
      }
    }
  }
  lines.push("");
  return lines.join("\n");
}

export async function writeEvaluationReports(
  report: EvaluationReport,
  options: { reportsDir: string }
): Promise<{ jsonPath: string; markdownPath: string }> {
  await mkdir(options.reportsDir, { recursive: true });
  const jsonPath = join(options.reportsDir, "latest.json");
  const markdownPath = join(options.reportsDir, "latest.md");
  await writeFile(
    jsonPath,
    `${JSON.stringify(report, null, 2)}\n`,
    "utf8"
  );
  await writeFile(markdownPath, `${formatMarkdownReport(report)}\n`, "utf8");
  return { jsonPath, markdownPath };
}

export function parseManualReview(raw: unknown): ManualReview {
  const issues: string[] = [];
  if (!isRecord(raw)) {
    throw new Error("Manual review must be an object");
  }
  const completed = raw.completed;
  if (typeof completed !== "boolean") {
    issues.push("manual review.completed must be a boolean");
  }
  const reviewer = requireString(raw, "reviewer", issues);
  const reviewedAt = requireString(raw, "reviewedAt", issues);
  if (reviewedAt !== null && !/^\d{4}-\d{2}-\d{2}$/.test(reviewedAt)) {
    issues.push("manual review.reviewedAt must be YYYY-MM-DD");
  }
  const scope = requireString(raw, "scope", issues);
  const summary = requireString(raw, "summary", issues);
  const falsePositives = parseFindings(raw.falsePositives, "falsePositives", issues);
  const knownFailures = parseFindings(raw.knownFailures, "knownFailures", issues);

  if (issues.length > 0) {
    throw new Error(`Invalid manual review: ${issues.join("; ")}`);
  }
  return {
    completed: completed as boolean,
    reviewer: reviewer!,
    reviewedAt: reviewedAt!,
    scope: scope!,
    summary: summary!,
    falsePositives: falsePositives!,
    knownFailures: knownFailures!,
  };
}

function parseFindings(
  value: unknown,
  field: string,
  issues: string[]
): ManualReviewFinding[] | null {
  if (!Array.isArray(value)) {
    issues.push(`manual review.${field} must be an array`);
    return null;
  }
  const findings: ManualReviewFinding[] = [];
  value.forEach((item, index) => {
    const path = `manual review.${field}[${index}]`;
    if (!isRecord(item)) {
      issues.push(`${path} must be an object`);
      return;
    }
    const issue = requireString(item, "issue", issues, path);
    const queryId = optionalString(item, "queryId", issues, path);
    const workId = optionalString(item, "workId", issues, path);
    const title = optionalString(item, "title", issues, path);
    if (issue !== null) {
      findings.push({
        issue,
        ...(queryId !== undefined ? { queryId } : {}),
        ...(workId !== undefined ? { workId } : {}),
        ...(title !== undefined ? { title } : {}),
      });
    }
  });
  return findings;
}

function requireString(
  record: Record<string, unknown>,
  key: string,
  issues: string[],
  base = "manual review"
): string | null {
  const value = record[key];
  if (typeof value !== "string" || value.trim() === "") {
    issues.push(`${base}.${key} must be a non-empty string`);
    return null;
  }
  return value;
}

function optionalString(
  record: Record<string, unknown>,
  key: string,
  issues: string[],
  base: string
): string | undefined {
  const value = record[key];
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || value.trim() === "") {
    issues.push(`${base}.${key} must be a non-empty string when present`);
    return undefined;
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatNumber(value: number): string {
  return value.toFixed(3);
}

function formatCheckValue(value: number | string): string {
  return typeof value === "number" ? formatNumber(value) : value;
}

function formatFinding(finding: ManualReviewFinding): string {
  const context = [
    finding.queryId,
    finding.workId,
    finding.title,
  ]
    .filter((part): part is string => part !== undefined && part.trim() !== "")
    .join(" — ");
  return context === "" ? finding.issue : `${context}: ${finding.issue}`;
}

function cell(value: string | number): string {
  return String(value).replace(/\|/g, "\\|").replace(/\s+/g, " ").trim();
}
