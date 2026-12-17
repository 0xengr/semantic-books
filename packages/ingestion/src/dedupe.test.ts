import { describe, expect, test } from "bun:test";
import { WorkSchema, type Edition } from "@semantic-books/schemas";
import { dedupeWorks } from "./dedupe";
import {
  createFallbackWorkId,
  createOpenLibraryWorkId,
  createWorkId,
  normalizeAuthorKey,
  normalizeOpenLibraryWorkId,
  normalizeTitleKey,
} from "./ids";
import type { NormalizedWorkDraft } from "./normalize";

describe("deterministic work IDs", () => {
  test("builds Open Library work IDs from raw, path, and URL forms", () => {
    expect(createOpenLibraryWorkId("OL123W")).toBe("ol-OL123W");
    expect(createOpenLibraryWorkId("/works/OL123W")).toBe("ol-OL123W");
    expect(
      createOpenLibraryWorkId("https://openlibrary.org/works/OL123W.json")
    ).toBe("ol-OL123W");
    expect(normalizeOpenLibraryWorkId("/works/OL123W.json")).toBe("OL123W");
    expect(normalizeOpenLibraryWorkId("not-a-work")).toBeUndefined();
    expect(() => createOpenLibraryWorkId("not-a-work")).toThrow();
  });

  test("uses the Open Library ID when present, otherwise a deterministic hash fallback", () => {
    expect(
      createWorkId({
        openLibraryWorkId: "/works/OL123W",
        title: "Any Title",
        authors: ["Any Author"],
      })
    ).toBe("ol-OL123W");

    const fallback = createWorkId({
      title: "  The   Hobbit! ",
      authors: ["J.R.R. Tolkien", "Second Author"],
    });
    expect(fallback).toMatch(/^work-[0-9a-f]{16}$/);
    expect(fallback).toBe(
      createFallbackWorkId("The Hobbit!", "J.R.R. Tolkien")
    );
  });

  test("normalizes title and first author keys so hash fallback IDs are stable", () => {
    expect(normalizeTitleKey("The Hobbit: There & Back!")).toBe(
      "the hobbit there and back"
    );
    expect(normalizeAuthorKey("  J.R.R.   Tolkien ")).toBe("j r r tolkien");

    const first = createFallbackWorkId(
      "The Hobbit: There & Back!",
      "J.R.R. Tolkien"
    );
    const second = createFallbackWorkId(
      "the hobbit there and back",
      "j r r tolkien"
    );
    expect(second).toBe(first);
    expect(createFallbackWorkId("The Hobbit", "J.R.R. Tolkien")).not.toBe(
      first
    );
    expect(createFallbackWorkId("The Hobbit", "Another Author")).not.toBe(
      first
    );
  });
});

function makeDraft(
  overrides: Partial<NormalizedWorkDraft> = {}
): NormalizedWorkDraft {
  return {
    title: "Default Title",
    authors: ["Default Author"],
    description: "Default description",
    categories: ["fiction"],
    subjects: ["Fiction"],
    keywords: ["fiction"],
    isbn10: [],
    isbn13: [],
    language: "en",
    editions: [],
    identifiers: {},
    provenance: [],
    source: "open_library",
    ...overrides,
  };
}

function makeEdition(
  editionId: string,
  isbn13: string,
  overrides: Partial<Edition> = {}
): Edition {
  return {
    editionId,
    isbn10: [],
    isbn13: isbn13 === "" ? [] : [isbn13],
    source: "open_library",
    sourceUrl: `https://openlibrary.org/books/${editionId}`,
    ...overrides,
  };
}

