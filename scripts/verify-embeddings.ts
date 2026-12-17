#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { BookRepository, type BookRow } from "../packages/engine/src/index";
import { loadWorksSnapshot, type EmbeddingManifest } from "./embed";

export interface VerifyEmbeddingsOptions {
  dbPath?: string;
  manifestPath?: string;
  snapshotPath?: string;
  normTolerance?: number;
  similarityTolerance?: number;
}

export interface VerifyEmbeddingsReport {
  ok: boolean;
  dbPath: string;
  manifestPath: string;
  snapshotPath: string;
  checks: {
    manifestMatchesIndex: boolean;
    snapshotCoverage: boolean;
    metadataConsistent: boolean;
    vectorsNormalized: boolean;
    identicalVectorSimilarity: boolean;
    similarityOrdering: boolean;
    similarityRange: boolean;
    fullTextSearch: boolean;
  };
  summary: {
    storedRows: number;
    snapshotWorks: number;
    embeddedWorks: number;
    normMin: number;
    normMax: number;
    maxNormDeviation: number;
    selfQuery: {
      id: string;
      topId: string | null;
      topSimilarity: number | null;
      similarities: number[];
    };
    fts: {
      query: string;
      hitCount: number;
      topId: string | null;
      topScore: number | null;
    };
  };
  failures: string[];
}

async function readManifest(path: string): Promise<EmbeddingManifest> {
  const text = await readFile(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error(`Embedding manifest at ${path} is not valid JSON`);
  }
  if (typeof parsed !== "object" || parsed === null) {
    throw new Error(`Embedding manifest at ${path} must be an object`);
  }
  const manifest = parsed as Partial<EmbeddingManifest>;
  if (
    manifest.schemaVersion !== 1 ||
    typeof manifest.snapshotPath !== "string" ||
    typeof manifest.modelId !== "string" ||
    typeof manifest.dimensions !== "number" ||
    typeof manifest.documentTemplateVersion !== "string" ||
    typeof manifest.queryTemplateVersion !== "string" ||
    typeof manifest.counts !== "object" ||
    manifest.counts === null ||
    typeof manifest.checksums !== "object" ||
    manifest.checksums === null
  ) {
    throw new Error(`Embedding manifest at ${path} is missing required fields`);
  }
  return manifest as EmbeddingManifest;
}

