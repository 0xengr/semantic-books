import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { parseEvalSet, type EvalSet } from "./schema";

const CATEGORY_SLUGS = [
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
] as const;

interface CatalogWork {
  id: string;
  title: string;
  authors: string[];
  isbn10: string[];
  isbn13: string[];
}

const root = resolve(import.meta.dir, "..");
const evalSetPath = resolve(import.meta.dir, "eval-set.json");
const booksPath = resolve(root, "data/catalog/books.json");

const evalSetBytes = await readFile(evalSetPath, "utf8");
const booksBytes = await readFile(booksPath);
const books = JSON.parse(booksBytes.toString("utf8")) as CatalogWork[];
const worksById = new Map(books.map((work) => [work.id, work]));

function loadEvalSet(): EvalSet {
  return parseEvalSet(JSON.parse(evalSetBytes));
}

function normalizeTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

describe("evaluation set schema", () => {
  test("committed eval-set.json parses as a valid frozen evaluation set", () => {
    const evalSet = loadEvalSet();

    expect(evalSet.schemaVersion).toBe(1);
    expect(evalSet.revision).toBe(1);
    expect(evalSet.frozen).toBe(true);
    expect(evalSet.changeLog).toEqual([]);
  });

  test("rejects a later revision without a recorded change reason", () => {
    const base = JSON.parse(evalSetBytes) as Record<string, unknown>;

    expect(() =>
      parseEvalSet({ ...base, revision: 2, changeLog: [] })
    ).toThrow(/changeLog/);

    expect(() =>
      parseEvalSet({
        ...base,
        revision: 2,
        changeLog: [{ revision: 2, date: "2026-12-18", reason: "Filled a coverage gap in poetry." }],
      })
    ).not.toThrow();
  });

  test("rejects malformed discovery judgments and duplicate ids", () => {
    const base = JSON.parse(evalSetBytes) as EvalSet;
    const malformed = structuredClone(base);
    malformed.discoveryQueries[0]!.judgments[0]!.grade = 3 as never;

    expect(() => parseEvalSet(malformed)).toThrow(/grade/);

    const duplicate = structuredClone(base);
    duplicate.discoveryQueries[1]!.id = duplicate.discoveryQueries[0]!.id;
    expect(() => parseEvalSet(duplicate)).toThrow(/duplicate/i);
  });

  test("rejects similar seeds that judge the seed itself", () => {
    const base = JSON.parse(evalSetBytes) as EvalSet;
    const malformed = structuredClone(base);
    malformed.similarSeeds[0]!.neighbors[0]!.workId =
      malformed.similarSeeds[0]!.sourceWorkId;

    expect(() => parseEvalSet(malformed)).toThrow(/source/i);
  });
});

describe("evaluation set references", () => {
  test("all referenced discovery, exact, and similar work ids exist in the snapshot", () => {
    const evalSet = loadEvalSet();
    const missing = new Set<string>();

    for (const query of evalSet.discoveryQueries) {
      for (const judgment of query.judgments) {
        if (!worksById.has(judgment.workId)) {
          missing.add(`${query.id}:${judgment.workId}`);
        }
      }
    }
    for (const lookup of evalSet.exactLookups) {
      if (lookup.expectedWorkId !== undefined && !worksById.has(lookup.expectedWorkId)) {
        missing.add(`${lookup.id}:${lookup.expectedWorkId}`);
      }
      for (const workId of lookup.expectedWorkIds ?? []) {
        if (!worksById.has(workId)) {
          missing.add(`${lookup.id}:${workId}`);
        }
      }
    }
    for (const seed of evalSet.similarSeeds) {
      if (!worksById.has(seed.sourceWorkId)) {
        missing.add(`${seed.id}:${seed.sourceWorkId}`);
      }
      for (const neighbor of seed.neighbors) {
        if (!worksById.has(neighbor.workId)) {
          missing.add(`${seed.id}:${neighbor.workId}`);
        }
      }
    }

    expect([...missing]).toEqual([]);
  });

  test("exact title and ISBN lookups resolve to their expected snapshot work", () => {
    const evalSet = loadEvalSet();

    for (const lookup of evalSet.exactLookups) {
      if (lookup.kind === "title") {
        const expected = worksById.get(lookup.expectedWorkId!);
        expect(expected).toBeDefined();
        expect(normalizeTitle(lookup.query)).toBe(normalizeTitle(expected!.title));
      } else if (lookup.kind === "isbn") {
        const expected = worksById.get(lookup.expectedWorkId!);
        expect(expected).toBeDefined();
        const normalized = lookup.query.replace(/[\s-]/g, "").toUpperCase();
        const candidates =
          lookup.isbnForm === "isbn10" ? expected!.isbn10 : expected!.isbn13;
        expect(candidates).toContain(normalized);
      } else {
        for (const workId of lookup.expectedWorkIds ?? []) {
          const work = worksById.get(workId);
          expect(work).toBeDefined();
          const hasAuthor = work!.authors.some(
            (author) =>
              author.toLowerCase() === lookup.expectedAuthor!.toLowerCase()
          );
          expect(hasAuthor).toBe(true);
        }
      }
    }
  });

  test("snapshot checksum and work count match the committed catalog", () => {
    const evalSet = loadEvalSet();
    const sha256 = createHash("sha256").update(booksBytes).digest("hex");

    expect(evalSet.snapshot.sha256).toBe(sha256);
    expect(evalSet.snapshot.workCount).toBe(books.length);
  });
});

