import { makeJsonField } from "@lancedb/lancedb";
import { WorkSchema, type Work } from "@semantic-books/schemas";
import {
  Field,
  FixedSizeList,
  Float32,
  Float64,
  Int32,
  List,
  Schema,
  Utf8,
} from "apache-arrow";

export const BOOKS_TABLE_NAME = "books";
export const DEFAULT_EMBEDDING_DIMENSIONS = 4096;
export const BOOKS_FTS_COLUMN = "searchText";

export const BOOKS_FTS_FIELDS = [
  "title",
  "authors",
  "publisher",
  "description",
  "subjects",
  "categories",
] as const;

export interface BookEmbeddingMetadata {
  embeddingModel: string;
  embeddingDimension: number;
  embeddingInputVersion: string;
  embeddingQueryVersion: string;
  embeddingInputHash: string;
  embeddedAt: string;
}

export interface BookRow {
  id: string;
  title: string;
  normalizedTitle: string;
  subtitle: string | null;
  authors: string[];
  description: string;
  categories: string[];
  subjects: string[];
  keywords: string[];
  publisher: string | null;
  publishedDate: string | null;
  publishedYear: number | null;
  isbn10: string[];
  isbn13: string[];
  language: string;
  coverUrl: string | null;
  rating: number | null;
  ratingsCount: number | null;
  editionsJson: string;
  identifiersJson: string;
  provenanceJson: string;
  source: string;
  sourceUrl: string | null;
  license: string | null;
  attribution: string | null;
  createdAt: string;
  updatedAt: string;
  embeddingModel: string;
  embeddingDimension: number;
  embeddingInputVersion: string;
  embeddingQueryVersion: string;
  embeddingInputHash: string;
  embeddedAt: string;
  embedding: number[];
  searchText: string;
}

export interface CreateBookRowInput {
  work: Work;
  normalizedTitle: string;
  embedding: number[];
  embeddingMetadata: BookEmbeddingMetadata;
}

export function createBooksArrowSchema(
  dimensions: number = DEFAULT_EMBEDDING_DIMENSIONS
): Schema {
  if (!Number.isInteger(dimensions) || dimensions <= 0) {
    throw new Error("Embedding dimensions must be a positive integer");
  }

  const listField = (name: string): Field =>
    new Field(name, new List(new Field("item", new Utf8(), true)), false);

  return new Schema([
    new Field("id", new Utf8(), false),
    new Field("title", new Utf8(), false),
    new Field("normalizedTitle", new Utf8(), false),
    new Field("subtitle", new Utf8(), true),
    listField("authors"),
    new Field("description", new Utf8(), false),
    listField("categories"),
    listField("subjects"),
    listField("keywords"),
    new Field("publisher", new Utf8(), true),
    new Field("publishedDate", new Utf8(), true),
    new Field("publishedYear", new Int32(), true),
    listField("isbn10"),
    listField("isbn13"),
    new Field("language", new Utf8(), false),
    new Field("coverUrl", new Utf8(), true),
    new Field("rating", new Float64(), true),
    new Field("ratingsCount", new Int32(), true),
    makeJsonField("editionsJson", false),
    makeJsonField("identifiersJson", false),
    makeJsonField("provenanceJson", false),
    new Field("source", new Utf8(), false),
    new Field("sourceUrl", new Utf8(), true),
    new Field("license", new Utf8(), true),
    new Field("attribution", new Utf8(), true),
    new Field("createdAt", new Utf8(), false),
    new Field("updatedAt", new Utf8(), false),
    new Field("embeddingModel", new Utf8(), false),
    new Field("embeddingDimension", new Int32(), false),
    new Field("embeddingInputVersion", new Utf8(), false),
    new Field("embeddingQueryVersion", new Utf8(), false),
    new Field("embeddingInputHash", new Utf8(), false),
    new Field("embeddedAt", new Utf8(), false),
    new Field(
      "embedding",
      new FixedSizeList(
        dimensions,
        new Field("item", new Float32(), true)
      ),
      false
    ),
    new Field("searchText", new Utf8(), false),
  ]);
}

