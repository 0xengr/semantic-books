import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

export const DEFAULT_USER_AGENT =
  "semantic-books/0.1 (book discovery ingestion)";

const DEFAULT_CACHE_DIR = resolve(".cache", "raw");
const DEFAULT_RETRIES = 3;
const DEFAULT_BASE_BACKOFF_MS = 250;
const DEFAULT_MAX_BACKOFF_MS = 5_000;
const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

export interface HttpErrorOptions {
  source: string;
  url: string;
  status?: number;
  retryable: boolean;
}

export class HttpError extends Error {
  readonly source: string;
  readonly url: string;
  readonly status: number | undefined;
  readonly retryable: boolean;

  constructor(message: string, options: HttpErrorOptions) {
    super(message);
    this.name = "HttpError";
    this.source = options.source;
    this.url = options.url;
    this.status = options.status;
    this.retryable = options.retryable;
  }
}

export interface RateLimiterOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

export class RateLimiter {
  private readonly minIntervalMs: number;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private tail: Promise<void> = Promise.resolve();
  private nextStartAt = 0;

  constructor(
    minIntervalMs: number,
    options: RateLimiterOptions = {}
  ) {
    this.minIntervalMs = Math.max(0, minIntervalMs);
    this.now = options.now ?? (() => Date.now());
    this.sleep =
      options.sleep ??
      ((ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)));
  }

  async acquire(): Promise<void> {
    if (this.minIntervalMs <= 0) {
      return;
    }

    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>((resolveTail) => {
      release = resolveTail;
    });

    await previous;
    try {
      const waitMs = this.nextStartAt - this.now();
      if (waitMs > 0) {
        await this.sleep(waitMs);
      }
      this.nextStartAt = this.now() + this.minIntervalMs;
    } finally {
      release();
    }
  }
}

export type FetchLike = (
  input: string,
  init?: RequestInit
) => Promise<Response>;

export interface CachedHttpClientOptions {
  fetchImpl?: FetchLike;
  cacheDir?: string;
  userAgent?: string;
  retries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  minIntervalMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

interface CacheEntry<T> {
  source: string;
  url: string;
  fetchedAt: string;
  status: number;
  body: T;
}

type AttemptOutcome<T> =
  | { ok: true; data: T }
  | { ok: false; error: HttpError; retryAfterMs?: number };

export class CachedHttpClient {
  private readonly fetchImpl: FetchLike;
  private readonly cacheDir: string;
  private readonly userAgent: string;
  private readonly retries: number;
  private readonly baseBackoffMs: number;
  private readonly maxBackoffMs: number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly rateLimiter: RateLimiter;

  constructor(options: CachedHttpClientOptions = {}) {
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.cacheDir = options.cacheDir ?? DEFAULT_CACHE_DIR;
    this.userAgent = options.userAgent ?? DEFAULT_USER_AGENT;
    this.retries = Math.max(0, options.retries ?? DEFAULT_RETRIES);
    this.baseBackoffMs = Math.max(
      0,
      options.baseBackoffMs ?? DEFAULT_BASE_BACKOFF_MS
    );
    this.maxBackoffMs = Math.max(
      this.baseBackoffMs,
      options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS
    );
    this.sleep =
      options.sleep ??
      ((ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms)));
    this.rateLimiter = new RateLimiter(options.minIntervalMs ?? 0, {
      now: options.now,
      sleep: this.sleep,
    });
  }

  async getJson<T>(source: string, url: string): Promise<T> {
    const cached = await this.readCache<T>(source, url);
    if (cached !== undefined) {
      return cached;
    }

    for (let attempt = 0; attempt <= this.retries; attempt += 1) {
      await this.rateLimiter.acquire();
      const outcome = await this.performRequest<T>(source, url);

      if (outcome.ok) {
        await this.writeCache(source, url, outcome.data);
        return outcome.data;
      }

      if (!outcome.error.retryable || attempt === this.retries) {
        throw outcome.error;
      }

      const backoff = Math.min(
        this.maxBackoffMs,
        this.baseBackoffMs * 2 ** attempt
      );
      await this.sleep(Math.max(backoff, outcome.retryAfterMs ?? 0));
    }

    throw new Error("Retry loop exited without a result");
  }

  private async performRequest<T>(
    source: string,
    url: string
  ): Promise<AttemptOutcome<T>> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        method: "GET",
        headers: {
          Accept: "application/json",
          "User-Agent": this.userAgent,
        },
      });
    } catch (error) {
      return {
        ok: false,
        error: new HttpError(
          `Request to ${url} failed: ${describeError(error)}`,
          { source, url, retryable: true }
        ),
      };
    }

    if (!response.ok) {
      const body = await response.text().catch(() => "");
      const retryAfterMs = parseRetryAfter(
        response.headers.get("retry-after")
      );
      return {
        ok: false,
        retryAfterMs,
        error: new HttpError(
          `Request to ${url} returned HTTP ${response.status}: ${truncate(body)}`,
          {
            source,
            url,
            status: response.status,
            retryable: RETRYABLE_STATUSES.has(response.status),
          }
        ),
      };
    }

    const contentType = response.headers.get("content-type")?.toLowerCase();
    if (contentType?.includes("text/html")) {
      return {
        ok: false,
        error: new HttpError(
          `Refusing HTML response from ${url}; ingestion uses documented JSON APIs only`,
          {
            source,
            url,
            status: response.status,
            retryable: false,
          }
        ),
      };
    }

    const text = await response.text();
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      return {
        ok: false,
        error: new HttpError(
          `Response from ${url} was not valid JSON: ${describeError(error)}`,
          {
            source,
            url,
            status: response.status,
            retryable: false,
          }
        ),
      };
    }

    return { ok: true, data: parsed as T };
  }

  private cacheFilePath(source: string, url: string): string {
    const safeSource = source.replace(/[^a-zA-Z0-9_-]/g, "_");
    const hash = createHash("sha256").update(url).digest("hex");
    return join(this.cacheDir, safeSource, `${hash}.json`);
  }

  private async readCache<T>(source: string, url: string): Promise<T | undefined> {
    const filePath = this.cacheFilePath(source, url);
    let raw: string;
    try {
      raw = await readFile(filePath, "utf8");
    } catch {
      return undefined;
    }

    try {
      const parsed = JSON.parse(raw) as Partial<CacheEntry<T>>;
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        parsed.url !== url ||
        !("body" in parsed)
      ) {
        return undefined;
      }
      return parsed.body as T;
    } catch {
      return undefined;
    }
  }

  private async writeCache<T>(
    source: string,
    url: string,
    body: T
  ): Promise<void> {
    const filePath = this.cacheFilePath(source, url);
    await mkdir(join(this.cacheDir, source.replace(/[^a-zA-Z0-9_-]/g, "_")), {
      recursive: true,
    });
    const entry: CacheEntry<T> = {
      source,
      url,
      fetchedAt: new Date().toISOString(),
      status: 200,
      body,
    };
    await writeFile(filePath, `${JSON.stringify(entry, null, 2)}\n`, "utf8");
  }
}

function parseRetryAfter(value: string | null): number | undefined {
  if (value === null) {
    return undefined;
  }
  const trimmed = value.trim();
  if (trimmed === "") {
    return undefined;
  }
  if (/^\d+$/.test(trimmed)) {
    return Number(trimmed) * 1000;
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isNaN(parsedDate)) {
    return undefined;
  }
  return Math.max(0, parsedDate - Date.now());
}

function truncate(text: string, maxLength = 200): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) {
    return normalized;
  }
  return `${normalized.slice(0, maxLength)}...`;
}

function describeError(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}
