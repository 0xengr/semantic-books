import { describe, expect, test } from "bun:test";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CachedHttpClient, HttpError, type FetchLike } from "./http-cache";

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
