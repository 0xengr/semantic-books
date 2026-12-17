import { describe, expect, test } from "bun:test";
import {
  DESCRIPTION_CHAR_CAP,
  DOCUMENT_TEMPLATE_VERSION,
  QUERY_INSTRUCTION,
  QUERY_TEMPLATE_VERSION,
  renderDocument,
  renderQuery,
} from "./templates";

describe("document template", () => {
  test("exposes a pinned version identifier", () => {
    expect(DOCUMENT_TEMPLATE_VERSION).toBe("doc-v1");
  });

  test("renders only approved fields as labeled lines", () => {
    const text = renderDocument({
      title: "Effective TypeScript",
      subtitle: "62 Specific Ways to Improve Your TypeScript",
      authors: ["Dan Vanderkam"],
      categories: ["Technology", "Software Engineering"],
      subjects: ["TypeScript", "JavaScript", "Type Systems"],
      keywords: ["programming", "type safety"],
      description: "A practical guide to TypeScript.",
    });

    expect(text).toBe(
      [
        "Title: Effective TypeScript",
        "Subtitle: 62 Specific Ways to Improve Your TypeScript",
        "Authors: Dan Vanderkam",
        "Categories: Technology, Software Engineering",
        "Subjects: TypeScript, JavaScript, Type Systems",
        "Keywords: programming, type safety",
        "Description: A practical guide to TypeScript.",
      ].join("\n")
    );
  });

  test("omits missing and empty fields", () => {
    const text = renderDocument({
      title: "Minimal Book",
      authors: ["Ada Lovelace"],
      categories: ["Science"],
      subjects: [],
      keywords: [],
      description: "   ",
    });

    expect(text).toBe(
      ["Title: Minimal Book", "Authors: Ada Lovelace", "Categories: Science"].join(
        "\n"
      )
    );
    expect(text).not.toContain("Subtitle:");
    expect(text).not.toContain("Subjects:");
    expect(text).not.toContain("Keywords:");
    expect(text).not.toContain("Description:");
  });

  test("normalizes whitespace in every rendered field", () => {
    const text = renderDocument({
      title: "  Effective\n  TypeScript  ",
      subtitle: " Ways   to\tImprove ",
      authors: ["  Dan   Vanderkam "],
      categories: [" Technology ", "  Software\tEngineering"],
      subjects: ["Type   Systems"],
      keywords: ["type   safety"],
      description: "Line one.\n\n   Line   two.  ",
    });

    expect(text).toBe(
      [
        "Title: Effective TypeScript",
        "Subtitle: Ways to Improve",
        "Authors: Dan Vanderkam",
        "Categories: Technology, Software Engineering",
        "Subjects: Type Systems",
        "Keywords: type safety",
        "Description: Line one. Line two.",
      ].join("\n")
    );
  });

  test("caps normalized description at 6,000 characters", () => {
    expect(DESCRIPTION_CHAR_CAP).toBe(6000);
    const longDescription = `${"a".repeat(3000)} \n ${"b".repeat(5000)}`;
    const text = renderDocument({
      title: "Long Book",
      authors: ["Author"],
      categories: ["Fiction"],
      subjects: [],
      keywords: [],
      description: longDescription,
    });

    const descriptionLine = text
      .split("\n")
      .find((line) => line.startsWith("Description: "));
    expect(descriptionLine).toBeDefined();
    const renderedDescription = descriptionLine!.slice("Description: ".length);
    expect(renderedDescription.length).toBe(6000);
    expect(renderedDescription).not.toContain("\n");
    expect(renderedDescription).toBe(
      "a".repeat(3000) + " " + "b".repeat(2999)
    );
  });

  test("ignores unapproved fields passed at runtime", () => {
    const input = {
      title: "Scoped Book",
      authors: ["Author"],
      categories: ["Fiction"],
      subjects: [],
      keywords: [],
      description: "Description.",
      rating: 4.8,
      ratingsCount: 12,
      isbn13: ["9780000000002"],
      coverUrl: "https://example.test/cover.jpg",
      publishedDate: "2020-01-01",
    };

    const text = renderDocument(input);

    expect(text).not.toContain("4.8");
    expect(text).not.toContain("9780000000002");
    expect(text).not.toContain("cover.jpg");
    expect(text).not.toContain("2020-01-01");
    expect(text).not.toContain("Rating");
    expect(text).not.toContain("ISBN");
  });
});

describe("query template", () => {
  test("exposes a pinned version identifier", () => {
    expect(QUERY_TEMPLATE_VERSION).toBe("query-v1");
  });

  test("renders the Qwen query instruction format with normalized query text", () => {
    const text = renderQuery("  human   psychology\n books ");

    expect(text).toBe(
      [
        `Instruct: ${QUERY_INSTRUCTION}`,
        "Query: human psychology books",
      ].join("\n")
    );
    expect(QUERY_INSTRUCTION).toBe(
      "Given a web search query, retrieve relevant passages that answer the query"
    );
  });

  test("rejects an empty normalized query", () => {
    expect(() => renderQuery("   \n\t ")).toThrow("Query text must not be empty");
  });
});
