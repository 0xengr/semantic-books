import { access } from "node:fs/promises";
import type {
  Connection,
  Table,
  VectorQuery,
} from "@lancedb/lancedb";
import {
  connectLanceDb,
  ensureBooksFtsIndex,
  openOrCreateBooksTable,
} from "./lancedb";
import {
  BOOKS_FTS_COLUMN,
  BOOKS_TABLE_NAME,
  DEFAULT_EMBEDDING_DIMENSIONS,
  type BookRow,
} from "./schema";

export interface BookRepositoryOptions {
  dbPath: string;
  tableName?: string;
  dimensions?: number;
}

export interface BookQueryOptions {
  where?: string;
  limit?: number;
  offset?: number;
}

export interface BookVectorSearchOptions {
  limit?: number;
  where?: string;
}

export interface BookTextSearchOptions {
  limit?: number;
  where?: string;
}

export interface BookVectorSearchHit {
  row: BookRow;
  similarity: number;
}

export interface BookTextSearchHit {
  row: BookRow;
  score: number;
}

export class BookRepository {
  readonly tableName: string;
  readonly dimensions: number;

  private readonly connection: Connection;
  private readonly table: Table;

  private constructor(
    connection: Connection,
    table: Table,
    tableName: string,
    dimensions: number
  ) {
    this.connection = connection;
    this.table = table;
    this.tableName = tableName;
    this.dimensions = dimensions;
  }

  static async open(options: BookRepositoryOptions): Promise<BookRepository> {
    const tableName = options.tableName ?? BOOKS_TABLE_NAME;
    const dimensions = options.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
    const connection = await connectLanceDb(options.dbPath);
    const table = await openOrCreateBooksTable(connection, {
      tableName,
      dimensions,
    });
    await ensureBooksFtsIndex(table);
    return new BookRepository(connection, table, tableName, dimensions);
  }

  static async openExisting(
    options: BookRepositoryOptions
  ): Promise<BookRepository | null> {
    try {
      await access(options.dbPath);
    } catch {
      return null;
    }
    const tableName = options.tableName ?? BOOKS_TABLE_NAME;
    const dimensions = options.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
    const connection = await connectLanceDb(options.dbPath);
    let exists = false;
    for await (const name of connection.listTables()) {
      if (name === tableName) {
        exists = true;
        break;
      }
    }
    if (!exists) {
      connection.close();
      return null;
    }
    const table = await connection.openTable(tableName);
    return new BookRepository(connection, table, tableName, dimensions);
  }

  async upsert(rows: BookRow[]): Promise<void> {
    if (rows.length === 0) {
      return;
    }
    await this.table
      .mergeInsert("id")
      .whenMatchedUpdateAll()
      .whenNotMatchedInsertAll()
      .execute(rows as unknown as Record<string, unknown>[]);
  }

  async getById(id: string): Promise<BookRow | null> {
    const rows = await this.table
      .query()
      .where(`id = ${quoteSqlString(id)}`)
      .limit(1)
      .toArray();
    const row = rows[0];
    return row === undefined ? null : cleanRow(row);
  }

  async findByNormalizedTitle(normalizedTitle: string): Promise<BookRow[]> {
    const rows = await this.table
      .query()
      .where(`normalizedTitle = ${quoteSqlString(normalizedTitle)}`)
      .toArray();
    return rows.map(cleanRow);
  }

  async findByIsbn(isbn: string): Promise<BookRow[]> {
    const value = isbn.trim();
    if (value === "") {
      return [];
    }
    const literal = quoteSqlString(value);
    const rows = await this.table
      .query()
      .where(`array_has(isbn10, ${literal}) OR array_has(isbn13, ${literal})`)
      .toArray();
    return rows.map(cleanRow);
  }

