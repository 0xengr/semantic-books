import type {
  Edition,
  Provenance,
  Work,
  WorkIdentifiers,
} from "@semantic-books/schemas";
import type { GoogleBooksVolume } from "./google-books";
import {
  GOOGLE_BOOKS_ATTRIBUTION,
  GOOGLE_BOOKS_LICENSE,
  OPEN_LIBRARY_ATTRIBUTION,
  OPEN_LIBRARY_LICENSE,
} from "./licensing";
import type {
  OpenLibraryEdition,
  OpenLibrarySearchDoc,
  OpenLibraryWork,
} from "./open-library";
import { mapCategories, normalizeTermKey } from "./taxonomy";

const OPEN_LIBRARY_BASE_URL = "https://openlibrary.org";
const OPEN_LIBRARY_COVERS_BASE_URL = "https://covers.openlibrary.org";
const GOOGLE_BOOKS_BASE_URL = "https://books.google.com/books";

export type NormalizedWorkDraft = Omit<
  Work,
  "id" | "createdAt" | "updatedAt"
>;

export interface NormalizedIsbn {
  isbn10?: string;
  isbn13?: string;
}

export interface OpenLibraryNormalizeInput {
  search?: OpenLibrarySearchDoc;
  work?: OpenLibraryWork;
  editions?: readonly OpenLibraryEdition[];
  authorNames?: readonly string[];
}

export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function cleanDescription(raw: unknown): string {
  const text = extractDescriptionText(raw);
  if (text === "") {
    return "";
  }

  const withoutMarkup = text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, " ")
    .replace(/<[^>]*>/g, " ");

  return decodeHtmlEntities(withoutMarkup).replace(/\s+/g, " ").trim();
}

