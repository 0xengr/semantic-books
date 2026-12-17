import { describe, expect, test } from "bun:test";
import { WorkSchema } from "@semantic-books/schemas";
import {
  ELIGIBILITY_FAILURE_REASONS,
  checkEligibility,
  isEligible,
} from "./eligibility";
import type { GoogleBooksVolume } from "./google-books";
import {
  GOOGLE_BOOKS_ATTRIBUTION,
  GOOGLE_BOOKS_LICENSE,
  OPEN_LIBRARY_ATTRIBUTION,
  OPEN_LIBRARY_LICENSE,
} from "./licensing";
import {
  cleanDescription,
  deriveKeywords,
  isbn10To13,
  isbn13To10,
  normalizeGoogleBooksVolume,
  normalizeIsbn,
  normalizeIsbnList,
  normalizeOpenLibraryRecord,
  normalizeSubjects,
} from "./normalize";
import type {
  OpenLibraryEdition,
  OpenLibrarySearchDoc,
  OpenLibraryWork,
} from "./open-library";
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

describe("normalizeOpenLibraryRecord", () => {
  test("normalizes Open Library search, work detail, and editions into a Work draft", () => {
    const search: OpenLibrarySearchDoc = {
      key: "/works/OL123W",
      title: "  The   Search Title ",
      subtitle: " Search Subtitle ",
      author_name: [" Ada  Lovelace ", "ada lovelace", "", "Grace Hopper"],
      first_publish_year: 1843,
      publisher: ["  Analytical   Press ", "Second Press"],
      isbn: ["0-13-110362-8"],
      cover_i: 111,
      edition_count: 2,
      edition_key: ["OL456M", "OL789M"],
      language: ["eng"],
      subject: ["Computer Science", "Biography", "Science"],
      publish_year: [1843, 1850],
      ratings_average: 4.25,
      ratings_count: 120,
    };
    const work: OpenLibraryWork = {
      key: "/works/OL123W",
      title: "The Example Book",
      subtitle: "A Subtitle",
      description: {
        type: "text",
        value:
          "<p>An <b>example</b>&nbsp;description.</p><script>drop()</script>",
      },
      subjects: ["Science", "Philosophy"],
      covers: [999],
      authors: [{ author: { key: "/authors/OL1A" } }],
      first_publish_date: "1843",
    };
    const editions: OpenLibraryEdition[] = [
      {
        key: "/books/OL456M",
        title: "  Example   Edition ",
        publishers: [" Print House "],
        publish_date: "1843",
        publish_year: 1843,
        isbn_10: ["0-13-110362-8"],
        isbn_13: ["9780131103627"],
        covers: [888],
        works: [{ key: "/works/OL123W" }],
        languages: [{ key: "/languages/eng" }],
        ocaid: " example01 ",
      },
      {
        key: "/books/OL789M",
        title: "Later Edition",
        publishers: ["Later House"],
        publish_date: "1850",
        isbn_13: ["978-0-306-40615-7"],
        covers: [777],
        languages: [{ key: "/languages/eng" }],
      },
    ];

    const draft = normalizeOpenLibraryRecord({ search, work, editions });

    expect(draft).toMatchObject({
      title: "The Example Book",
      subtitle: "A Subtitle",
      authors: ["Ada Lovelace", "Grace Hopper"],
      description: "An example description.",
      subjects: ["Science", "Philosophy", "Computer Science", "Biography"],
      categories: ["science", "philosophy", "technology"],
      keywords: ["science", "philosophy", "computer science", "biography"],
      publisher: "Analytical Press",
      publishedDate: "1843",
      publishedYear: 1843,
      isbn10: ["0131103628", "0306406152"],
      isbn13: ["9780131103627", "9780306406157"],
      language: "en",
      coverUrl: "https://covers.openlibrary.org/b/id/999-L.jpg",
      rating: 4.25,
      ratingsCount: 120,
      identifiers: {
        openLibraryWorkId: "OL123W",
        internetArchiveId: "example01",
      },
      source: "open_library",
      sourceUrl: "https://openlibrary.org/works/OL123W",
      license: OPEN_LIBRARY_LICENSE,
      attribution: OPEN_LIBRARY_ATTRIBUTION,
    });
    expect(draft.editions).toEqual([
      {
        editionId: "OL456M",
        title: "Example Edition",
        isbn10: ["0131103628"],
        isbn13: ["9780131103627"],
        publisher: "Print House",
        publishedDate: "1843",
        coverUrl: "https://covers.openlibrary.org/b/id/888-L.jpg",
        source: "open_library",
        sourceUrl: "https://openlibrary.org/books/OL456M",
      },
      {
        editionId: "OL789M",
        title: "Later Edition",
        isbn10: ["0306406152"],
        isbn13: ["9780306406157"],
        publisher: "Later House",
        publishedDate: "1850",
        coverUrl: "https://covers.openlibrary.org/b/id/777-L.jpg",
        source: "open_library",
        sourceUrl: "https://openlibrary.org/books/OL789M",
      },
    ]);
    expect(draft.provenance).toHaveLength(1);
    expect(draft.provenance[0]).toMatchObject({
      source: "open_library",
      sourceId: "OL123W",
      sourceUrl: "https://openlibrary.org/works/OL123W",
    });
    expect(draft.provenance[0]?.fields).toEqual(
      expect.arrayContaining([
        "title",
        "authors",
        "description",
        "categories",
        "editions",
        "isbn13",
        "coverUrl",
      ])
    );

    const parsed = WorkSchema.parse({
      ...draft,
      id: "ol-OL123W",
      createdAt: "2026-12-17T00:00:00.000Z",
      updatedAt: "2026-12-17T00:00:00.000Z",
    });
    expect(parsed.title).toBe("The Example Book");
  });

  test("uses the Open Library search description when detail records omit one", () => {
    const draft = normalizeOpenLibraryRecord({
      search: {
        key: "/works/OL555W",
        title: "Search Description Book",
        author_name: ["Search Author"],
        subject: ["Science"],
        description: "<p>Search level &nbsp;description.</p>",
      },
    });

    expect(draft.description).toBe("Search level description.");
    expect(draft.provenance[0]?.fields).toContain("description");
  });

  test("preserves missing fields and leaves optional fields undefined", () => {
    const draft = normalizeOpenLibraryRecord({
      search: { key: "/works/OL999W", title: "Title Only" },
    });

    expect(draft).toMatchObject({
      title: "Title Only",
      authors: [],
      description: "",
      categories: [],
      subjects: [],
      keywords: [],
      isbn10: [],
      isbn13: [],
      language: "en",
      editions: [],
      identifiers: { openLibraryWorkId: "OL999W" },
      source: "open_library",
      sourceUrl: "https://openlibrary.org/works/OL999W",
    });
    expect(draft.subtitle).toBeUndefined();
    expect(draft.publisher).toBeUndefined();
    expect(draft.publishedDate).toBeUndefined();
    expect(draft.publishedYear).toBeUndefined();
    expect(draft.coverUrl).toBeUndefined();
    expect(draft.rating).toBeUndefined();
    expect(draft.ratingsCount).toBeUndefined();
    expect(checkEligibility(draft).failures).toEqual([
      "missing_author",
      "missing_description",
      "missing_category_or_subject",
    ]);

    const missingTitle = normalizeOpenLibraryRecord({
      work: { key: "/works/OL2W", title: "   " },
    });
    expect(checkEligibility(missingTitle).failures).toContain("missing_title");
  });
});

