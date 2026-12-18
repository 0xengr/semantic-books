import { describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const repoRoot = resolve(import.meta.dir, "..");
const entrypointPath = resolve(import.meta.dir, "docker-entrypoint.sh");

interface Harness {
  root: string;
  binDir: string;
  callsPath: string;
  snapshotPath: string;
  dbPath: string;
  failEmbed: boolean;
}

async function createHarness(options: { failEmbed?: boolean } = {}): Promise<Harness> {
  const root = await mkdtemp(join(tmpdir(), "docker-entrypoint-test-"));
  const binDir = join(root, "bin");
  const callsPath = join(root, "bun-calls.log");
  const snapshotPath = join(root, "data", "books.json");
  const dbPath = join(root, "lancedb");
  const failEmbed = options.failEmbed ?? false;

  await mkdir(binDir, { recursive: true });
  await mkdir(join(root, "data"), { recursive: true });
  await writeFile(snapshotPath, "[]\n");

  const fakeBun = `#!/usr/bin/env bash
set -euo pipefail
printf '%s\\n' "$*" >> "${callsPath}"
if [[ "$1" == *"embed.ts" ]]; then
  if [[ "${failEmbed ? "1" : "0"}" == "1" ]]; then
    echo "fake embedding failure" >&2
    exit 7
  fi
  mkdir -p "\${5}/books.lance"
fi
exit 0
`;
  await writeFile(join(binDir, "bun"), fakeBun);
  await chmod(join(binDir, "bun"), 0o755);

  return { root, binDir, callsPath, snapshotPath, dbPath, failEmbed };
}

async function runEntrypoint(
  harness: Harness,
  envOverrides: Record<string, string | undefined> = {}
): Promise<{ exitCode: number; stdout: string; stderr: string }> {
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "OPENCODE_API_KEY") {
      env[key] = value;
    }
  }
  Object.assign(env, {
    PATH: `${harness.binDir}:${env.PATH ?? ""}`,
    SNAPSHOT_PATH: harness.snapshotPath,
    LANCEDB_PATH: harness.dbPath,
  });
  for (const [key, value] of Object.entries(envOverrides)) {
    if (value === undefined) {
      delete env[key];
    } else {
      env[key] = value;
    }
  }

  const proc = Bun.spawn(["bash", entrypointPath], {
    cwd: repoRoot,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { exitCode, stdout, stderr };
}

async function readCalls(harness: Harness): Promise<string[]> {
  try {
    const text = await readFile(harness.callsPath, "utf8");
    return text.split("\n").filter((line) => line !== "");
  } catch {
    return [];
  }
}

describe("docker-entrypoint.sh", () => {
  test("fails fast with a clear log when OPENCODE_API_KEY is missing", async () => {
    const harness = await createHarness();

    const result = await runEntrypoint(harness);

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("OPENCODE_API_KEY");
    expect(result.stderr).toContain("required");
    expect(await readCalls(harness)).toEqual([]);
  });

  test("treats a whitespace-only OPENCODE_API_KEY as missing", async () => {
    const harness = await createHarness();

    const result = await runEntrypoint(harness, { OPENCODE_API_KEY: "   " });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("OPENCODE_API_KEY");
    expect(await readCalls(harness)).toEqual([]);
  });

  test("builds the LanceDB index from the snapshot when the volume is empty, then starts the API", async () => {
    const harness = await createHarness();
    const secret = "test-secret-key-not-for-logs";

    const result = await runEntrypoint(harness, {
      OPENCODE_API_KEY: secret,
    });

    expect(result.exitCode).toBe(0);
    const calls = await readCalls(harness);
    expect(calls).toEqual([
      `scripts/embed.ts --snapshot ${harness.snapshotPath} --db-path ${harness.dbPath}`,
      "apps/api/src/index.ts",
    ]);
    expect(result.stderr).toContain("building");
    expect(`${result.stdout}${result.stderr}`).not.toContain(secret);
  });

  test("reuses an existing LanceDB index without rebuilding", async () => {
    const harness = await createHarness();
    await mkdir(join(harness.dbPath, "books.lance"), { recursive: true });

    const result = await runEntrypoint(harness, {
      OPENCODE_API_KEY: "test-secret-key-not-for-logs",
    });

    expect(result.exitCode).toBe(0);
    expect(await readCalls(harness)).toEqual(["apps/api/src/index.ts"]);
    expect(result.stderr).toContain("Reusing existing LanceDB index");
  });

  test("fails when the snapshot is missing and no index exists", async () => {
    const harness = await createHarness();
    const missingSnapshot = join(harness.root, "missing-books.json");

    const result = await runEntrypoint(harness, {
      OPENCODE_API_KEY: "test-secret-key-not-for-logs",
      SNAPSHOT_PATH: missingSnapshot,
    });

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("snapshot");
    expect(await readCalls(harness)).toEqual([]);
  });

  test("does not start the API when index building fails", async () => {
    const harness = await createHarness({ failEmbed: true });

    const result = await runEntrypoint(harness, {
      OPENCODE_API_KEY: "test-secret-key-not-for-logs",
    });

    expect(result.exitCode).toBe(7);
    expect(await readCalls(harness)).toEqual([
      `scripts/embed.ts --snapshot ${harness.snapshotPath} --db-path ${harness.dbPath}`,
    ]);
  });
});
