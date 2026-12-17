import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CachedHttpClient, HttpError, type FetchLike } from "./http-cache";
import {
  DEFAULT_GOOGLE_BOOKS_FIELDS,
  GoogleBooksClient,
} from "./google-books";
import {
  DEFAULT_OPEN_LIBRARY_SEARCH_FIELDS,
  OpenLibraryClient,
} from "./open-library";

async function createTempCacheDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), "semantic-books-cache-"));
}

function jsonResponse(body: unknown, init?: ResponseInit): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    ...init,
    headers: {
      "content-type": "application/json",
      ...init?.headers,
    },
  });
}

describe("CachedHttpClient", () => {
  test("caches raw JSON responses under the source directory and reuses them", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const requestedUrls: string[] = [];
      const fetchImpl: FetchLike = async (input) => {
        requestedUrls.push(input);
        return jsonResponse({ numFound: 1, docs: [{ key: "/works/OL1W" }] });
      };
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });
      const url = "https://openlibrary.org/search.json?q=testing";

      const first = await client.getJson("open_library", url);
      const second = await client.getJson("open_library", url);

      expect(second).toEqual(first);
      expect(requestedUrls).toHaveLength(1);

      const sourceDir = join(cacheDir, "open_library");
      const files = await readdir(sourceDir);
      expect(files).toHaveLength(1);
      const cached = JSON.parse(
        await readFile(join(sourceDir, files[0]!), "utf8")
      ) as { url: string; body: unknown; fetchedAt: string };
      expect(cached.url).toBe(url);
      expect(cached.body).toEqual(first);
      expect(Number.isNaN(Date.parse(cached.fetchedAt))).toBe(false);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("sends a clear User-Agent and JSON Accept header", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let seenHeaders: Headers | undefined;
      const fetchImpl: FetchLike = async (_input, init) => {
        seenHeaders = new Headers(init?.headers);
        return jsonResponse({ ok: true });
      };
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      await client.getJson("open_library", "https://example.test/data.json");

      expect(seenHeaders?.get("user-agent")).toContain("semantic-books");
      expect(seenHeaders?.get("accept")).toContain("application/json");
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("retries retryable statuses with exponential backoff", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let calls = 0;
      const delays: number[] = [];
      const fetchImpl: FetchLike = async () => {
        calls += 1;
        if (calls < 3) {
          return new Response("service unavailable", { status: 503 });
        }
        return jsonResponse({ ok: true });
      };
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
        retries: 2,
        baseBackoffMs: 10,
        maxBackoffMs: 100,
        sleep: async (ms) => {
          delays.push(ms);
        },
      });

      const data = await client.getJson<{ ok: boolean }>(
        "test",
        "https://example.test/flaky"
      );

      expect(data).toEqual({ ok: true });
      expect(calls).toBe(3);
      expect(delays).toEqual([10, 20]);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("honors Retry-After on 429 responses", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let calls = 0;
      const delays: number[] = [];
      const fetchImpl: FetchLike = async () => {
        calls += 1;
        if (calls === 1) {
          return new Response("rate limited", {
            status: 429,
            headers: { "retry-after": "2" },
          });
        }
        return jsonResponse({ ok: true });
      };
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
        retries: 1,
        baseBackoffMs: 10,
        maxBackoffMs: 100,
        sleep: async (ms) => {
          delays.push(ms);
        },
      });

      await client.getJson("test", "https://example.test/limited");

      expect(calls).toBe(2);
      expect(delays).toEqual([2000]);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("does not retry non-retryable statuses and surfaces HttpError details", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let calls = 0;
      const fetchImpl: FetchLike = async () => {
        calls += 1;
        return new Response("missing", { status: 404 });
      };
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
        retries: 3,
      });

      const error = await client
        .getJson("open_library", "https://example.test/missing.json")
        .then(
          () => undefined,
          (caught: unknown) => caught
        );

      expect(calls).toBe(1);
      expect(error).toBeInstanceOf(HttpError);
      expect(error).toMatchObject({
        name: "HttpError",
        source: "open_library",
        status: 404,
        retryable: false,
      });
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("rejects HTML responses instead of parsing or scraping them", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const fetchImpl: FetchLike = async () =>
        new Response("<html><body>not an API response</body></html>", {
          status: 200,
          headers: { "content-type": "text/html" },
        });
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      await expect(
        client.getJson("google_books", "https://example.test/volumes")
      ).rejects.toThrow(/HTML/i);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("rate limits requests to the configured minimum interval", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let clock = 0;
      const delays: number[] = [];
      const fetchImpl: FetchLike = async () => jsonResponse({ ok: true });
      const client = new CachedHttpClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 100,
        now: () => clock,
        sleep: async (ms) => {
          delays.push(ms);
          clock += ms;
        },
      });

      await client.getJson("test", "https://example.test/one");
      await client.getJson("test", "https://example.test/two");

      expect(delays).toEqual([100]);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});

