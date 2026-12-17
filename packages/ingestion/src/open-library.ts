import {
  CachedHttpClient,
  type CachedHttpClientOptions,
} from "./http-cache";

export const DEFAULT_OPEN_LIBRARY_BASE_URL = "https://openlibrary.org";
export const DEFAULT_COVERS_BASE_URL = "https://covers.openlibrary.org";
const DEFAULT_SEARCH_LIMIT = 20;
const DEFAULT_MIN_INTERVAL_MS = 1_000;

export const DEFAULT_OPEN_LIBRARY_SEARCH_FIELDS = [
  "key",
  "title",
  "subtitle",
  "author_name",
  "author_key",
  "first_publish_year",
  "publisher",
  "isbn",
  "cover_i",
  "cover_edition_key",
  "edition_count",
  "edition_key",
  "language",
  "subject",
  "publish_year",
  "ratings_average",
  "ratings_count",
  "description",
] as const;

export interface OpenLibrarySearchParams {
  q?: string;
  subject?: string;
  fields?: string[];
  limit?: number;
  offset?: number;
  page?: number;
  sort?: string;
  language?: string;
}

export interface OpenLibrarySearchDoc {
  key: string;
  title?: string;
  subtitle?: string;
  author_name?: string[];
  author_key?: string[];
  first_publish_year?: number;
  publisher?: string[];
  isbn?: string[];
  cover_i?: number;
  cover_edition_key?: string;
  edition_count?: number;
  edition_key?: string[];
  language?: string[];
  subject?: string[];
  publish_year?: number[];
  ratings_average?: number;
  ratings_count?: number;
  description?: string | OpenLibraryDescription;
}

export interface OpenLibrarySearchResponse {
  numFound: number;
  start?: number;
  numFoundExact?: boolean;
  docs: OpenLibrarySearchDoc[];
}

export interface OpenLibraryDescription {
  type?: string;
  value: string;
}

export interface OpenLibraryWork {
  key: string;
  title?: string;
  subtitle?: string;
  description?: string | OpenLibraryDescription;
  subjects?: string[];
  subject_places?: string[];
  subject_people?: string[];
  subject_times?: string[];
  covers?: number[];
  authors?: Array<{
    author?: { key?: string };
    type?: { key?: string };
  }>;
  first_publish_date?: string;
  created?: { value?: string };
  last_modified?: { value?: string };
  links?: Array<{ title?: string; url?: string }>;
}

export interface OpenLibraryEdition {
  key: string;
  title?: string;
  subtitle?: string;
  description?: string | OpenLibraryDescription;
  authors?: Array<{ key?: string; name?: string }>;
  publishers?: string[];
  publish_date?: string;
  publish_places?: string[];
  publish_year?: number;
  number_of_pages?: number;
  isbn_10?: string[];
  isbn_13?: string[];
  covers?: number[];
  works?: Array<{ key?: string }>;
  subjects?: string[];
  languages?: Array<{ key?: string }>;
  ocaid?: string;
  source_records?: string[];
}

export interface OpenLibraryEditionsParams {
  limit?: number;
  offset?: number;
}

export interface OpenLibraryEditionsResponse {
  size?: number;
  links?: unknown;
  entries?: OpenLibraryEdition[];
}

export interface OpenLibraryCoverInput {
  coverId?: number;
  isbn?: string;
}

export interface OpenLibraryCoverUrls {
  small: string;
  medium: string;
  large: string;
}

export interface OpenLibraryCoverMetadata {
  coverId?: number;
  isbn?: string;
  urls: OpenLibraryCoverUrls;
}

export interface OpenLibraryClientOptions extends CachedHttpClientOptions {
  http?: CachedHttpClient;
  baseUrl?: string;
  coversBaseUrl?: string;
}

export class OpenLibraryClient {
  private readonly http: CachedHttpClient;
  private readonly baseUrl: string;
  private readonly coversBaseUrl: string;

  constructor(options: OpenLibraryClientOptions = {}) {
    const { http, baseUrl, coversBaseUrl, minIntervalMs, ...httpOptions } =
      options;
    this.http =
      http ??
      new CachedHttpClient({
        ...httpOptions,
        minIntervalMs: minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS,
      });
    this.baseUrl = (
      baseUrl ?? DEFAULT_OPEN_LIBRARY_BASE_URL
    ).replace(/\/+$/, "");
    this.coversBaseUrl = (
      coversBaseUrl ?? DEFAULT_COVERS_BASE_URL
    ).replace(/\/+$/, "");
  }