  async query(options: BookQueryOptions = {}): Promise<BookRow[]> {
    let query = this.table.query();
    if (options.where?.trim()) {
      query = query.where(options.where);
    }
    if (options.limit !== undefined) {
      query = query.limit(assertPositiveInteger("limit", options.limit));
    }
    if (options.offset !== undefined) {
      query = query.offset(assertNonNegativeInteger("offset", options.offset));
    }
    const rows = await query.toArray();
    return rows.map(cleanRow);
  }

  async vectorSearch(
    vector: number[],
    options: BookVectorSearchOptions = {}
  ): Promise<BookVectorSearchHit[]> {
    if (vector.length !== this.dimensions) {
      throw new Error(
        `Vector length ${vector.length} does not match embedding dimensions ${this.dimensions}`
      );
    }
    const limit = assertPositiveInteger("limit", options.limit ?? 10);
    let query = (this.table.search(vector) as VectorQuery)
      .distanceType("cosine")
      .limit(limit);
    if (options.where?.trim()) {
      query = query.where(options.where);
    }
    const rows = (await query.toArray()) as Record<string, unknown>[];
    return rows.map((raw) => {
      const distance = raw._distance;
      if (typeof distance !== "number" || !Number.isFinite(distance)) {
        throw new Error("LanceDB vector search result is missing _distance");
      }
      return {
        row: cleanRow(raw),
        similarity: 1 - distance,
      };
    });
  }

  async fullTextSearch(
    queryText: string,
    options: BookTextSearchOptions = {}
  ): Promise<BookTextSearchHit[]> {
    const trimmed = queryText.trim();
    if (trimmed === "") {
      return [];
    }
    const limit = assertPositiveInteger("limit", options.limit ?? 10);
    let query = this.table
      .query()
      .fullTextSearch(trimmed, { columns: [BOOKS_FTS_COLUMN] })
      .limit(limit);
    if (options.where?.trim()) {
      query = query.where(options.where);
    }
    const rows = (await query.toArray()) as Record<string, unknown>[];
    return rows.map((raw) => {
      const score = raw._score;
      if (typeof score !== "number" || !Number.isFinite(score)) {
        throw new Error("LanceDB full-text search result is missing _score");
      }
      return {
        row: cleanRow(raw),
        score,
      };
    });
  }

  async deleteByIds(ids: string[]): Promise<void> {
    if (ids.length === 0) {
      return;
    }
    const chunkSize = 200;
    for (let start = 0; start < ids.length; start += chunkSize) {
      const literals = ids
        .slice(start, start + chunkSize)
        .map(quoteSqlString)
        .join(", ");
      await this.table.delete(`id IN (${literals})`);
    }
  }

  async countRows(): Promise<number> {
    return this.table.countRows();
  }

  async ensureFtsIndex(): Promise<void> {
    await ensureBooksFtsIndex(this.table);
  }

  async refreshFtsIndex(): Promise<void> {
    await ensureBooksFtsIndex(this.table);
    await this.table.optimize();
  }

  close(): void {
    this.table.close();
    this.connection.close();
  }
}

function cleanRow(raw: Record<string, unknown>): BookRow {
  const row: Record<string, unknown> = { ...raw };
  delete row._distance;
  delete row._score;
  for (const column of [
    "authors",
    "categories",
    "subjects",
    "keywords",
    "isbn10",
    "isbn13",
  ]) {
    row[column] = normalizeList(row[column], column);
  }
  const embedding = normalizeList(row.embedding, "embedding");
  row.embedding = embedding.map((value) => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new Error("Stored embedding contains a non-numeric value");
    }
    return value;
  });
  return row as unknown as BookRow;
}

function normalizeList(value: unknown, column: string): unknown[] {
  if (Array.isArray(value)) {
    return value;
  }
  if (
    value !== null &&
    typeof value === "object" &&
    Symbol.iterator in value
  ) {
    return Array.from(value as Iterable<unknown>);
  }
  throw new Error(`Stored column ${column} is not a list`);
}

function quoteSqlString(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

function assertPositiveInteger(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return value;
}

function assertNonNegativeInteger(name: string, value: number): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} must be a non-negative integer`);
  }
  return value;
}
