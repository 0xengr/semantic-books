#!/usr/bin/env bun
/**
 * Compatibility spike for LanceDB under Bun (and Node fallback).
 *
 * Verifies:
 *   1. Creating a persisted table and inserting vectors.
 *   2. Cosine vector search ordering and distance -> similarity conversion.
 *   3. FTS index creation and querying.
 *   4. Metadata filters on vector and FTS queries.
 *   5. Reopening the database and table from disk.
 *
 * Usage:
 *   bun scripts/spikes/lancedb-probe.ts
 *   node scripts/spikes/lancedb-probe.ts
 *
 * Prints a JSON summary to stdout. Exits non-zero if any check fails.
 */

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as lancedb from "@lancedb/lancedb";

interface BookRow {
  [key: string]: unknown;
  id: string;
  title: string;
  text: string;
  category: string;
  publishedYear: number;
  vector: number[];
}

const TABLE_NAME = "books";
const QUERY_VECTOR = [1, 0, 0, 0];

const ROWS: BookRow[] = [
  {
    id: "exact",
    title: "Reliable Software",
    text: "reliable software engineering with automated tests",
    category: "Technology",
    publishedYear: 2020,
    vector: [1, 0, 0, 0],
  },
  {
    id: "close",
    title: "Programming Craft",
    text: "software craftsmanship and debugging",
    category: "Technology",
    publishedYear: 2018,
    vector: [0.8, 0.6, 0, 0],
  },
  {
    id: "orthogonal",
    title: "Garden Guide",
    text: "growing tomatoes in soil",
    category: "Lifestyle",
    publishedYear: 2015,
    vector: [0, 1, 0, 0],
  },
  {
    id: "opposite",
    title: "Reverse Direction",
    text: "software legacy migration",
    category: "Technology",
    publishedYear: 2012,
    vector: [-1, 0, 0, 0],
  },
  {
    id: "physics",
    title: "Physics Primer",
    text: "quantum mechanics and time",
    category: "Science",
    publishedYear: 2001,
    vector: [0, 0, 1, 0],
  },
];

function approx(actual: number, expected: number, tolerance = 1e-4): boolean {
  return Math.abs(actual - expected) <= tolerance;
}