export function normalizeSubjects(
  values: readonly string[] | null | undefined
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const value of values ?? []) {
    const cleaned = normalizeText(value);
    if (cleaned === "") {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

export function deriveKeywords(
  subjects: readonly string[],
  sourceKeywords: readonly string[] = []
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const addTerms = (raw: string): void => {
    const segments = raw.split(/\s+--\s+|\s*\/\s*|\s*;\s*/);
    for (const segment of segments) {
      const normalized = normalizeTermKey(segment);
      if (normalized === "" || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      result.push(normalized);
    }
  };

  for (const subject of subjects) {
    addTerms(subject);
  }
  for (const keyword of sourceKeywords) {
    addTerms(keyword);
  }

  return result;
}

export function isbn10To13(isbn10: string): string | undefined {
  const normalized = cleanIsbn(isbn10);
  if (!isValidIsbn10(normalized)) {
    return undefined;
  }
  const firstTwelve = `978${normalized.slice(0, 9)}`;
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    const digit = Number(firstTwelve[index]);
    sum += digit * (index % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${firstTwelve}${checkDigit}`;
}

export function isbn13To10(isbn13: string): string | undefined {
  const normalized = cleanIsbn(isbn13);
  if (!isValidIsbn13(normalized) || !normalized.startsWith("978")) {
    return undefined;
  }
  const firstNine = normalized.slice(3, 12);
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    const digit = Number(firstNine[index]);
    sum += digit * (10 - index);
  }
  const remainder = (11 - (sum % 11)) % 11;
  const checkDigit = remainder === 10 ? "X" : String(remainder);
  return `${firstNine}${checkDigit}`;
}

export function normalizeIsbn(raw: string): NormalizedIsbn {
  const normalized = cleanIsbn(raw);
  if (isValidIsbn13(normalized)) {
    const result: NormalizedIsbn = { isbn13: normalized };
    const isbn10 = isbn13To10(normalized);
    if (isbn10 !== undefined) {
      result.isbn10 = isbn10;
    }
    return result;
  }
  if (isValidIsbn10(normalized)) {
    const isbn13 = isbn10To13(normalized);
    const result: NormalizedIsbn = { isbn10: normalized };
    if (isbn13 !== undefined) {
      result.isbn13 = isbn13;
    }
    return result;
  }
  return {};
}

export function normalizeIsbnList(rawValues: readonly string[]): {
  isbn10: string[];
  isbn13: string[];
} {
  const isbn10: string[] = [];
  const isbn13: string[] = [];
  const seen10 = new Set<string>();
  const seen13 = new Set<string>();

  for (const raw of rawValues) {
    const normalized = normalizeIsbn(raw);
    if (normalized.isbn10 !== undefined && !seen10.has(normalized.isbn10)) {
      seen10.add(normalized.isbn10);
      isbn10.push(normalized.isbn10);
    }
    if (normalized.isbn13 !== undefined && !seen13.has(normalized.isbn13)) {
      seen13.add(normalized.isbn13);
      isbn13.push(normalized.isbn13);
    }
  }

  return { isbn10, isbn13 };
}

function extractDescriptionText(raw: unknown): string {
  if (typeof raw === "string") {
    return raw;
  }
  if (
    typeof raw === "object" &&
    raw !== null &&
    "value" in raw &&
    typeof (raw as { value?: unknown }).value === "string"
  ) {
    return (raw as { value: string }).value;
  }
  return "";
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    switch (lower) {
      case "nbsp":
        return " ";
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      case "hellip":
        return "...";
      case "mdash":
        return "\u2014";
      case "ndash":
        return "\u2013";
      case "lsquo":
        return "\u2018";
      case "rsquo":
        return "\u2019";
      case "ldquo":
        return "\u201c";
      case "rdquo":
        return "\u201d";
      default:
        break;
    }

    if (lower.startsWith("#x")) {
      const codePoint = Number.parseInt(lower.slice(2), 16);
      return safeCodePointToString(codePoint) ?? match;
    }
    if (lower.startsWith("#")) {
      const codePoint = Number.parseInt(lower.slice(1), 10);
      return safeCodePointToString(codePoint) ?? match;
    }
    return match;
  });
}

function safeCodePointToString(codePoint: number): string | undefined {
  if (
    !Number.isFinite(codePoint) ||
    codePoint <= 0 ||
    codePoint > 0x10ffff
  ) {
    return undefined;
  }
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return undefined;
  }
}

function cleanIsbn(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
}

function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) {
    return false;
  }
  let sum = 0;
  for (let index = 0; index < 10; index += 1) {
    const character = isbn[index]!;
    const digit = character === "X" ? 10 : Number(character);
    sum += (10 - index) * digit;
  }
  return sum % 11 === 0;
}

function isValidIsbn13(isbn: string): boolean {
  if (!/^\d{13}$/.test(isbn)) {
    return false;
  }
  let sum = 0;
  for (let index = 0; index < 13; index += 1) {
    const digit = Number(isbn[index]);
    sum += digit * (index % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}

export function normalizeOpenLibraryRecord(
  input: OpenLibraryNormalizeInput
): NormalizedWorkDraft {
  const { search, work, editions = [], authorNames = [] } = input;

  const workId = extractOpenLibraryWorkId(work?.key ?? search?.key);
  const editionTitles = editions.map((edition) => edition.title);
  const title = firstNonEmptyText(
    work?.title,
    search?.title,
    ...editionTitles
  );

  const subtitleText = firstNonEmptyText(
    work?.subtitle,
    search?.subtitle,
    ...editions.map((edition) => edition.subtitle)
  );
  const subtitle = subtitleText || undefined;

  const description = firstNonEmptyCleanedDescription(
    work?.description,
    search?.description,
    ...editions.map((edition) => edition.description)
  );

  const rawAuthors = [
    ...authorNames,
    ...(search?.author_name ?? []),
    ...editions.flatMap((edition) =>
      (edition.authors ?? []).map((author) => author.name ?? "")
    ),
  ];
  const authors = normalizePeople(rawAuthors);

  const subjects = normalizeSubjects([
    ...(work?.subjects ?? []),
    ...(search?.subject ?? []),
    ...editions.flatMap((edition) => edition.subjects ?? []),
  ]);
  const categories = mapCategories({ subjects });
  const keywords = deriveKeywords(subjects);

  const publisherText = firstNonEmptyText(
    ...(search?.publisher ?? []),
    ...editions.flatMap((edition) => edition.publishers ?? [])
  );
  const publisher = publisherText || undefined;

  const publishedDateText = firstNonEmptyText(
    work?.first_publish_date,
    search?.first_publish_year !== undefined
      ? String(search.first_publish_year)
      : undefined,
    ...editions.map((edition) => edition.publish_date)
  );
  const publishedDate = publishedDateText || undefined;
  const publishedYear =
    parseYear(publishedDate) ??
    validYear(search?.first_publish_year) ??
    firstValidYear(editions.map((edition) => edition.publish_year));

  const isbnInputs = [
    ...editions.flatMap((edition) => [
      ...(edition.isbn_10 ?? []),
      ...(edition.isbn_13 ?? []),
    ]),
    ...(search?.isbn ?? []),
  ];
  const workIsbns = normalizeIsbnList(isbnInputs);

  const rawLanguage =
    firstNonEmptyText(
      ...editions.flatMap((edition) =>
        (edition.languages ?? []).map((language) =>
          extractLastPathSegment(language.key)
        )
      ),
      ...(search?.language ?? [])
    ) || undefined;
  const { language, fromSource: languageFromSource } =
    normalizeLanguage(rawLanguage);

  const coverId =
    firstPositiveInteger(work?.covers) ??
    positiveInteger(search?.cover_i) ??
    firstPositiveIntegerFromLists(
      editions.map((edition) => edition.covers)
    );
  const coverUrl =
    coverId !== undefined ? buildOpenLibraryCoverUrl(coverId) : undefined;

  const rating = normalizeRating(search?.ratings_average);
  const ratingsCount = normalizeRatingsCount(search?.ratings_count);

  const normalizedEditions: Edition[] = [];
  for (const edition of editions) {
    const editionId = extractOpenLibraryEditionId(edition.key);
    if (editionId === undefined) {
      continue;
    }
    const editionIsbns = normalizeIsbnList([
      ...(edition.isbn_10 ?? []),
      ...(edition.isbn_13 ?? []),
    ]);
    const editionTitle = firstNonEmptyText(edition.title);
    const editionPublisher = firstNonEmptyText(...(edition.publishers ?? []));
    const editionDate = firstNonEmptyText(edition.publish_date);
    const editionCoverId = firstPositiveInteger(edition.covers);
    normalizedEditions.push({
      editionId,
      ...(editionTitle ? { title: editionTitle } : {}),
      isbn10: editionIsbns.isbn10,
      isbn13: editionIsbns.isbn13,
      ...(editionPublisher ? { publisher: editionPublisher } : {}),
      ...(editionDate ? { publishedDate: editionDate } : {}),
      ...(editionCoverId !== undefined
        ? { coverUrl: buildOpenLibraryCoverUrl(editionCoverId) }
        : {}),
      source: "open_library",
      sourceUrl: `${OPEN_LIBRARY_BASE_URL}/books/${editionId}`,
    });
  }

  const identifiers: WorkIdentifiers = {};
  if (workId !== undefined) {
    identifiers.openLibraryWorkId = workId;
  }
  const internetArchiveId = firstNonEmptyText(
    ...editions.map((edition) => edition.ocaid)
  );
  if (internetArchiveId !== "") {
    identifiers.internetArchiveId = internetArchiveId;
  }

  const sourceUrl =
    workId !== undefined
      ? `${OPEN_LIBRARY_BASE_URL}/works/${workId}`
      : undefined;

  const fields = collectProvenanceFields({
    title,
    subtitle,
    authors,
    description,
    categories,
    subjects,
    keywords,
    publisher,
    publishedDate,
    publishedYear,
    isbn10: workIsbns.isbn10,
    isbn13: workIsbns.isbn13,
    language: languageFromSource ? language : undefined,
    coverUrl,
    rating,
    ratingsCount,
    editions: normalizedEditions,
    identifiers,
  });

  const provenance: Provenance[] = [];
  if (workId !== undefined) {
    provenance.push({
      source: "open_library",
      sourceId: workId,
      ...(sourceUrl !== undefined ? { sourceUrl } : {}),
      fields,
      license: OPEN_LIBRARY_LICENSE,
      attribution: OPEN_LIBRARY_ATTRIBUTION,
    });
  }

  return {
    title,
    subtitle,
    authors,
    description,
    categories,
    subjects,
    keywords,
    publisher,
    publishedDate,
    publishedYear,
    isbn10: workIsbns.isbn10,
    isbn13: workIsbns.isbn13,
    language,
    coverUrl,
    rating,
    ratingsCount,
    editions: normalizedEditions,
    identifiers,
    provenance,
    source: "open_library",
    sourceUrl,
    license: OPEN_LIBRARY_LICENSE,
    attribution: OPEN_LIBRARY_ATTRIBUTION,
  };
}

export function normalizeGoogleBooksVolume(
  volume: GoogleBooksVolume
): NormalizedWorkDraft {
  const info = volume.volumeInfo ?? {};
  const title = firstNonEmptyText(info.title);
  const subtitleText = firstNonEmptyText(info.subtitle);
  const subtitle = subtitleText || undefined;
  const authors = normalizePeople(info.authors ?? []);
  const description = cleanDescription(info.description);
  const subjects = normalizeSubjects(info.categories ?? []);
  const categories = mapCategories({ categories: subjects });
  const keywords = deriveKeywords(subjects);

  const publisherText = firstNonEmptyText(info.publisher);
  const publisher = publisherText || undefined;
  const publishedDateText = firstNonEmptyText(info.publishedDate);
  const publishedDate = publishedDateText || undefined;
  const publishedYear = parseYear(publishedDate);

  const isbnInputs = (info.industryIdentifiers ?? [])
    .filter((identifier) => {
      const type = identifier.type?.toUpperCase() ?? "";
      return type === "" || type.includes("ISBN");
    })
    .map((identifier) => identifier.identifier ?? "");
  const isbns = normalizeIsbnList(isbnInputs);

  const rawLanguage = firstNonEmptyText(info.language) || undefined;
  const { language, fromSource: languageFromSource } =
    normalizeLanguage(rawLanguage);

  const rawCover = firstNonEmptyText(
    info.imageLinks?.large,
    info.imageLinks?.medium,
    info.imageLinks?.small,
    info.imageLinks?.thumbnail,
    info.imageLinks?.smallThumbnail
  );
  const coverUrl = rawCover !== "" ? toHttpsUrl(rawCover) : undefined;

  const rating = normalizeRating(info.averageRating);
  const ratingsCount = normalizeRatingsCount(info.ratingsCount);

  const googleBooksId = normalizeText(volume.id ?? "");
  const identifiers: WorkIdentifiers = {};
  if (googleBooksId !== "") {
    identifiers.googleBooksId = googleBooksId;
  }

  const sourceUrl = firstNonEmptyText(
    info.canonicalVolumeLink,
    info.infoLink,
    googleBooksId !== ""
      ? `${GOOGLE_BOOKS_BASE_URL}?id=${encodeURIComponent(googleBooksId)}`
      : undefined
  );
  const normalizedSourceUrl = sourceUrl !== "" ? sourceUrl : undefined;

  const fields = collectProvenanceFields({
    title,
    subtitle,
    authors,
    description,
    categories,
    subjects,
    keywords,
    publisher,
    publishedDate,
    publishedYear,
    isbn10: isbns.isbn10,
    isbn13: isbns.isbn13,
    language: languageFromSource ? language : undefined,
    coverUrl,
    rating,
    ratingsCount,
    editions: [],
    identifiers,
  });

  const provenance: Provenance[] =
    googleBooksId !== ""
      ? [
          {
            source: "google_books",
            sourceId: googleBooksId,
            ...(normalizedSourceUrl !== undefined
              ? { sourceUrl: normalizedSourceUrl }
              : {}),
            fields,
            license: GOOGLE_BOOKS_LICENSE,
            attribution: GOOGLE_BOOKS_ATTRIBUTION,
          },
        ]
      : [];

  return {
    title,
    subtitle,
    authors,
    description,
    categories,
    subjects,
    keywords,
    publisher,
    publishedDate,
    publishedYear,
    isbn10: isbns.isbn10,
    isbn13: isbns.isbn13,
    language,
    coverUrl,
    rating,
    ratingsCount,
    editions: [],
    identifiers,
    provenance,
    source: "google_books",
    sourceUrl: normalizedSourceUrl,
    license: GOOGLE_BOOKS_LICENSE,
    attribution: GOOGLE_BOOKS_ATTRIBUTION,
  };
}

interface ProvenanceFieldSources {
  title: string;
  subtitle: string | undefined;
  authors: readonly string[];
  description: string;
  categories: readonly string[];
  subjects: readonly string[];
  keywords: readonly string[];
  publisher: string | undefined;
  publishedDate: string | undefined;
  publishedYear: number | undefined;
  isbn10: readonly string[];
  isbn13: readonly string[];
  language: string | undefined;
  coverUrl: string | undefined;
  rating: number | undefined;
  ratingsCount: number | undefined;
  editions: readonly Edition[];
  identifiers: WorkIdentifiers;
}

function collectProvenanceFields(
  sources: ProvenanceFieldSources
): string[] {
  const fields: string[] = [];
  if (sources.title !== "") fields.push("title");
  if (sources.subtitle !== undefined) fields.push("subtitle");
  if (sources.authors.length > 0) fields.push("authors");
  if (sources.description !== "") fields.push("description");
  if (sources.categories.length > 0) fields.push("categories");
  if (sources.subjects.length > 0) fields.push("subjects");
  if (sources.keywords.length > 0) fields.push("keywords");
  if (sources.publisher !== undefined) fields.push("publisher");
  if (sources.publishedDate !== undefined) fields.push("publishedDate");
  if (sources.publishedYear !== undefined) fields.push("publishedYear");
  if (sources.isbn10.length > 0) fields.push("isbn10");
  if (sources.isbn13.length > 0) fields.push("isbn13");
  if (sources.language !== undefined) fields.push("language");
  if (sources.coverUrl !== undefined) fields.push("coverUrl");
  if (sources.rating !== undefined) fields.push("rating");
  if (sources.ratingsCount !== undefined) fields.push("ratingsCount");
  if (sources.editions.length > 0) fields.push("editions");
  if (sources.identifiers.openLibraryWorkId !== undefined) {
    fields.push("openLibraryWorkId");
  }
  if (sources.identifiers.googleBooksId !== undefined) {
    fields.push("googleBooksId");
  }
  if (sources.identifiers.internetArchiveId !== undefined) {
    fields.push("internetArchiveId");
  }
  return fields;
}

function normalizePeople(values: readonly string[]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const value of values) {
    const cleaned = normalizeText(value);
    if (cleaned === "") {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
  }
  return result;
}

function firstNonEmptyText(
  ...values: Array<string | undefined | null>
): string {
  for (const value of values) {
    if (typeof value !== "string") {
      continue;
    }
    const cleaned = normalizeText(value);
    if (cleaned !== "") {
      return cleaned;
    }
  }
  return "";
}

function firstNonEmptyCleanedDescription(...values: unknown[]): string {
  for (const value of values) {
    const cleaned = cleanDescription(value);
    if (cleaned !== "") {
      return cleaned;
    }
  }
  return "";
}

function normalizeLanguage(raw: string | undefined): {
  language: string;
  fromSource: boolean;
} {
  if (raw === undefined) {
    return { language: "en", fromSource: false };
  }
  const cleaned = normalizeText(raw).toLowerCase();
  if (cleaned === "") {
    return { language: "en", fromSource: false };
  }
  if (cleaned === "eng" || cleaned === "english") {
    return { language: "en", fromSource: true };
  }
  return { language: cleaned, fromSource: true };
}

function normalizeRating(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isFinite(value) ||
    value < 0 ||
    value > 5
  ) {
    return undefined;
  }
  return value;
}

function normalizeRatingsCount(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 0
  ) {
    return undefined;
  }
  return value;
}

function parseYear(value: string | undefined): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  const match = value.match(/\b(\d{4})\b/);
  if (match === null) {
    return undefined;
  }
  const year = Number(match[1]);
  if (!Number.isInteger(year) || year < 1 || year > 9999) {
    return undefined;
  }
  return year;
}

function validYear(value: unknown): number | undefined {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < 1 ||
    value > 9999
  ) {
    return undefined;
  }
  return value;
}

function firstValidYear(
  values: readonly (number | undefined)[]
): number | undefined {
  for (const value of values) {
    const year = validYear(value);
    if (year !== undefined) {
      return year;
    }
  }
  return undefined;
}

function positiveInteger(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) {
    return undefined;
  }
  return value;
}

function firstPositiveInteger(
  values: readonly number[] | undefined
): number | undefined {
  for (const value of values ?? []) {
    const positive = positiveInteger(value);
    if (positive !== undefined) {
      return positive;
    }
  }
  return undefined;
}

function firstPositiveIntegerFromLists(
  lists: readonly (readonly number[] | undefined)[]
): number | undefined {
  for (const list of lists) {
    const positive = firstPositiveInteger(list);
    if (positive !== undefined) {
      return positive;
    }
  }
  return undefined;
}

function buildOpenLibraryCoverUrl(coverId: number): string {
  return `${OPEN_LIBRARY_COVERS_BASE_URL}/b/id/${coverId}-L.jpg`;
}

function extractOpenLibraryWorkId(value: string | undefined): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const match = value.trim().match(/(OL\d+W)(?:\.json)?$/);
  return match?.[1];
}

function extractOpenLibraryEditionId(
  value: string | undefined
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  const match = value.trim().match(/(OL\d+M)(?:\.json)?$/);
  return match?.[1];
}

function extractLastPathSegment(value: string | undefined): string {
  if (value === undefined) {
    return "";
  }
  const segments = value.split("/").filter((segment) => segment !== "");
  return segments.at(-1) ?? "";
}

function toHttpsUrl(value: string): string {
  return value.replace(/^http:\/\//i, "https://");
}