describe("dedupeWorks", () => {
  test("dedupes by ISBN-13 and nests editions under one work", () => {
    const records = [
      makeDraft({
        title: "Book One",
        authors: ["Author One"],
        isbn13: ["9780131103627"],
        editions: [makeEdition("OL1M", "9780131103627")],
      }),
      makeDraft({
        title: "Book One (Second Printing)",
        authors: ["Author One"],
        isbn13: ["9780131103627", "9780306406157"],
        isbn10: ["0131103628", "0306406152"],
        editions: [
          makeEdition("OL2M", "9780306406157", {
            isbn10: ["0306406152"],
          }),
        ],
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(1);
    expect(result.works[0]).toMatchObject({
      title: "Book One",
      authors: ["Author One"],
      isbn13: ["9780131103627", "9780306406157"],
      isbn10: ["0131103628", "0306406152"],
    });
    expect(result.works[0]?.editions.map((edition) => edition.editionId)).toEqual([
      "OL1M",
      "OL2M",
    ]);
    expect(result.stats).toEqual({
      inputRecords: 2,
      outputWorks: 1,
      mergedRecords: 1,
      matchesByLevel: {
        isbn13: 1,
        isbn10: 0,
        open_library_work_id: 0,
        title_author: 0,
      },
      conflictsRejected: 0,
    });
    expect(result.decisions).toEqual([
      {
        recordIndex: 0,
        level: "new",
        merged: false,
        conflictRejected: false,
        conflictReasons: [],
      },
      {
        recordIndex: 1,
        level: "isbn13",
        merged: true,
        conflictRejected: false,
        conflictReasons: [],
      },
    ]);
  });

  test("dedupes by ISBN-10 when no ISBN-13 match exists", () => {
    const records = [
      makeDraft({
        title: "ISBN-10 Work",
        authors: ["Author One"],
        isbn10: ["0131103628"],
      }),
      makeDraft({
        title: "ISBN-10 Work Reprint",
        authors: ["Author One"],
        isbn10: ["0131103628"],
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(1);
    expect(result.works[0]?.isbn10).toEqual(["0131103628"]);
    expect(result.decisions[1]?.level).toBe("isbn10");
    expect(result.stats.matchesByLevel.isbn10).toBe(1);
  });

  test("dedupes by Open Library work ID and uses the OL-prefixed ID", () => {
    const records = [
      makeDraft({
        title: "Original Title",
        authors: ["Author One"],
        isbn13: ["9780131103627"],
        editions: [makeEdition("OL1M", "9780131103627")],
        identifiers: { openLibraryWorkId: "OL777W" },
      }),
      makeDraft({
        title: "Reprint Title",
        authors: ["Author One"],
        isbn13: ["9780306406157"],
        editions: [makeEdition("OL2M", "9780306406157")],
        identifiers: { openLibraryWorkId: "OL777W" },
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(1);
    expect(result.works[0]?.id).toBe("ol-OL777W");
    expect(result.works[0]?.editions.map((edition) => edition.editionId)).toEqual([
      "OL1M",
      "OL2M",
    ]);
    expect(result.decisions[1]?.level).toBe("open_library_work_id");
    expect(result.stats.matchesByLevel.open_library_work_id).toBe(1);
  });

  test("dedupes by normalized title plus first author and keeps a stable fallback ID", () => {
    const records = [
      makeDraft({
        title: "The Hobbit: Or There and Back Again!",
        authors: ["J.R.R. Tolkien", "Additional Author"],
      }),
      makeDraft({
        title: "the hobbit or there and back again",
        authors: ["j r r tolkien"],
      }),
    ];

    const first = dedupeWorks(records);
    const second = dedupeWorks(records);

    expect(first.works).toHaveLength(1);
    expect(first.works[0]?.id).toBe(
      createFallbackWorkId(
        "The Hobbit: Or There and Back Again!",
        "J.R.R. Tolkien"
      )
    );
    expect(first.works[0]?.id).toBe(second.works[0]?.id);
    expect(first.decisions[1]?.level).toBe("title_author");
    expect(first.stats.matchesByLevel.title_author).toBe(1);
  });

  test("keeps same-title records with different first authors separate", () => {
    const records = [
      makeDraft({
        title: "A Shared Title",
        authors: ["Author Alpha"],
      }),
      makeDraft({
        title: "a shared title!",
        authors: ["Author Beta"],
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(2);
    expect(result.works[0]?.id).not.toBe(result.works[1]?.id);
    expect(result.decisions.map((decision) => decision.level)).toEqual([
      "new",
      "new",
    ]);
  });

  test("groups editions from linked records and deduplicates repeated edition IDs", () => {
    const records = [
      makeDraft({
        title: "Linked Work",
        authors: ["Author One"],
        isbn13: ["9780131103627"],
        editions: [
          makeEdition("OL1M", "9780131103627"),
          makeEdition("OL2M", "9780306406157"),
        ],
      }),
      makeDraft({
        title: "Linked Work",
        authors: ["Author One"],
        isbn13: ["9780306406157", "9780804429573"],
        editions: [
          makeEdition("OL2M", "9780306406157"),
          makeEdition("OL3M", "9780804429573"),
        ],
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(1);
    expect(result.works[0]?.editions.map((edition) => edition.editionId)).toEqual([
      "OL1M",
      "OL2M",
      "OL3M",
    ]);
    expect(result.works[0]?.categories).toEqual(["fiction"]);
    expect(result.works[0]?.provenance).toEqual([]);
  });

  test("produces schema-compatible Works once timestamps are added", () => {
    const result = dedupeWorks([
      makeDraft({
        title: "Schema Work",
        authors: ["Author One"],
        identifiers: { openLibraryWorkId: "OL999W" },
      }),
    ]);
    const work = WorkSchema.parse({
      ...result.works[0]!,
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    });

    expect(work.id).toBe("ol-OL999W");
    expect(work.title).toBe("Schema Work");
  });

  test("rejects merging ISBN-matching records with conflicting authors", () => {
    const records = [
      makeDraft({
        title: "Conflicting Book Alpha",
        authors: ["Author Alpha"],
        isbn13: ["9780131103627"],
        editions: [makeEdition("OL1M", "9780131103627")],
      }),
      makeDraft({
        title: "Conflicting Book Beta",
        authors: ["Author Beta"],
        isbn13: ["9780131103627"],
        editions: [makeEdition("OL2M", "9780131103627")],
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(2);
    expect(result.works.map((work) => work.editions.map((edition) => edition.editionId))).toEqual([
      ["OL1M"],
      ["OL2M"],
    ]);
    expect(result.decisions[1]).toEqual({
      recordIndex: 1,
      level: "new",
      merged: false,
      conflictRejected: true,
      conflictReasons: ["conflicting_authors"],
    });
    expect(result.stats).toEqual({
      inputRecords: 2,
      outputWorks: 2,
      mergedRecords: 0,
      matchesByLevel: {
        isbn13: 0,
        isbn10: 0,
        open_library_work_id: 0,
        title_author: 0,
      },
      conflictsRejected: 1,
    });
  });

  test("rejects merging title/author matches when Open Library identifiers conflict", () => {
    const records = [
      makeDraft({
        title: "Same Title",
        authors: ["Same Author"],
        identifiers: { openLibraryWorkId: "OL1W" },
      }),
      makeDraft({
        title: "Same Title",
        authors: ["Same Author"],
        identifiers: { openLibraryWorkId: "OL2W" },
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(2);
    expect(result.works.map((work) => work.id)).toEqual([
      "ol-OL1W",
      "ol-OL2W",
    ]);
    expect(result.decisions[1]).toEqual({
      recordIndex: 1,
      level: "new",
      merged: false,
      conflictRejected: true,
      conflictReasons: ["conflicting_identifiers"],
    });
    expect(result.stats.conflictsRejected).toBe(1);
  });

  test("fixture dedupe pass merges linked clusters and reports counts and grouping", () => {
    const records = [
      makeDraft({
        title: "Linked A",
        authors: ["Author One"],
        isbn13: ["9780131103627"],
        editions: [makeEdition("OL1M", "9780131103627")],
      }),
      makeDraft({
        title: "Linked B",
        authors: ["Author One"],
        isbn13: ["9780306406157"],
        editions: [makeEdition("OL2M", "9780306406157")],
      }),
      makeDraft({
        title: "Linked C",
        authors: ["Author One"],
        isbn13: ["9780131103627", "9780306406157"],
        editions: [makeEdition("OL1M", "9780131103627")],
      }),
    ];

    const result = dedupeWorks(records);

    expect(result.works).toHaveLength(1);
    expect(result.works[0]?.isbn13).toEqual([
      "9780131103627",
      "9780306406157",
    ]);
    expect(result.works[0]?.editions.map((edition) => edition.editionId)).toEqual([
      "OL1M",
      "OL2M",
    ]);
    expect(result.decisions.map((decision) => decision.level)).toEqual([
      "new",
      "new",
      "isbn13",
    ]);
    expect(result.stats).toMatchObject({
      inputRecords: 3,
      outputWorks: 1,
      mergedRecords: 2,
      conflictsRejected: 0,
    });
  });
});