describe("evaluation set coverage", () => {
  test("contains the specified number of discovery, exact, and similar cases", () => {
    const evalSet = loadEvalSet();

    expect(evalSet.discoveryQueries).toHaveLength(60);
    expect(evalSet.exactLookups).toHaveLength(20);
    expect(evalSet.similarSeeds).toHaveLength(10);
  });

  test("discovery queries cover all 15 categories, cross-category topics, and missing books", () => {
    const evalSet = loadEvalSet();

    for (const slug of CATEGORY_SLUGS) {
      const categoryQueries = evalSet.discoveryQueries.filter(
        (query) =>
          query.intent === "category" &&
          query.categories.length === 1 &&
          query.categories[0] === slug
      );
      expect(categoryQueries.length).toBeGreaterThanOrEqual(3);
    }

    const crossCategory = evalSet.discoveryQueries.filter(
      (query) => query.intent === "cross-category"
    );
    expect(crossCategory.length).toBeGreaterThanOrEqual(8);
    for (const query of crossCategory) {
      expect(query.categories.length).toBeGreaterThanOrEqual(2);
    }

    const missingBook = evalSet.discoveryQueries.filter(
      (query) => query.intent === "missing-book-alternative"
    );
    expect(missingBook.length).toBeGreaterThanOrEqual(3);
    for (const query of missingBook) {
      expect(query.missingTitle?.trim().length ?? 0).toBeGreaterThan(0);
    }
  });

  test("each discovery query has 3-5 graded judgments spanning 2/1/0", () => {
    const evalSet = loadEvalSet();

    for (const query of evalSet.discoveryQueries) {
      expect(query.judgments.length).toBeGreaterThanOrEqual(3);
      expect(query.judgments.length).toBeLessThanOrEqual(5);

      const grades = query.judgments.map((judgment) => judgment.grade);
      expect(grades).toContain(2);
      expect(grades).toContain(1);
      expect(grades).toContain(0);

      const positiveCount = grades.filter((grade) => grade > 0).length;
      expect(positiveCount).toBeGreaterThanOrEqual(3);
    }
  });

  test("exact lookups cover title variants, ISBN-10/13, and authors", () => {
    const evalSet = loadEvalSet();
    const titles = evalSet.exactLookups.filter((lookup) => lookup.kind === "title");
    const isbns = evalSet.exactLookups.filter((lookup) => lookup.kind === "isbn");
    const authors = evalSet.exactLookups.filter((lookup) => lookup.kind === "author");

    expect(titles.length).toBeGreaterThanOrEqual(5);
    const variants = new Set(titles.map((lookup) => lookup.variant));
    for (const variant of ["plain", "case", "punctuation", "diacritics", "whitespace"]) {
      expect(variants.has(variant)).toBe(true);
    }

    expect(isbns.filter((lookup) => lookup.isbnForm === "isbn10").length).toBeGreaterThanOrEqual(4);
    expect(isbns.filter((lookup) => lookup.isbnForm === "isbn13").length).toBeGreaterThanOrEqual(4);
    expect(authors.length).toBeGreaterThanOrEqual(3);
  });

  test("similar seeds have 3-5 relevant judged neighbors", () => {
    const evalSet = loadEvalSet();

    for (const seed of evalSet.similarSeeds) {
      expect(seed.neighbors.length).toBeGreaterThanOrEqual(3);
      expect(seed.neighbors.length).toBeLessThanOrEqual(5);
      expect(seed.neighbors.some((neighbor) => neighbor.grade === 2)).toBe(true);
      const ids = seed.neighbors.map((neighbor) => neighbor.workId);
      expect(new Set(ids).size).toBe(ids.length);
      expect(ids).not.toContain(seed.sourceWorkId);
    }
  });
});
