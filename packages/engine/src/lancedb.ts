import * as lancedb from "@lancedb/lancedb";
import type { Connection, Table } from "@lancedb/lancedb";
import {
  BOOKS_FTS_COLUMN,
  BOOKS_TABLE_NAME,
  DEFAULT_EMBEDDING_DIMENSIONS,
  createBooksArrowSchema,
} from "./schema";

export interface BooksTableOptions {
  tableName?: string;
  dimensions?: number;
}

export async function connectLanceDb(dbPath: string): Promise<Connection> {
  return lancedb.connect(dbPath);
}

export async function openOrCreateBooksTable(
  db: Connection,
  options: BooksTableOptions = {}
): Promise<Table> {
  const tableName = options.tableName ?? BOOKS_TABLE_NAME;
  const dimensions = options.dimensions ?? DEFAULT_EMBEDDING_DIMENSIONS;
  for await (const existingTable of db.listTables()) {
    if (existingTable === tableName) {
      return db.openTable(tableName);
    }
  }
  const schema = createBooksArrowSchema(dimensions);
  return db.createEmptyTable(tableName, schema, { mode: "create" });
}

export async function ensureBooksFtsIndex(table: Table): Promise<void> {
  const indices = await table.listIndices();
  const hasFtsIndex = indices.some(
    (index) =>
      index.indexType === "FTS" &&
      (index.columns ?? []).includes(BOOKS_FTS_COLUMN)
  );
  if (!hasFtsIndex) {
    await table.createIndex(BOOKS_FTS_COLUMN, {
      config: lancedb.Index.fts(),
    });
  }
}