describe("normalizeGoogleBooksVolume", () => {
  test("normalizes Google Books volume metadata and enrichment fields", () => {
    const volume: GoogleBooksVolume = {
      id: "gb-volume-1",
      volumeInfo: {
        title: "  A   Google Book ",
        subtitle: "Sub",
        authors: [" Author One ", "author one", "Author Two"],
        description: "<p>Dirty&nbsp;<b>description</b> &amp; more.</p>",
        categories: ["Science Fiction", "Philosophy"],
        publisher: "  Google   Press ",
        publishedDate: " 2019-03-05 ",
        industryIdentifiers: [
          { type: "ISBN_13", identifier: "978-0-13-110362-7" },
          { type: "ISBN_10", identifier: "0-13-110362-8" },
          { type: "OTHER", identifier: "OCLC:12345" },
        ],
        pageCount: 350,
        language: "en",
        imageLinks: {
          thumbnail: "http://books.google.com/books/content?id=abc",
          large: "http://books.google.com/books/content?id=abc&zoom=1",
        },
        averageRating: 4.5,
        ratingsCount: 42,
        infoLink: "https://books.google.com/books?id=abc",
        canonicalVolumeLink:
          "https://books.google.com/books/about/Example.html?id=abc",
      },
    };

    const draft = normalizeGoogleBooksVolume(volume);

    expect(draft).toMatchObject({
      title: "A Google Book",
      subtitle: "Sub",
      authors: ["Author One", "Author Two"],
      description: "Dirty description & more.",
      categories: ["fiction", "philosophy"],
      subjects: ["Science Fiction", "Philosophy"],
      keywords: ["science fiction", "philosophy"],
      publisher: "Google Press",
      publishedDate: "2019-03-05",
      publishedYear: 2019,
      isbn10: ["0131103628"],
      isbn13: ["9780131103627"],
      language: "en",
      coverUrl: "https://books.google.com/books/content?id=abc&zoom=1",
      rating: 4.5,
      ratingsCount: 42,
      editions: [],
      identifiers: { googleBooksId: "gb-volume-1" },
      source: "google_books",
      sourceUrl: "https://books.google.com/books/about/Example.html?id=abc",
      license: GOOGLE_BOOKS_LICENSE,
      attribution: GOOGLE_BOOKS_ATTRIBUTION,
    });
    expect(draft.provenance).toHaveLength(1);
    expect(draft.provenance[0]).toMatchObject({
      source: "google_books",
      sourceId: "gb-volume-1",
      sourceUrl: "https://books.google.com/books/about/Example.html?id=abc",
    });
    expect(draft.provenance[0]?.fields).toEqual(
      expect.arrayContaining([
        "title",
        "authors",
        "description",
        "categories",
        "rating",
        "ratingsCount",
      ])
    );
  });

  test("drops invalid optional values and leaves missing fields for eligibility", () => {
    const draft = normalizeGoogleBooksVolume({
      id: "vol-min",
      volumeInfo: {
        title: "Minimal",
        averageRating: 8,
        ratingsCount: -3,
      },
    });

    expect(draft).toMatchObject({
      title: "Minimal",
      authors: [],
      description: "",
      categories: [],
      subjects: [],
      keywords: [],
      isbn10: [],
      isbn13: [],
      language: "en",
      editions: [],
      identifiers: { googleBooksId: "vol-min" },
      source: "google_books",
      sourceUrl: "https://books.google.com/books?id=vol-min",
    });
    expect(draft.subtitle).toBeUndefined();
    expect(draft.publisher).toBeUndefined();
    expect(draft.publishedDate).toBeUndefined();
    expect(draft.publishedYear).toBeUndefined();
    expect(draft.coverUrl).toBeUndefined();
    expect(draft.rating).toBeUndefined();
    expect(draft.ratingsCount).toBeUndefined();
    expect(checkEligibility(draft).failures).toEqual([
      "missing_author",
      "missing_description",
      "missing_category_or_subject",
    ]);
  });
});