function numberField(row: Record<string, unknown>, key: string): number {
  const value = row[key];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Expected numeric field ${key}, received ${String(value)}`);
  }
  return value;
}

function summarizeSearch(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => ({
    id: row.id,
    category: row.category,
    distance: row._distance,
    similarity:
      typeof row._distance === "number" ? 1 - row._distance : null,
    score: row._score ?? null,
  }));
}

async function main(): Promise<number> {
  const checks: Record<string, boolean> = {};
  const failures: string[] = [];
  const bun = (globalThis as { Bun?: { version: string } }).Bun;
  const summary: Record<string, unknown> = {
    runtime: bun ? "bun" : "node",
    runtimeVersion: bun ? bun.version : process.version,
    platform: process.platform,
    arch: process.arch,
  };

  const dir = await mkdtemp(join(tmpdir(), "lancedb-probe-"));
  summary.tempDir = dir;

  try {
    const db = await lancedb.connect(dir);
    const table = await db.createTable(TABLE_NAME, ROWS);
    summary.tableName = TABLE_NAME;
    summary.initialRowCount = await table.countRows();
    checks.tableCreated = summary.initialRowCount === ROWS.length;
    if (!checks.tableCreated) {
      failures.push(
        `table row count ${String(summary.initialRowCount)} != ${ROWS.length}`,
      );
    }

    await table.createIndex("text", { config: lancedb.Index.fts() });
    const indices = await table.listIndices();
    summary.indices = indices.map((index) => ({
      name: index.name ?? null,
      columns: index.columns ?? null,
      indexType: index.indexType ?? null,
    }));
    checks.ftsIndexListed = indices.some((index) =>
      (index.columns ?? []).includes("text"),
    );
    if (!checks.ftsIndexListed) {
      failures.push("FTS index on text column not listed");
    }

    // Unfiltered cosine vector search.
    const vectorRowsRaw = (await (table.search(QUERY_VECTOR) as lancedb.VectorQuery)
      .distanceType("cosine")
      .limit(10)
      .toArray()) as Record<string, unknown>[];
    const vectorRows = summarizeSearch(vectorRowsRaw);
    summary.vectorSearch = vectorRows;
    const vectorIds = vectorRows.map((row) => row.id);
    const distances = vectorRowsRaw.map((row) => numberField(row, "_distance"));
    const similarities = distances.map((distance) => 1 - distance);

    checks.vectorSearchOrder =
      vectorIds[0] === "exact" &&
      vectorIds[1] === "close" &&
      vectorIds.indexOf("opposite") === vectorIds.length - 1 &&
      distances.every((distance, i) => i === 0 || distance >= distances[i - 1]!);
    if (!checks.vectorSearchOrder) {
      failures.push(`unexpected vector ordering: ${JSON.stringify(vectorRows)}`);
    }

    const exactSimilarity = similarities[vectorIds.indexOf("exact")];
    const closeSimilarity = similarities[vectorIds.indexOf("close")];
    const orthogonalSimilarity = similarities[vectorIds.indexOf("orthogonal")];
    const oppositeSimilarity = similarities[vectorIds.indexOf("opposite")];
    checks.similaritySemantics =
      exactSimilarity !== undefined &&
      closeSimilarity !== undefined &&
      orthogonalSimilarity !== undefined &&
      oppositeSimilarity !== undefined &&
      approx(exactSimilarity, 1, 1e-4) &&
      approx(closeSimilarity, 0.8, 1e-4) &&
      approx(orthogonalSimilarity, 0, 1e-4) &&
      approx(oppositeSimilarity, -1, 1e-4);
    if (!checks.similaritySemantics) {
      failures.push(
        `unexpected similarities: exact=${String(exactSimilarity)}, close=${String(closeSimilarity)}, orthogonal=${String(orthogonalSimilarity)}, opposite=${String(oppositeSimilarity)}`,
      );
    }

    // Filtered cosine vector search.
    const filteredVectorRaw = (await (table.search(QUERY_VECTOR) as lancedb.VectorQuery)
      .distanceType("cosine")
      .where("category = 'Technology'")
      .limit(10)
      .toArray()) as Record<string, unknown>[];
    const filteredVector = summarizeSearch(filteredVectorRaw);
    summary.filteredVectorSearch = filteredVector;
    checks.vectorFilter =
      filteredVectorRaw.length === 3 &&
      filteredVectorRaw.every((row) => row.category === "Technology") &&
      filteredVectorRaw.map((row) => row.id).join(",") ===
        "exact,close,opposite";
    if (!checks.vectorFilter) {
      failures.push(
        `vector metadata filter failed: ${JSON.stringify(filteredVector)}`,
      );
    }

    // FTS query.
    const ftsRaw = (await table
      .query()
      .fullTextSearch("software", { columns: ["text"] })
      .select(["id", "category", "text", "_score"])
      .limit(10)
      .toArray()) as Record<string, unknown>[];
    const ftsRows = summarizeSearch(ftsRaw);
    summary.ftsSearch = ftsRows;
    const ftsIds = ftsRows.map((row) => row.id).sort();
    checks.ftsQuery =
      ftsIds.join(",") === "close,exact,opposite" &&
      ftsRows.every((row) => typeof row.score === "number");
    if (!checks.ftsQuery) {
      failures.push(`unexpected FTS results: ${JSON.stringify(ftsRows)}`);
    }

    // Filtered FTS query.
    const filteredFtsRaw = (await table
      .query()
      .fullTextSearch("software", { columns: ["text"] })
      .where("category = 'Technology' AND publishedYear >= 2018")
      .select(["id", "category", "publishedYear", "_score"])
      .limit(10)
      .toArray()) as Record<string, unknown>[];
    const filteredFts = summarizeSearch(filteredFtsRaw);
    summary.filteredFtsSearch = filteredFts;
    const filteredFtsIds = filteredFtsRaw.map((row) => row.id).sort();
    checks.ftsFilter =
      filteredFtsIds.join(",") === "close,exact" &&
      filteredFtsRaw.every((row) => row.category === "Technology") &&
      filteredFtsRaw.every((row) => numberField(row, "publishedYear") >= 2018);
    if (!checks.ftsFilter) {
      failures.push(`FTS metadata filter failed: ${JSON.stringify(filteredFts)}`);
    }

    // Reopen from disk to verify persistence.
    const reopenedDb = await lancedb.connect(dir);
    const reopenedTable = await reopenedDb.openTable(TABLE_NAME);
    const reopenedCount = await reopenedTable.countRows();
    const reopenedFtsRaw = (await reopenedTable
      .query()
      .fullTextSearch("software", { columns: ["text"] })
      .select(["id", "_score"])
      .limit(10)
      .toArray()) as Record<string, unknown>[];
    const reopenedVectorRaw = (await (reopenedTable.search(QUERY_VECTOR) as lancedb.VectorQuery)
      .distanceType("cosine")
      .limit(1)
      .toArray()) as Record<string, unknown>[];
    summary.reopened = {
      rowCount: reopenedCount,
      ftsIds: reopenedFtsRaw.map((row) => row.id).sort(),
      topVectorId: reopenedVectorRaw[0]?.id ?? null,
    };
    checks.persistence =
      reopenedCount === ROWS.length &&
      reopenedFtsRaw.length === 3 &&
      reopenedVectorRaw[0]?.id === "exact";
    if (!checks.persistence) {
      failures.push(`persistence check failed: ${JSON.stringify(summary.reopened)}`);
    }
  } catch (error) {
    failures.push(
      error instanceof Error ? `${error.name}: ${error.message}` : String(error),
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }

  const ok = failures.length === 0;
  summary.ok = ok;
  summary.checks = checks;
  summary.failures = failures;
  console.log(JSON.stringify(summary, null, 2));
  return ok ? 0 : 1;
}

export {};

process.exit(await main());