  async searchWorks(
    params: OpenLibrarySearchParams = {}
  ): Promise<OpenLibrarySearchResponse> {
    const q = params.q?.trim();
    const subject = params.subject?.trim();
    if (!q && !subject) {
      throw new Error("Open Library search requires q or subject");
    }

    const url = new URL("/search.json", `${this.baseUrl}/`);
    if (q) {
      url.searchParams.set("q", q);
    }
    if (subject) {
      url.searchParams.set("subject", subject);
    }

    const fields = params.fields ?? [...DEFAULT_OPEN_LIBRARY_SEARCH_FIELDS];
    if (fields.length === 0) {
      throw new Error("Open Library search fields must not be empty");
    }
    url.searchParams.set("fields", fields.join(","));

    const limit = params.limit ?? DEFAULT_SEARCH_LIMIT;
    assertIntegerAtLeast("limit", limit, 1);
    url.searchParams.set("limit", String(limit));

    if (params.offset !== undefined) {
      assertIntegerAtLeast("offset", params.offset, 0);
      url.searchParams.set("offset", String(params.offset));
    }
    if (params.page !== undefined) {
      assertIntegerAtLeast("page", params.page, 1);
      url.searchParams.set("page", String(params.page));
    }
    if (params.sort?.trim()) {
      url.searchParams.set("sort", params.sort.trim());
    }
    if (params.language?.trim()) {
      url.searchParams.set("language", params.language.trim());
    }

    return this.http.getJson<OpenLibrarySearchResponse>(
      "open_library",
      url.toString()
    );
  }

  async searchBySubject(
    subject: string,
    options: Omit<OpenLibrarySearchParams, "q" | "subject"> = {}
  ): Promise<OpenLibrarySearchResponse> {
    return this.searchWorks({ ...options, subject });
  }

  async getWork(workId: string): Promise<OpenLibraryWork> {
    const id = normalizeOpenLibraryId(workId, "work");
    const url = new URL(`/works/${id}.json`, `${this.baseUrl}/`);
    return this.http.getJson<OpenLibraryWork>(
      "open_library",
      url.toString()
    );
  }

  async getEdition(editionId: string): Promise<OpenLibraryEdition> {
    const id = normalizeOpenLibraryId(editionId, "edition");
    const url = new URL(`/books/${id}.json`, `${this.baseUrl}/`);
    return this.http.getJson<OpenLibraryEdition>(
      "open_library",
      url.toString()
    );
  }

  async getWorkEditions(
    workId: string,
    params: OpenLibraryEditionsParams = {}
  ): Promise<OpenLibraryEditionsResponse> {
    const id = normalizeOpenLibraryId(workId, "work");
    const url = new URL(`/works/${id}/editions.json`, `${this.baseUrl}/`);
    if (params.limit !== undefined) {
      assertIntegerAtLeast("limit", params.limit, 1);
      url.searchParams.set("limit", String(params.limit));
    }
    if (params.offset !== undefined) {
      assertIntegerAtLeast("offset", params.offset, 0);
      url.searchParams.set("offset", String(params.offset));
    }
    return this.http.getJson<OpenLibraryEditionsResponse>(
      "open_library",
      url.toString()
    );
  }

  getCoverMetadata(input: OpenLibraryCoverInput): OpenLibraryCoverMetadata {
    if (input.coverId !== undefined) {
      assertIntegerAtLeast("coverId", input.coverId, 1);
      return {
        coverId: input.coverId,
        urls: buildCoverUrls(
          `${this.coversBaseUrl}/b/id/${input.coverId}`
        ),
      };
    }

    const isbn = input.isbn?.replace(/[\s-]/g, "");
    if (!isbn) {
      throw new Error(
        "Open Library cover metadata requires a coverId or isbn"
      );
    }
    return {
      isbn,
      urls: buildCoverUrls(`${this.coversBaseUrl}/b/isbn/${isbn}`),
    };
  }
}

function buildCoverUrls(base: string): OpenLibraryCoverUrls {
  return {
    small: `${base}-S.jpg`,
    medium: `${base}-M.jpg`,
    large: `${base}-L.jpg`,
  };
}

function normalizeOpenLibraryId(
  input: string,
  kind: "work" | "edition"
): string {
  const expectedType = kind === "work" ? "W" : "M";
  const collection = kind === "work" ? "works" : "books";
  let value = input.trim();
  if (/^https?:\/\//i.test(value)) {
    value = new URL(value).pathname;
  }
  value = value.replace(/\.json$/i, "");
  value = value.replace(new RegExp(`^/?${collection}/`), "");
  if (!new RegExp(`^OL\\d+${expectedType}$`).test(value)) {
    throw new Error(`Invalid Open Library ${kind} ID: ${input}`);
  }
  return value;
}

function assertIntegerAtLeast(
  name: string,
  value: number,
  minimum: number
): void {
  if (!Number.isInteger(value) || value < minimum) {
    throw new Error(
      `Open Library ${name} must be an integer >= ${minimum}`
    );
  }
}
