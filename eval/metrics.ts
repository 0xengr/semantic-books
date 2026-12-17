import type { RelevanceGrade } from "./schema";

export const PRECISION_K = 10;
export const RECALL_K = 20;
export const NDCG_K = 10;

export interface RelevanceJudgment {
  workId: string;
  grade: RelevanceGrade;
}

export interface RankingMetrics {
  precisionAt10: number;
  recallAt20: number;
  ndcgAt10: number;
  mrr: number;
}

export function precisionAtK(
  rankedIds: readonly string[],
  relevantIds: ReadonlySet<string>,
  k: number = PRECISION_K
): number {
  assertPositiveInteger("k", k);
  let hits = 0;
  for (const id of rankedIds.slice(0, k)) {
    if (relevantIds.has(id)) {
      hits += 1;
    }
  }
  return hits / k;
}

export function recallAtK(
  rankedIds: readonly string[],
  relevantIds: ReadonlySet<string>,
  k: number = RECALL_K
): number {
  assertPositiveInteger("k", k);
  if (relevantIds.size === 0) {
    return 0;
  }
  let hits = 0;
  for (const id of rankedIds.slice(0, k)) {
    if (relevantIds.has(id)) {
      hits += 1;
    }
  }
  return hits / relevantIds.size;
}

export function ndcgAtK(
  rankedIds: readonly string[],
  judgments: readonly RelevanceJudgment[],
  k: number = NDCG_K
): number {
  assertPositiveInteger("k", k);
  const gradeById = new Map<string, RelevanceGrade>();
  for (const judgment of judgments) {
    gradeById.set(judgment.workId, judgment.grade);
  }

  let dcg = 0;
  rankedIds.slice(0, k).forEach((id, index) => {
    const grade = gradeById.get(id) ?? 0;
    dcg += relevanceGain(grade) / Math.log2(index + 2);
  });

  const idealGrades = judgments
    .map((judgment) => judgment.grade)
    .filter((grade) => grade > 0)
    .sort((left, right) => right - left);

  let idcg = 0;
  idealGrades.slice(0, k).forEach((grade, index) => {
    idcg += relevanceGain(grade) / Math.log2(index + 2);
  });

  if (idcg === 0) {
    return 0;
  }
  return dcg / idcg;
}

export function reciprocalRank(
  rankedIds: readonly string[],
  relevantIds: ReadonlySet<string>
): number {
  for (let index = 0; index < rankedIds.length; index += 1) {
    if (relevantIds.has(rankedIds[index]!)) {
      return 1 / (index + 1);
    }
  }
  return 0;
}

export function computeRankingMetrics(
  rankedIds: readonly string[],
  judgments: readonly RelevanceJudgment[]
): RankingMetrics {
  const relevantIds = new Set(
    judgments
      .filter((judgment) => judgment.grade > 0)
      .map((judgment) => judgment.workId)
  );
  return {
    precisionAt10: precisionAtK(rankedIds, relevantIds, PRECISION_K),
    recallAt20: recallAtK(rankedIds, relevantIds, RECALL_K),
    ndcgAt10: ndcgAtK(rankedIds, judgments, NDCG_K),
    mrr: reciprocalRank(rankedIds, relevantIds),
  };
}

export function meanMetrics(
  metricsList: readonly RankingMetrics[]
): RankingMetrics {
  if (metricsList.length === 0) {
    return {
      precisionAt10: 0,
      recallAt20: 0,
      ndcgAt10: 0,
      mrr: 0,
    };
  }
  const totals = metricsList.reduce<RankingMetrics>(
    (totals, metrics) => ({
      precisionAt10: totals.precisionAt10 + metrics.precisionAt10,
      recallAt20: totals.recallAt20 + metrics.recallAt20,
      ndcgAt10: totals.ndcgAt10 + metrics.ndcgAt10,
      mrr: totals.mrr + metrics.mrr,
    }),
    { precisionAt10: 0, recallAt20: 0, ndcgAt10: 0, mrr: 0 }
  );
  const count = metricsList.length;
  return {
    precisionAt10: totals.precisionAt10 / count,
    recallAt20: totals.recallAt20 / count,
    ndcgAt10: totals.ndcgAt10 / count,
    mrr: totals.mrr / count,
  };
}

function relevanceGain(grade: RelevanceGrade): number {
  return grade > 0 ? 2 ** grade - 1 : 0;
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
}
