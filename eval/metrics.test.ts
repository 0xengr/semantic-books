import { describe, expect, test } from "bun:test";
import {
  computeRankingMetrics,
  meanMetrics,
  ndcgAtK,
  precisionAtK,
  recallAtK,
  reciprocalRank,
  type RelevanceJudgment,
} from "./metrics";

describe("precisionAtK", () => {
  test("counts relevant ids in the top k over a fixed k denominator", () => {
    const ranked = ["a", "x", "b", "y", "c"];
    const relevant = new Set(["a", "b", "z"]);

    expect(precisionAtK(ranked, relevant, 5)).toBe(0.4);
    expect(precisionAtK(ranked, relevant, 10)).toBe(0.2);
  });

  test("uses only the top k ids", () => {
    const ranked = ["a", "b", "c"];
    const relevant = new Set(["c"]);

    expect(precisionAtK(ranked, relevant, 2)).toBe(0);
  });
});

describe("recallAtK", () => {
  test("divides retrieved relevant ids in the top k by all relevant judgments", () => {
    const ranked = ["a", "x", "b", "y", "c"];
    const relevant = new Set(["a", "b", "c", "z"]);

    expect(recallAtK(ranked, relevant, 3)).toBe(0.5);
    expect(recallAtK(ranked, relevant, 5)).toBe(0.75);
  });

  test("returns zero when there are no relevant judgments", () => {
    expect(recallAtK(["a", "b"], new Set(), 20)).toBe(0);
  });
});

describe("ndcgAtK", () => {
  const judgments: RelevanceJudgment[] = [
    { workId: "a", grade: 2 },
    { workId: "b", grade: 1 },
    { workId: "c", grade: 2 },
    { workId: "d", grade: 0 },
  ];

  test("applies graded gains (2^grade - 1) and logarithmic rank discounts", () => {
    // DCG@10 = 3/log2(2) + 0 + 1/log2(4) + 3/log2(5)
    // IDCG@10 = 3/log2(2) + 3/log2(3) + 1/log2(4)
    expect(ndcgAtK(["a", "x", "b", "c"], judgments, 10)).toBeCloseTo(
      0.8885994691,
      9
    );
  });

  test("is 1 for the ideal graded ranking and ignores grade 0", () => {
    expect(ndcgAtK(["c", "a", "b", "d"], judgments, 10)).toBeCloseTo(1, 12);
  });

  test("treats unjudged results as grade 0 and returns 0 with no relevant grades", () => {
    const withUnjudged = ndcgAtK(["unknown", "a"], judgments, 10);
    const withoutRelevant = ndcgAtK(
      ["a", "b"],
      [
        { workId: "a", grade: 0 },
        { workId: "b", grade: 0 },
      ],
      10
    );

    expect(withUnjudged).toBeLessThan(1);
    expect(withUnjudged).toBeGreaterThan(0);
    expect(withoutRelevant).toBe(0);
  });

  test("only scores the top k positions and only takes ideal grades from top k", () => {
    const result = ndcgAtK(["x", "a", "b", "c"], judgments, 2);
    expect(result).toBeCloseTo(
      (3 / Math.log2(3)) / (3 / Math.log2(2) + 3 / Math.log2(3)),
      12
    );
  });
});

describe("reciprocalRank", () => {
  test("returns the reciprocal of the first relevant rank", () => {
    expect(reciprocalRank(["x", "a", "b"], new Set(["a", "c"]))).toBe(0.5);
    expect(reciprocalRank(["a", "b"], new Set(["a"]))).toBe(1);
  });

  test("returns zero when no relevant result appears", () => {
    expect(reciprocalRank(["x", "y"], new Set(["a"]))).toBe(0);
  });
});

describe("computeRankingMetrics and meanMetrics", () => {
  test("computes all four metrics from one ranked list and graded judgments", () => {
    const judgments: RelevanceJudgment[] = [
      { workId: "a", grade: 2 },
      { workId: "b", grade: 1 },
    ];
    const metrics = computeRankingMetrics(["x", "a", "b"], judgments);

    expect(metrics.precisionAt10).toBe(0.2);
    expect(metrics.recallAt20).toBe(1);
    expect(metrics.ndcgAt10).toBeGreaterThan(0);
    expect(metrics.ndcgAt10).toBeLessThan(1);
    expect(metrics.mrr).toBe(0.5);
  });

  test("averages metrics across queries", () => {
    const mean = meanMetrics([
      { precisionAt10: 0.2, recallAt20: 0.5, ndcgAt10: 0.4, mrr: 1 },
      { precisionAt10: 0.4, recallAt20: 1, ndcgAt10: 0.8, mrr: 0.5 },
    ]);

    expect(mean.precisionAt10).toBeCloseTo(0.3, 12);
    expect(mean.recallAt20).toBeCloseTo(0.75, 12);
    expect(mean.ndcgAt10).toBeCloseTo(0.6, 12);
    expect(mean.mrr).toBeCloseTo(0.75, 12);
  });

  test("returns zeroed metrics for an empty list", () => {
    expect(meanMetrics([])).toEqual({
      precisionAt10: 0,
      recallAt20: 0,
      ndcgAt10: 0,
      mrr: 0,
    });
  });
});
