import { describe, expect, test } from "bun:test";
import { RRF_K, reciprocalRankFusion } from "./rrf";

interface TestDoc {
  id: string;
  label?: string;
}

describe("reciprocalRankFusion", () => {
  test("uses k=60 and 1-based ranks for documents in both and single lists", () => {
    const semantic: TestDoc[] = [
      { id: "a" },
      { id: "b" },
      { id: "c" },
    ];
    const lexical: TestDoc[] = [
      { id: "c" },
      { id: "a" },
      { id: "d" },
    ];

    const fused = reciprocalRankFusion(semantic, lexical);
    expect(RRF_K).toBe(60);
    expect(fused.map((entry) => entry.id)).toEqual(["a", "c", "b", "d"]);

    const byId = new Map(fused.map((entry) => [entry.id, entry]));
    expect(byId.get("a")).toMatchObject({
      semanticRank: 1,
      lexicalRank: 2,
    });
    expect(byId.get("a")!.score).toBeCloseTo(1 / 61 + 1 / 62, 12);

    expect(byId.get("c")).toMatchObject({
      semanticRank: 3,
      lexicalRank: 1,
    });
    expect(byId.get("c")!.score).toBeCloseTo(1 / 63 + 1 / 61, 12);

    expect(byId.get("b")).toMatchObject({
      semanticRank: 2,
      lexicalRank: null,
    });
    expect(byId.get("b")!.score).toBeCloseTo(1 / 62, 12);

    expect(byId.get("d")).toMatchObject({
      semanticRank: null,
      lexicalRank: 3,
    });
    expect(byId.get("d")!.score).toBeCloseTo(1 / 63, 12);
  });

  test("preserves the source items from each list and supports a custom k", () => {
    const semantic: TestDoc[] = [{ id: "a", label: "semantic-a" }];
    const lexical: TestDoc[] = [
      { id: "a", label: "lexical-a" },
      { id: "b", label: "lexical-b" },
    ];

    const fused = reciprocalRankFusion(semantic, lexical, { k: 10 });
    const byId = new Map(fused.map((entry) => [entry.id, entry]));

    expect(byId.get("a")!.semantic).toEqual({
      id: "a",
      label: "semantic-a",
    });
    expect(byId.get("a")!.lexical).toEqual({
      id: "a",
      label: "lexical-a",
    });
    expect(byId.get("a")!.score).toBeCloseTo(1 / 11 + 1 / 11, 12);
    expect(byId.get("b")!.score).toBeCloseTo(1 / 12, 12);
    expect(byId.get("b")!.semantic).toBeNull();
  });

  test("rejects non-positive k values", () => {
    expect(() => reciprocalRankFusion([], [], { k: 0 })).toThrow(
      "RRF k must be a positive finite number"
    );
    expect(() => reciprocalRankFusion([], [], { k: Number.NaN })).toThrow(
      "RRF k must be a positive finite number"
    );
  });
});
