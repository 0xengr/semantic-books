import { describe, expect, test } from "bun:test";
import {
  ELIGIBILITY_FAILURE_REASONS,
  checkEligibility,
  isEligible,
} from "./eligibility";
import {
  cleanDescription,
  deriveKeywords,
  isbn10To13,
  isbn13To10,
  normalizeIsbn,
  normalizeIsbnList,
  normalizeSubjects,
} from "./normalize";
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

describe("eligibility rules", () => {
  test("accepts a record with only the four required dimensions and no optional fields", () => {
    const candidate = {
      title: "A Valid Book",
      authors: ["A Valid Author"],
      description: "A non-empty description.",
      categories: ["science"],
      subjects: [],
    };
    const result = checkEligibility(candidate);

    expect(result).toEqual({ eligible: true, failures: [] });
    expect(isEligible(candidate)).toBe(true);
    expect(ELIGIBILITY_FAILURE_REASONS).toEqual([
      "missing_title",
      "missing_author",
      "missing_description",
      "missing_category_or_subject",
    ]);
  });

  test("rejects each missing required dimension with its exact reason", () => {
    expect(
      checkEligibility({
        title: "   ",
        authors: ["A Valid Author"],
        description: "Description",
        categories: ["science"],
      }).failures
    ).toEqual(["missing_title"]);

    expect(
      checkEligibility({
        title: "Title",
        authors: ["", "   "],
        description: "Description",
        categories: ["science"],
      }).failures
    ).toEqual(["missing_author"]);

    expect(
      checkEligibility({
        title: "Title",
        authors: ["A Valid Author"],
        description: "\n\t ",
        categories: ["science"],
      }).failures
    ).toEqual(["missing_description"]);

    expect(
      checkEligibility({
        title: "Title",
        authors: ["A Valid Author"],
        description: "Description",
        categories: ["   "],
        subjects: [],
      }).failures
    ).toEqual(["missing_category_or_subject"]);
  });

  test("reports all failures in a deterministic order when everything is missing", () => {
    expect(checkEligibility({})).toEqual({
      eligible: false,
      failures: [
        "missing_title",
        "missing_author",
        "missing_description",
        "missing_category_or_subject",
      ],
    });
  });

  test("accepts either a mapped category or a preserved subject, but not neither", () => {
    expect(
      checkEligibility({
        title: "Title",
        authors: ["Author"],
        description: "Description",
        categories: [],
        subjects: ["Unmapped source subject"],
      }).eligible
    ).toBe(true);

    expect(
      checkEligibility({
        title: "Title",
        authors: ["Author"],
        description: "Description",
        categories: ["philosophy"],
        subjects: [],
      }).eligible
    ).toBe(true);

    expect(
      checkEligibility({
        title: "Title",
        authors: ["Author"],
        description: "Description",
        categories: [],
        subjects: [],
      }).eligible
    ).toBe(false);
  });

  test("ignores optional fields and does not require ratings, ISBNs, covers, or dates", () => {
    const candidate = {
      title: "Title",
      authors: ["Author"],
      description: "Description",
      categories: ["fiction"],
      subjects: [],
      coverUrl: "",
      isbn10: [],
      isbn13: [],
      publisher: "",
      publishedDate: "",
      rating: undefined,
      ratingsCount: undefined,
    };
    const result = checkEligibility(candidate);

    expect(result).toEqual({ eligible: true, failures: [] });
  });
});

describe("description and text cleaning", () => {
  test("strips HTML, script/style blocks, comments, entities, and dirty whitespace", () => {
    const raw = `
      <div class="description">
        <p>Hello&nbsp;<b>world</b> &amp; friends.</p>
        <script>alert("drop me")</script>
        <style>.x { color: red; }</style>
        <!-- hidden comment -->
        <p>It&#39;s &quot;great&quot;.</p>
      </div>
    `;

    expect(cleanDescription(raw)).toBe(
      'Hello world & friends. It\'s "great".'
    );
  });

  test("accepts Open Library description objects and empty values", () => {
    expect(
      cleanDescription({
        type: "text",
        value: "<p>Value&nbsp;description</p>",
      })
    ).toBe("Value description");
    expect(cleanDescription(undefined)).toBe("");
    expect(cleanDescription(null)).toBe("");
    expect(cleanDescription("   \n ")).toBe("");
    expect(cleanDescription({ type: "text" })).toBe("");
  });
});

describe("ISBN normalization", () => {
  test("normalizes ISBN-10 and ISBN-13 with separators and converts both forms", () => {
    expect(normalizeIsbn("0-13-110362-8")).toEqual({
      isbn10: "0131103628",
      isbn13: "9780131103627",
    });
    expect(normalizeIsbn("978-0-306-40615-7")).toEqual({
      isbn10: "0306406152",
      isbn13: "9780306406157",
    });
    expect(normalizeIsbn("0-8044-2957-x")).toEqual({
      isbn10: "080442957X",
      isbn13: "9780804429573",
    });
  });

  test("rejects invalid checksums and malformed ISBNs", () => {
    expect(normalizeIsbn("9780131103628")).toEqual({});
    expect(normalizeIsbn("0131103629")).toEqual({});
    expect(normalizeIsbn("not-an-isbn")).toEqual({});
    expect(normalizeIsbn("")).toEqual({});
    expect(isbn10To13("bad")).toBeUndefined();
    expect(isbn13To10("9780131103628")).toBeUndefined();
  });

  test("converts explicitly between ISBN-10 and ISBN-13 where possible", () => {
    expect(isbn10To13("0131103628")).toBe("9780131103627");
    expect(isbn13To10("9780131103627")).toBe("0131103628");
    expect(isbn13To10("979-10-90636-07-1")).toBeUndefined();
    expect(normalizeIsbn("979-10-90636-07-1")).toEqual({
      isbn13: "9791090636071",
    });
  });

  test("normalizes ISBN lists, converts both forms, deduplicates, and drops invalid values", () => {
    expect(
      normalizeIsbnList([
        "0-13-110362-8",
        "9780131103627",
        "invalid",
        "9780306406157",
        "0306406152",
        "979-10-90636-07-1",
      ])
    ).toEqual({
      isbn10: ["0131103628", "0306406152"],
      isbn13: [
        "9780131103627",
        "9780306406157",
        "9791090636071",
      ],
    });
  });
});

describe("subjects and keyword derivation", () => {
  test("normalizes and deduplicates subjects while preserving richer terms", () => {
    expect(
      normalizeSubjects([
        " Science ",
        "science",
        "  History   --   Philosophy ",
        "",
        "   ",
        "History -- Philosophy",
      ])
    ).toEqual(["Science", "History -- Philosophy"]);
  });

  test("derives normalized, deduplicated keywords from subjects and source keywords", () => {
    expect(
      deriveKeywords(
        ["Science", "History -- Philosophy", "science fiction"],
        ["Machine Learning", "science", "  "]
      )
    ).toEqual([
      "science",
      "history",
      "philosophy",
      "science fiction",
      "machine learning",
    ]);
  });
});
