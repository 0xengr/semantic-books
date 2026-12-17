import { describe, expect, test } from "bun:test";
import {
  CATEGORY_LABELS,
  CATEGORY_SLUGS,
  mapCategories,
  mapCategoryTerm,
} from "./taxonomy";

describe("controlled category taxonomy", () => {
  test("defines the 15 seed categories with deterministic kebab-case slugs", () => {
    expect(CATEGORY_SLUGS).toEqual([
      "technology",
      "science",
      "mathematics",
      "fiction",
      "fantasy",
      "mystery",
      "history",
      "philosophy",
      "psychology",
      "business",
      "economics",
      "biography",
      "self-improvement",
      "literature",
      "poetry",
    ]);
    expect(CATEGORY_SLUGS).toHaveLength(15);
    expect(CATEGORY_LABELS["self-improvement"]).toBe("Self-improvement");
    for (const slug of CATEGORY_SLUGS) {
      expect(slug).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
      expect(CATEGORY_LABELS[slug].trim().length).toBeGreaterThan(0);
    }
  });

  test("maps category aliases to canonical slugs", () => {
    expect(mapCategoryTerm("Self-Help")).toEqual(["self-improvement"]);
    expect(mapCategoryTerm("Math")).toEqual(["mathematics"]);
    expect(mapCategoryTerm("Autobiography")).toEqual(["biography"]);
    expect(mapCategoryTerm("Sci-Fi")).toEqual(["fiction"]);
    expect(mapCategoryTerm("Computer Science")).toEqual(["technology"]);
    expect(mapCategoryTerm("Detective fiction")).toEqual(["mystery"]);
    expect(mapCategoryTerm("LITERARY CRITICISM")).toEqual(["literature"]);
  });

  test("maps Google Books hierarchy without turning science fiction into Science", () => {
    expect(
      mapCategories({
        categories: [
          "Fiction / Fantasy / General",
          "Fiction / Science Fiction / General",
        ],
      })
    ).toEqual(["fiction", "fantasy"]);
  });

  test("keeps primary first, deduplicates, and caps at three categories", () => {
    expect(
      mapCategories({
        categories: ["Biography & Autobiography"],
        subjects: ["Astronomy", "Philosophy", "Poetry"],
      })
    ).toEqual(["biography", "science", "philosophy"]);

    expect(
      mapCategories({
        subjects: ["Self-Help", "Business & Economics", "Computer Science"],
      })
    ).toEqual(["self-improvement", "business", "economics"]);

    expect(
      mapCategories({
        subjects: ["science", "Science", "Physics"],
      })
    ).toEqual(["science"]);
  });

  test("is deterministic and preserves unmatched input as an empty mapping", () => {
    const input = {
      categories: ["Fiction / Mystery"],
      subjects: ["Unclassifiable Topic", "History"],
    };
    const first = mapCategories(input);
    const second = mapCategories(input);

    expect(first).toEqual(["fiction", "mystery", "history"]);
    expect(second).toEqual(first);
    expect(mapCategories({ subjects: ["Unclassifiable Topic"] })).toEqual([]);
  });
});
