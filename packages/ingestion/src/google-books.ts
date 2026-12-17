import {
  CachedHttpClient,
  type CachedHttpClientOptions,
} from "./http-cache";

export const DEFAULT_GOOGLE_BOOKS_BASE_URL =
  "https://www.googleapis.com/books/v1/volumes";
const DEFAULT_MIN_INTERVAL_MS = 200;
const DEFAULT_MAX_RESULTS = 5;
const MAX_RESULTS_LIMIT = 40;

export const DEFAULT_GOOGLE_BOOKS_FIELDS =
  "totalItems,items(id,volumeInfo(title,subtitle,authors,description,categories,publisher,publishedDate,industryIdentifiers,language,imageLinks,averageRating,ratingsCount,infoLink,canonicalVolumeLink))";

export interface GoogleBooksLookupOptions {
  fields?: string;
  maxResults?: number;
}

export interface GoogleBooksIndustryIdentifier {
  type?: string;
  identifier?: string;
}

export interface GoogleBooksImageLinks {
  smallThumbnail?: string;
  thumbnail?: string;
  small?: string;
  medium?: string;
  large?: string;
  extraLarge?: string;
}

export interface GoogleBooksVolumeInfo {
  title?: string;
  subtitle?: string;
  authors?: string[];
  description?: string;
  categories?: string[];
  publisher?: string;
  publishedDate?: string;
  industryIdentifiers?: GoogleBooksIndustryIdentifier[];
  pageCount?: number;
  language?: string;
  imageLinks?: GoogleBooksImageLinks;
  averageRating?: number;
  ratingsCount?: number;
  infoLink?: string;
  canonicalVolumeLink?: string;
  previewLink?: string;
}

export interface GoogleBooksVolume {
  id: string;
  volumeInfo?: GoogleBooksVolumeInfo;
  saleInfo?: unknown;
  accessInfo?: unknown;
  searchInfo?: unknown;
}

export interface GoogleBooksVolumesResponse {
  totalItems?: number;
  items?: GoogleBooksVolume[];
}

export interface GoogleBooksClientOptions extends CachedHttpClientOptions {
  http?: CachedHttpClient;
  baseUrl?: string;
}

export class GoogleBooksClient {
  private readonly http: CachedHttpClient;
  private readonly baseUrl: string;

  constructor(options: GoogleBooksClientOptions = {}) {
    const { http, baseUrl, minIntervalMs, ...httpOptions } = options;
    this.http =
      http ??
      new CachedHttpClient({
        ...httpOptions,
        minIntervalMs: minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS,
      });
    this.baseUrl = (
      baseUrl ?? DEFAULT_GOOGLE_BOOKS_BASE_URL
    ).replace(/\/+$/, "");
  }

  async lookupByIsbn(
    isbn: string,
    options: GoogleBooksLookupOptions = {}
  ): Promise<GoogleBooksVolumesResponse> {
    const normalized = isbn.replace(/[\s-]/g, "");
    if (normalized === "") {
      throw new Error("Google Books ISBN lookup requires a non-empty ISBN");
    }
    return this.lookup(`isbn:${normalized}`, options);
  }

  async lookupByTitleAuthor(
    title: string,
    author: string,
    options: GoogleBooksLookupOptions = {}
  ): Promise<GoogleBooksVolumesResponse> {
    const cleanTitle = title.trim();
    const cleanAuthor = author.trim();
    if (cleanTitle === "") {
      throw new Error(
        "Google Books title+author lookup requires a non-empty title"
      );
    }
    if (cleanAuthor === "") {
      throw new Error(
        "Google Books title+author lookup requires a non-empty author"
      );
    }
    const query = `intitle:"${escapePhrase(cleanTitle)}" inauthor:"${escapePhrase(cleanAuthor)}"`;
    return this.lookup(query, options);
  }

  private async lookup(
    query: string,
    options: GoogleBooksLookupOptions
  ): Promise<GoogleBooksVolumesResponse> {
    const fields = options.fields ?? DEFAULT_GOOGLE_BOOKS_FIELDS;
    if (fields.trim() === "") {
      throw new Error("Google Books fields selection must not be empty");
    }
    const maxResults = options.maxResults ?? DEFAULT_MAX_RESULTS;
    if (
      !Number.isInteger(maxResults) ||
      maxResults < 1 ||
      maxResults > MAX_RESULTS_LIMIT
    ) {
      throw new Error(
        `Google Books maxResults must be an integer between 1 and ${MAX_RESULTS_LIMIT}`
      );
    }

    const url = new URL(this.baseUrl);
    url.searchParams.set("q", query);
    url.searchParams.set("fields", fields);
    url.searchParams.set("maxResults", String(maxResults));

    return this.http.getJson<GoogleBooksVolumesResponse>(
      "google_books",
      url.toString()
    );
  }
}

function escapePhrase(value: string): string {
  return value.replace(/"/g, "").replace(/\s+/g, " ");
}