describe("OpenLibraryClient", () => {
  test("searches by subject through the documented Search API and reuses cached responses", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const requestedUrls: URL[] = [];
      const fetchImpl: FetchLike = async (input) => {
        requestedUrls.push(new URL(input));
        return jsonResponse({
          numFound: 2,
          start: 0,
          docs: [{ key: "/works/OL1W", title: "A Science Book" }],
        });
      };
      const client = new OpenLibraryClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      const first = await client.searchBySubject("Science", {
        limit: 5,
        fields: ["key", "title", "subject"],
      });
      const second = await client.searchBySubject("Science", {
        limit: 5,
        fields: ["key", "title", "subject"],
      });

      expect(second).toEqual(first);
      expect(requestedUrls).toHaveLength(1);
      const url = requestedUrls[0]!;
      expect(url.origin).toBe("https://openlibrary.org");
      expect(url.pathname).toBe("/search.json");
      expect(url.searchParams.get("subject")).toBe("Science");
      expect(url.searchParams.get("limit")).toBe("5");
      expect(url.searchParams.get("fields")).toBe("key,title,subject");
      expect(first.docs[0]?.key).toBe("/works/OL1W");
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("sends query text and the default field selection to the Search API", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let requestedUrl: URL | undefined;
      const fetchImpl: FetchLike = async (input) => {
        requestedUrl = new URL(input);
        return jsonResponse({ numFound: 0, start: 0, docs: [] });
      };
      const client = new OpenLibraryClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      await client.searchWorks({ q: "dune", limit: 1 });

      expect(requestedUrl?.searchParams.get("q")).toBe("dune");
      expect(requestedUrl?.searchParams.get("limit")).toBe("1");
      expect(requestedUrl?.searchParams.get("fields")).toBe(
        DEFAULT_OPEN_LIBRARY_SEARCH_FIELDS.join(",")
      );
      const fields = requestedUrl?.searchParams.get("fields")?.split(",") ?? [];
      expect(fields).toContain("author_name");
      expect(fields).toContain("subject");
      expect(fields).toContain("cover_i");
      expect(fields).toContain("description");
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("fetches work detail, edition detail, and work editions from documented JSON endpoints", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const requestedPaths: string[] = [];
      const fetchImpl: FetchLike = async (input) => {
        const url = new URL(input);
        requestedPaths.push(`${url.pathname}${url.search}`);
        if (url.pathname === "/works/OL123W.json") {
          return jsonResponse({
            key: "/works/OL123W",
            title: "Work Title",
            covers: [101],
            subjects: ["Science"],
          });
        }
        if (url.pathname === "/books/OL456M.json") {
          return jsonResponse({
            key: "/books/OL456M",
            title: "Edition Title",
            isbn_13: ["9780000000002"],
            works: [{ key: "/works/OL123W" }],
          });
        }
        if (url.pathname === "/works/OL123W/editions.json") {
          return jsonResponse({ size: 1, entries: [{ key: "/books/OL456M" }] });
        }
        return new Response("not found", { status: 404 });
      };
      const client = new OpenLibraryClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      const work = await client.getWork("/works/OL123W");
      const cachedWork = await client.getWork("OL123W");
      const edition = await client.getEdition("OL456M");
      const editions = await client.getWorkEditions("OL123W", { limit: 10 });

      expect(cachedWork).toEqual(work);
      expect(work.title).toBe("Work Title");
      expect(edition.title).toBe("Edition Title");
      expect(editions.entries?.[0]?.key).toBe("/books/OL456M");
      expect(requestedPaths).toEqual([
        "/works/OL123W.json",
        "/books/OL456M.json",
        "/works/OL123W/editions.json?limit=10",
      ]);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("returns cover metadata URLs from the documented Covers API without network calls", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let fetchCalls = 0;
      const fetchImpl: FetchLike = async () => {
        fetchCalls += 1;
        throw new Error("cover metadata should not need network access");
      };
      const client = new OpenLibraryClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      expect(client.getCoverMetadata({ coverId: 240727 })).toEqual({
        coverId: 240727,
        urls: {
          small: "https://covers.openlibrary.org/b/id/240727-S.jpg",
          medium: "https://covers.openlibrary.org/b/id/240727-M.jpg",
          large: "https://covers.openlibrary.org/b/id/240727-L.jpg",
        },
      });
      expect(
        client.getCoverMetadata({ isbn: "978-0-13-110362-7" })
      ).toEqual({
        isbn: "9780131103627",
        urls: {
          small: "https://covers.openlibrary.org/b/isbn/9780131103627-S.jpg",
          medium: "https://covers.openlibrary.org/b/isbn/9780131103627-M.jpg",
          large: "https://covers.openlibrary.org/b/isbn/9780131103627-L.jpg",
        },
      });
      expect(fetchCalls).toBe(0);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});

describe("GoogleBooksClient", () => {
  test("looks up a volume by normalized ISBN with field selection", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const requestedUrls: URL[] = [];
      const fields =
        "totalItems,items(id,volumeInfo(title,description,categories,publisher,averageRating,ratingsCount))";
      const fetchImpl: FetchLike = async (input) => {
        requestedUrls.push(new URL(input));
        return jsonResponse({
          totalItems: 1,
          items: [
            {
              id: "volume-1",
              volumeInfo: {
                title: "A Book",
                description: "A description",
                categories: ["Science"],
                averageRating: 4.5,
                ratingsCount: 12,
              },
            },
          ],
        });
      };
      const client = new GoogleBooksClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      const response = await client.lookupByIsbn("978-0-13-110362-7", {
        fields,
        maxResults: 3,
      });

      expect(response.items?.[0]?.id).toBe("volume-1");
      expect(requestedUrls).toHaveLength(1);
      const url = requestedUrls[0]!;
      expect(url.origin).toBe("https://www.googleapis.com");
      expect(url.pathname).toBe("/books/v1/volumes");
      expect(url.searchParams.get("q")).toBe("isbn:9780131103627");
      expect(url.searchParams.get("fields")).toBe(fields);
      expect(url.searchParams.get("maxResults")).toBe("3");
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("looks up a volume by title and author with default field selection and caches it", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const requestedUrls: URL[] = [];
      const fetchImpl: FetchLike = async (input) => {
        requestedUrls.push(new URL(input));
        return jsonResponse({ totalItems: 0, items: [] });
      };
      const client = new GoogleBooksClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      await client.lookupByTitleAuthor("The Pragmatic Programmer", "Andrew Hunt");
      await client.lookupByTitleAuthor("The Pragmatic Programmer", "Andrew Hunt");

      expect(requestedUrls).toHaveLength(1);
      const url = requestedUrls[0]!;
      expect(url.searchParams.get("q")).toBe(
        'intitle:"The Pragmatic Programmer" inauthor:"Andrew Hunt"'
      );
      expect(url.searchParams.get("fields")).toBe(DEFAULT_GOOGLE_BOOKS_FIELDS);
      expect(url.searchParams.get("maxResults")).toBe("5");
      const fields = url.searchParams.get("fields") ?? "";
      expect(fields).toContain("volumeInfo(");
      expect(fields).toContain("description");
      expect(fields).toContain("categories");
      expect(fields).toContain("averageRating");
      expect(fields).toContain("ratingsCount");
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });

  test("rejects blank lookup inputs before making a request", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      let fetchCalls = 0;
      const fetchImpl: FetchLike = async () => {
        fetchCalls += 1;
        return jsonResponse({ totalItems: 0, items: [] });
      };
      const client = new GoogleBooksClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      await expect(client.lookupByIsbn("  ")).rejects.toThrow(/ISBN/i);
      await expect(
        client.lookupByTitleAuthor("", "Andrew Hunt")
      ).rejects.toThrow(/title/i);
      await expect(client.lookupByTitleAuthor("A Title", " ")).rejects.toThrow(
        /author/i
      );
      expect(fetchCalls).toBe(0);
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});

describe("Source client API boundaries", () => {
  test("only requests documented JSON API endpoints and never HTML pages", async () => {
    const cacheDir = await createTempCacheDir();
    try {
      const requestedUrls: URL[] = [];
      const fetchImpl: FetchLike = async (input) => {
        const url = new URL(input);
        requestedUrls.push(url);
        if (url.hostname === "www.googleapis.com") {
          return jsonResponse({ totalItems: 0, items: [] });
        }
        if (url.pathname === "/search.json") {
          return jsonResponse({ numFound: 0, start: 0, docs: [] });
        }
        if (url.pathname.endsWith("/editions.json")) {
          return jsonResponse({ size: 0, entries: [] });
        }
        if (/^\/books\/OL\d+M\.json$/.test(url.pathname)) {
          return jsonResponse({ key: "/books/OL1M" });
        }
        if (/^\/works\/OL\d+W\.json$/.test(url.pathname)) {
          return jsonResponse({ key: "/works/OL1W" });
        }
        throw new Error(`Unexpected endpoint: ${url.toString()}`);
      };
      const openLibrary = new OpenLibraryClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });
      const googleBooks = new GoogleBooksClient({
        cacheDir,
        fetchImpl,
        minIntervalMs: 0,
      });

      await openLibrary.searchWorks({ subject: "Fantasy" });
      await openLibrary.searchWorks({ q: "dune" });
      await openLibrary.getWork("OL1W");
      await openLibrary.getEdition("OL1M");
      await openLibrary.getWorkEditions("OL1W");
      openLibrary.getCoverMetadata({ coverId: 42 });
      await googleBooks.lookupByIsbn("9780131103627");
      await googleBooks.lookupByTitleAuthor("Dune", "Frank Herbert");

      expect(requestedUrls.length).toBe(7);
      for (const url of requestedUrls) {
        expect(url.protocol).toBe("https:");
        expect(url.pathname.toLowerCase()).not.toContain(".html");
        const isOpenLibraryApi =
          url.hostname === "openlibrary.org" &&
          (url.pathname === "/search.json" ||
            /^\/works\/OL\d+W\.json$/.test(url.pathname) ||
            /^\/works\/OL\d+W\/editions\.json$/.test(url.pathname) ||
            /^\/books\/OL\d+M\.json$/.test(url.pathname));
        const isGoogleBooksApi =
          url.hostname === "www.googleapis.com" &&
          url.pathname === "/books/v1/volumes";
        expect(isOpenLibraryApi || isGoogleBooksApi).toBe(true);
      }
    } finally {
      await rm(cacheDir, { recursive: true, force: true });
    }
  });
});
