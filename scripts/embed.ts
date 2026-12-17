#!/usr/bin/env bun
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  DEFAULT_EMBEDDING_BATCH_SIZE,
  OpenCodeGoEmbeddingProvider,
  type EmbeddingProvider,
} from "../packages/embeddings/src/index";
import {
  BookRepository,
  buildIndex,
  type BuildIndexResult,
} from "../packages/engine/src/index";
import { WorkSchema, type Work } from "../packages/schemas/src/index";

export interface EmbedCliArgs {
  snapshotPath: string;
  dbPath: string;
  batchSize: number;
}

export interface EmbedCliDependencies {
  provider?: EmbeddingProvider;
  stdout?: (text: string) => void;
  now?: () => Date;
}

export interface EmbedCliResult extends BuildIndexResult {
  snapshotPath: string;
  dbPath: string;
  manifestPath: string;
}

export interface EmbeddingManifest {
  schemaVersion: 1;
  snapshotPath: string;
  counts: {
    works: number;
    storedRows: number;
    embeddedWorks: number;
  };
  modelId: string;
  dimensions: number;
  documentTemplateVersion: string;
  queryTemplateVersion: string;
  checksums: {
    algorithm: "sha256";
    booksJsonSha256: string;
    embeddingInputHashesSha256: string;
  };
}

export interface WriteEmbeddingManifestInput {
  snapshotPath: string;
  manifestPath: string;
  dbPath: string;
  expectedWorks: number;
  result: BuildIndexResult;
}

export async function writeEmbeddingManifest(
  input: WriteEmbeddingManifestInput
): Promise<EmbeddingManifest> {
  const repository = await BookRepository.openExisting({
    dbPath: input.dbPath,
    dimensions: input.result.dimensions,
  });
  if (!repository) {
    throw new Error(
      `Cannot write embedding manifest: no index exists at ${input.dbPath}`
    );
  }

  let rows;
  try {
    rows = await repository.query();
  } finally {
    repository.close();
  }
  if (rows.length !== input.expectedWorks) {
    throw new Error(
      `Embedding manifest row count ${rows.length} does not match snapshot work count ${input.expectedWorks}`
    );
  }

  const snapshotBytes = await readFile(input.snapshotPath);
  const booksJsonSha256 = createHash("sha256")
    .update(snapshotBytes)
    .digest("hex");
  const embeddingInputHashesSha256 = createHash("sha256")
    .update(
      rows
        .map((row) => `${row.id}:${row.embeddingInputHash}`)
        .sort()
        .join("\n")
    )
    .digest("hex");
  const embeddedWorks = rows.filter(
    (row) =>
      row.embedding.length === input.result.dimensions &&
      row.embeddingInputHash.trim() !== ""
  ).length;

  const manifest: EmbeddingManifest = {
    schemaVersion: 1,
    snapshotPath: input.snapshotPath,
    counts: {
      works: input.expectedWorks,
      storedRows: rows.length,
      embeddedWorks,
    },
    modelId: input.result.modelId,
    dimensions: input.result.dimensions,
    documentTemplateVersion: input.result.documentTemplateVersion,
    queryTemplateVersion: input.result.queryTemplateVersion,
    checksums: {
      algorithm: "sha256",
      booksJsonSha256,
      embeddingInputHashesSha256,
    },
  };
  await writeFile(
    input.manifestPath,
    `${JSON.stringify(manifest, null, 2)}\n`,
    "utf8"
  );
  return manifest;
}

export function parseEmbedCliArgs(argv: readonly string[]): EmbedCliArgs {
  let snapshotPath = "data/catalog/books.json";
  let dbPath = ".data/lancedb";
  let batchSize = DEFAULT_EMBEDDING_BATCH_SIZE;

  const args = [...argv];
  for (let index = 0; index < args.length; index += 1) {
    const raw = args[index]!;
    if (!raw.startsWith("--")) {
      throw new Error(`Unexpected argument: ${raw}`);
    }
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
      case "--snapshot":
        snapshotPath = takeValue();
        break;
      case "--db-path":
        dbPath = takeValue();
        break;
      case "--batch-size": {
        const value = Number(takeValue());
        if (!Number.isInteger(value) || value <= 0) {
          throw new Error("--batch-size must be a positive integer");
        }
        batchSize = value;
        break;
      }
      default:
        throw new Error(`Unknown argument: ${name}`);
    }
  }

  return { snapshotPath, dbPath, batchSize };
}

export async function loadWorksSnapshot(path: string): Promise<Work[]> {
  const text = await readFile(path, "utf8");
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Invalid snapshot JSON at ${path}: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
  const result = WorkSchema.array().safeParse(parsed);
  if (!result.success) {
    const issue = result.error.issues[0];
    const location = issue?.path.join(".") ?? "snapshot";
    throw new Error(
      `Invalid snapshot at ${path} (${location}): ${
        issue?.message ?? "validation failed"
      }`
    );
  }
  return result.data;
}

function createProviderFromEnv(): OpenCodeGoEmbeddingProvider {
  const dimensionsRaw = process.env.OPENCODE_EMBEDDING_DIMENSIONS;
  let dimensions: number | undefined;
  if (dimensionsRaw !== undefined && dimensionsRaw.trim() !== "") {
    dimensions = Number(dimensionsRaw);
    if (!Number.isInteger(dimensions) || dimensions <= 0) {
      throw new Error("OPENCODE_EMBEDDING_DIMENSIONS must be a positive integer");
    }
  }
  return new OpenCodeGoEmbeddingProvider({
    ...(process.env.OPENCODE_EMBEDDINGS_URL
      ? { endpoint: process.env.OPENCODE_EMBEDDINGS_URL }
      : {}),
    ...(process.env.OPENCODE_EMBEDDING_MODEL
      ? { modelId: process.env.OPENCODE_EMBEDDING_MODEL }
      : {}),
    ...(dimensions !== undefined ? { dimensions } : {}),
  });
}

export async function runEmbedCli(
  argv: readonly string[],
  dependencies: EmbedCliDependencies = {}
): Promise<EmbedCliResult> {
  const args = parseEmbedCliArgs(argv);
  const provider =
    dependencies.provider ?? createProviderFromEnv();
  const works = await loadWorksSnapshot(args.snapshotPath);
  const result = await buildIndex({
    dbPath: args.dbPath,
    works,
    provider,
    batchSize: args.batchSize,
    ...(dependencies.now !== undefined ? { now: dependencies.now } : {}),
  });
  const manifestPath = join(
    dirname(args.snapshotPath),
    "embedding-manifest.json"
  );
  await writeEmbeddingManifest({
    snapshotPath: args.snapshotPath,
    manifestPath,
    dbPath: args.dbPath,
    expectedWorks: works.length,
    result,
  });
  const output: EmbedCliResult = {
    ...result,
    snapshotPath: args.snapshotPath,
    dbPath: args.dbPath,
    manifestPath,
  };
  const writeStdout =
    dependencies.stdout ??
    ((text: string) => {
      process.stdout.write(`${text}\n`);
    });
  writeStdout(JSON.stringify(output, null, 2));
  return output;
}

async function main(argv: readonly string[]): Promise<void> {
  try {
    await runEmbedCli(argv);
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
