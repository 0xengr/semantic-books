import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { GoogleBooksClient } from "./google-books";
import type { FetchLike } from "./http-cache";
import {
  buildManifest,
  serializeWorks,
  writeSnapshotAtomically,
  type IngestionManifest,
} from "./manifest";
import { OpenLibraryClient } from "./open-library";
import {
  createFixtureSources,
  ingestCatalog,
  type GoogleBooksSource,
  type IngestionFixtureData,
  type OpenLibrarySource,
} from "./orchestrator";

export type CliMode = "fixture" | "cache" | "live";

export interface CliArgs {
  mode: CliMode;
  fixturePath?: string;
  cacheDir: string;
  outDir: string;
  dryRun: boolean;
  timestamp?: string;
}

export interface CliDependencies {
  stdout?: (text: string) => void;
  fetchImpl?: FetchLike;
  minIntervalMs?: number;
}

export interface CliResult {
  mode: CliMode;
  dryRun: boolean;
  booksPath: string;
  manifestPath: string;
  worksCount: number;
  generatedAt: string;
  booksSha256: string;
  manifest: IngestionManifest;
}

export function parseCliArgs(argv: readonly string[]): CliArgs {
  let mode: CliMode | undefined;
  let fixturePath: string | undefined;
  let cacheDir = ".cache/raw";
  let outDir = "data/catalog";
  let dryRun = false;
  let timestamp: string | undefined;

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
      case "--mode": {
        const value = takeValue();
        if (value !== "fixture" && value !== "cache" && value !== "live") {
          throw new Error(`Invalid mode: ${value}`);
        }
        mode = value;
        break;
      }
      case "--fixture":
        fixturePath = takeValue();
        break;
      case "--cache-dir":
        cacheDir = takeValue();
        break;
      case "--out-dir":
        outDir = takeValue();
        break;
      case "--timestamp":
        timestamp = takeValue();
        break;
      case "--dry-run":
        if (inlineValue !== undefined) {
          throw new Error("--dry-run does not take a value");
        }
        dryRun = true;
        break;
      default:
        throw new Error(`Unknown argument: ${name}`);
    }
  }

  if (mode === undefined) {
    mode = fixturePath !== undefined ? "fixture" : "live";
  }
  if (mode === "fixture" && (fixturePath === undefined || fixturePath.trim() === "")) {
    throw new Error("--fixture is required in fixture mode");
  }

  return {
    mode,
    fixturePath,
    cacheDir,
    outDir,
    dryRun,
    timestamp,
  };
}

export async function runCli(
  argv: readonly string[],
  dependencies: CliDependencies = {}
): Promise<CliResult> {
  const args = parseCliArgs(argv);
  const booksPath = join(args.outDir, "books.json");
  const manifestPath = join(args.outDir, "manifest.json");
  const writeStdout =
    dependencies.stdout ??
    ((text: string) => {
      process.stdout.write(`${text}\n`);
    });

  const { openLibrary, googleBooks } = await createCliSources(
    args,
    dependencies
  );

  let timestamp = args.timestamp;
  if (timestamp === undefined) {
    timestamp =
      (await readExistingManifestTimestamp(manifestPath)) ??
      new Date().toISOString();
  }

  const result = await ingestCatalog({
    openLibrary,
    googleBooks,
    timestamp,
    detailPolicy: "search_first",
  });

  let manifest: IngestionManifest;
  if (args.dryRun) {
    manifest = buildManifest(result.manifest, serializeWorks(result.works));
  } else {
    const writeResult = await writeSnapshotAtomically({
      booksPath,
      manifestPath,
      works: result.works,
      manifest: result.manifest,
    });
    manifest = writeResult.manifest;
  }

  const summary = {
    mode: args.mode,
    dryRun: args.dryRun,
    booksPath,
    manifestPath,
    worksCount: result.works.length,
    counts: manifest.counts,
    generatedAt: manifest.generatedAt,
    booksSha256: manifest.checksums.booksJsonSha256,
  };
  writeStdout(JSON.stringify(summary, null, 2));

  return {
    ...summary,
    manifest,
  };
}

async function createCliSources(
  args: CliArgs,
  dependencies: CliDependencies
): Promise<{
  openLibrary: OpenLibrarySource;
  googleBooks: GoogleBooksSource;
}> {
  if (args.mode === "fixture") {
    const fixtureText = await readFile(args.fixturePath!, "utf8");
    let parsed: unknown;
    try {
      parsed = JSON.parse(fixtureText);
    } catch (error) {
      throw new Error(
        `Invalid fixture JSON: ${error instanceof Error ? error.message : String(error)}`
      );
    }
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      Array.isArray(parsed)
    ) {
      throw new Error("Fixture JSON must be an object");
    }
    return createFixtureSources(parsed as IngestionFixtureData);
  }

  if (args.mode === "cache") {
    const offlineFetch: FetchLike = async (url) => {
      throw new Error(`Cache miss in offline cache mode for ${url}`);
    };
    const common = {
      cacheDir: args.cacheDir,
      fetchImpl: offlineFetch,
      retries: 0,
      baseBackoffMs: 0,
      maxBackoffMs: 0,
      minIntervalMs: 0,
    };
    return {
      openLibrary: new OpenLibraryClient(common),
      googleBooks: new GoogleBooksClient(common),
    };
  }

  const liveOptions = {
    cacheDir: args.cacheDir,
    ...(dependencies.fetchImpl !== undefined
      ? { fetchImpl: dependencies.fetchImpl }
      : {}),
    ...(dependencies.minIntervalMs !== undefined
      ? { minIntervalMs: dependencies.minIntervalMs }
      : {}),
  };
  return {
    openLibrary: new OpenLibraryClient(liveOptions),
    googleBooks: new GoogleBooksClient(liveOptions),
  };
}

async function readExistingManifestTimestamp(
  manifestPath: string
): Promise<string | undefined> {
  try {
    const text = await readFile(manifestPath, "utf8");
    const parsed = JSON.parse(text) as { generatedAt?: unknown };
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      typeof parsed.generatedAt === "string" &&
      parsed.generatedAt.trim() !== ""
    ) {
      return parsed.generatedAt;
    }
  } catch {
    return undefined;
  }
  return undefined;
}

async function main(argv: readonly string[]): Promise<void> {
  try {
    await runCli(argv);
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