export async function verifyEmbeddings(
  options: VerifyEmbeddingsOptions = {}
): Promise<VerifyEmbeddingsReport> {
  const dbPath = options.dbPath ?? ".data/lancedb";
  const manifestPath =
    options.manifestPath ?? "data/catalog/embedding-manifest.json";
  const normTolerance = options.normTolerance ?? 1e-4;
  const similarityTolerance = options.similarityTolerance ?? 1e-3;

  const manifest = await readManifest(manifestPath);
  const snapshotPath = options.snapshotPath ?? manifest.snapshotPath;
  const works = await loadWorksSnapshot(snapshotPath);
  const repository = await BookRepository.openExisting({
    dbPath,
    dimensions: manifest.dimensions,
  });
  if (!repository) {
    throw new Error(`No embedding index exists at ${dbPath}`);
  }

  let rows: BookRow[];
  try {
    rows = await repository.query();

    const checks: VerifyEmbeddingsReport["checks"] = {
      manifestMatchesIndex: false,
      snapshotCoverage: false,
      metadataConsistent: false,
      vectorsNormalized: false,
      identicalVectorSimilarity: false,
      similarityOrdering: false,
      similarityRange: false,
      fullTextSearch: false,
    };
    const failures: string[] = [];

    const snapshotBytes = await readFile(snapshotPath);
    const snapshotSha256 = createHash("sha256")
      .update(snapshotBytes)
      .digest("hex");
    const inputHashesSha256 = createHash("sha256")
      .update(
        rows
          .map((row) => `${row.id}:${row.embeddingInputHash}`)
          .sort()
          .join("\n")
      )
      .digest("hex");
    const embeddedWorks = rows.filter(
      (row) =>
        row.embedding.length === manifest.dimensions &&
        row.embeddingInputHash.trim() !== ""
    ).length;
    checks.manifestMatchesIndex =
      rows.length === manifest.counts.storedRows &&
      works.length === manifest.counts.works &&
      embeddedWorks === manifest.counts.embeddedWorks &&
      snapshotSha256 === manifest.checksums.booksJsonSha256 &&
      inputHashesSha256 === manifest.checksums.embeddingInputHashesSha256 &&
      rows.every(
        (row) =>
          row.embeddingModel === manifest.modelId &&
          row.embeddingDimension === manifest.dimensions &&
          row.embeddingInputVersion === manifest.documentTemplateVersion &&
          row.embeddingQueryVersion === manifest.queryTemplateVersion
      );
    if (!checks.manifestMatchesIndex) {
      failures.push("Index rows or checksums do not match the embedding manifest");
    }

    const snapshotIds = new Set(works.map((work) => work.id));
    const rowIds = new Set(rows.map((row) => row.id));
    checks.snapshotCoverage =
      snapshotIds.size === works.length &&
      rowIds.size === rows.length &&
      snapshotIds.size === rowIds.size &&
      [...snapshotIds].every((id) => rowIds.has(id));
    if (!checks.snapshotCoverage) {
      failures.push("Stored rows do not exactly cover snapshot work IDs");
    }

    const metadataProblems = rows.filter(
      (row) =>
        row.embeddingModel !== manifest.modelId ||
        row.embeddingDimension !== manifest.dimensions ||
        row.embeddingInputVersion !== manifest.documentTemplateVersion ||
        row.embeddingQueryVersion !== manifest.queryTemplateVersion ||
        row.embedding.length !== manifest.dimensions ||
        !/^[0-9a-f]{64}$/.test(row.embeddingInputHash) ||
        Number.isNaN(Date.parse(row.embeddedAt))
    );
    checks.metadataConsistent = metadataProblems.length === 0;
    if (!checks.metadataConsistent) {
      failures.push(
        `${metadataProblems.length} rows have missing or inconsistent embedding metadata`
      );
    }

    let normMin = Number.POSITIVE_INFINITY;
    let normMax = Number.NEGATIVE_INFINITY;
    let maxNormDeviation = 0;
    let invalidVectorRows = 0;
    for (const row of rows) {
      let sumOfSquares = 0;
      let invalid = row.embedding.length !== manifest.dimensions;
      for (const value of row.embedding) {
        if (!Number.isFinite(value)) {
          invalid = true;
          break;
        }
        sumOfSquares += value * value;
      }
      const norm = Math.sqrt(sumOfSquares);
      if (!Number.isFinite(norm) || norm === 0) {
        invalid = true;
      } else {
        normMin = Math.min(normMin, norm);
        normMax = Math.max(normMax, norm);
        maxNormDeviation = Math.max(maxNormDeviation, Math.abs(norm - 1));
      }
      if (invalid) {
        invalidVectorRows += 1;
      }
    }
    if (rows.length === 0) {
      normMin = 0;
      normMax = 0;
    }
    checks.vectorsNormalized =
      rows.length > 0 &&
      invalidVectorRows === 0 &&
      maxNormDeviation <= normTolerance;
    if (!checks.vectorsNormalized) {
      failures.push(
        `Vectors failed normalization check (invalid rows: ${invalidVectorRows}, max norm deviation: ${maxNormDeviation})`
      );
    }

    const sortedRows = [...rows].sort((left, right) =>
      left.id.localeCompare(right.id)
    );
    const sample = sortedRows[0];
    let selfQuery: VerifyEmbeddingsReport["summary"]["selfQuery"] = {
      id: "",
      topId: null,
      topSimilarity: null,
      similarities: [],
    };
    let ftsSummary: VerifyEmbeddingsReport["summary"]["fts"] = {
      query: "",
      hitCount: 0,
      topId: null,
      topScore: null,
    };

    if (sample) {
      const hits = await repository.vectorSearch(sample.embedding, {
        limit: Math.min(10, rows.length),
      });
      const top = hits[0];
      selfQuery = {
        id: sample.id,
        topId: top?.row.id ?? null,
        topSimilarity: top?.similarity ?? null,
        similarities: hits.map((hit) => hit.similarity),
      };
      checks.identicalVectorSimilarity =
        top !== undefined &&
        top.row.id === sample.id &&
        Math.abs(top.similarity - 1) <= similarityTolerance;
      if (!checks.identicalVectorSimilarity) {
        failures.push(
          `Identical-vector search did not return the source row at similarity ~1 (top: ${top?.row.id ?? "none"}, similarity: ${top?.similarity ?? "none"})`
        );
      }
      checks.similarityOrdering = hits.every(
        (hit, index) =>
          index === 0 || hit.similarity <= hits[index - 1]!.similarity + 1e-9
      );
      if (!checks.similarityOrdering) {
        failures.push("Vector search similarities are not ordered descending");
      }
      checks.similarityRange = hits.every(
        (hit) =>
          hit.similarity >= -1 - similarityTolerance &&
          hit.similarity <= 1 + similarityTolerance
      );
      if (!checks.similarityRange) {
        failures.push("Vector search similarities are outside [-1, 1]");
      }

      const ftsQuery =
        `${sample.title} ${sample.description}`
          .split(/[^\p{L}\p{N}]+/u)
          .find((token) => token.length >= 4) ?? sample.title.trim();
      ftsSummary.query = ftsQuery;
      if (ftsQuery !== "") {
        const ftsHits = await repository.fullTextSearch(ftsQuery, {
          limit: 5,
        });
        ftsSummary = {
          query: ftsQuery,
          hitCount: ftsHits.length,
          topId: ftsHits[0]?.row.id ?? null,
          topScore: ftsHits[0]?.score ?? null,
        };
        checks.fullTextSearch =
          ftsHits.length > 0 &&
          ftsHits.every(
            (hit) => typeof hit.score === "number" && Number.isFinite(hit.score)
          );
      }
      if (!checks.fullTextSearch) {
        failures.push("Full-text search did not return scored results");
      }
    } else {
      failures.push("Index contains no rows to verify");
    }

    return {
      ok: failures.length === 0,
      dbPath,
      manifestPath,
      snapshotPath,
      checks,
      summary: {
        storedRows: rows.length,
        snapshotWorks: works.length,
        embeddedWorks,
        normMin,
        normMax,
        maxNormDeviation,
        selfQuery,
        fts: ftsSummary,
      },
      failures,
    };
  } finally {
    repository.close();
  }
}

function parseArgs(argv: readonly string[]): VerifyEmbeddingsOptions {
  const options: VerifyEmbeddingsOptions = {};
  const args = [...argv];
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index]!;
    const equalsIndex = raw.indexOf("=");
    const name = equalsIndex === -1 ? raw : raw.slice(0, equalsIndex);
    const inlineValue =
      equalsIndex === -1 ? undefined : raw.slice(equalsIndex + 1);
    const takeValue = (): string => {
      if (inlineValue !== undefined) {
        return inlineValue;
      }
      index += 1;
      const value = args[index];
      if (value === undefined) {
        throw new Error(`Missing value for ${name}`);
      }
      return value;
    };
    switch (name) {
      case "--db-path":
        options.dbPath = takeValue();
        break;
      case "--manifest":
        options.manifestPath = takeValue();
        break;
      case "--snapshot":
        options.snapshotPath = takeValue();
        break;
      default:
        throw new Error(`Unknown argument: ${name}`);
    }
  }
  return options;
}

async function main(argv: readonly string[]): Promise<void> {
  try {
    const report = await verifyEmbeddings(parseArgs(argv));
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
    if (!report.ok) {
      process.exitCode = 1;
    }
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  void main(process.argv.slice(2));
}