export function buildBookSearchText(
  work: Partial<Work> &
    Pick<
      Work,
      "title" | "authors" | "description" | "subjects" | "categories"
    >
): string {
  return [
    work.title,
    ...(work.authors ?? []),
    work.publisher ?? "",
    work.description,
    ...(work.subjects ?? []),
    ...(work.categories ?? []),
  ]
    .map((value) => value.trim())
    .filter((value) => value !== "")
    .join("\n");
}

export function createBookRow(input: CreateBookRowInput): BookRow {
  const { work, normalizedTitle, embedding, embeddingMetadata } = input;
  if (embedding.length !== embeddingMetadata.embeddingDimension) {
    throw new Error(
      `Embedding length ${embedding.length} does not match embeddingDimension ${embeddingMetadata.embeddingDimension}`
    );
  }

  return {
    id: work.id,
    title: work.title,
    normalizedTitle,
    subtitle: work.subtitle ?? null,
    authors: [...work.authors],
    description: work.description,
    categories: [...work.categories],
    subjects: [...work.subjects],
    keywords: [...work.keywords],
    publisher: work.publisher ?? null,
    publishedDate: work.publishedDate ?? null,
    publishedYear: work.publishedYear ?? null,
    isbn10: [...work.isbn10],
    isbn13: [...work.isbn13],
    language: work.language,
    coverUrl: work.coverUrl ?? null,
    rating: work.rating ?? null,
    ratingsCount: work.ratingsCount ?? null,
    editionsJson: JSON.stringify(work.editions),
    identifiersJson: JSON.stringify(work.identifiers),
    provenanceJson: JSON.stringify(work.provenance),
    source: work.source,
    sourceUrl: work.sourceUrl ?? null,
    license: work.license ?? null,
    attribution: work.attribution ?? null,
    createdAt: work.createdAt,
    updatedAt: work.updatedAt,
    embeddingModel: embeddingMetadata.embeddingModel,
    embeddingDimension: embeddingMetadata.embeddingDimension,
    embeddingInputVersion: embeddingMetadata.embeddingInputVersion,
    embeddingQueryVersion: embeddingMetadata.embeddingQueryVersion,
    embeddingInputHash: embeddingMetadata.embeddingInputHash,
    embeddedAt: embeddingMetadata.embeddedAt,
    embedding: [...embedding],
    searchText: buildBookSearchText(work),
  };
}

export function bookRowToWork(row: BookRow): Work {
  return WorkSchema.parse({
    id: row.id,
    title: row.title,
    ...(row.subtitle !== null ? { subtitle: row.subtitle } : {}),
    authors: row.authors,
    description: row.description,
    categories: row.categories,
    subjects: row.subjects,
    keywords: row.keywords,
    ...(row.publisher !== null ? { publisher: row.publisher } : {}),
    ...(row.publishedDate !== null ? { publishedDate: row.publishedDate } : {}),
    ...(row.publishedYear !== null
      ? { publishedYear: row.publishedYear }
      : {}),
    isbn10: row.isbn10,
    isbn13: row.isbn13,
    language: row.language,
    ...(row.coverUrl !== null ? { coverUrl: row.coverUrl } : {}),
    ...(row.rating !== null ? { rating: row.rating } : {}),
    ...(row.ratingsCount !== null ? { ratingsCount: row.ratingsCount } : {}),
    editions: parseJsonColumn("editionsJson", row.editionsJson),
    identifiers: parseJsonColumn("identifiersJson", row.identifiersJson),
    provenance: parseJsonColumn("provenanceJson", row.provenanceJson),
    source: row.source,
    ...(row.sourceUrl !== null ? { sourceUrl: row.sourceUrl } : {}),
    ...(row.license !== null ? { license: row.license } : {}),
    ...(row.attribution !== null ? { attribution: row.attribution } : {}),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  });
}

function parseJsonColumn(column: string, value: string): unknown {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(`Invalid JSON in ${column}`);
  }
}
