import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EmbeddingProvider } from "../packages/embeddings/src/index";
import { BookRepository } from "../packages/engine/src/index";
import type { Work } from "../packages/schemas/src/index";
import { runEmbedCli } from "./embed";

function makeWork(id: string, title: string): Work {
  return {
    id,
    title,
    authors: ["Ada Lovelace"],
    description: `${title} description.`,
    categories: ["Technology"],
    subjects: ["Software Engineering"],
    keywords: [],
    isbn10: [],
    isbn13: [],
    language: "en",
    editions: [],
    identifiers: {},
    provenance: [],
    source: "open_library",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
  };
}

function makeFakeProvider(): {
  provider: EmbeddingProvider;
  calls: number;
} {
  const state = { calls: 0 };
  const provider: EmbeddingProvider = {
    modelId: "fake-embedding-8b",
    dimensions: 4,
    async embedDocuments(texts: string[], templateVersion: string) {
      state.calls += 1;
      return texts.map(() => ({
        embedding: [3, 4, 0, 0],
        modelId: "fake-embedding-8b",
        dimensions: 4,
        templateVersion,
      }));
    },
    async embedQuery(text: string, templateVersion: string) {
      return {
        embedding: [3, 4, 0, 0],
        modelId: "fake-embedding-8b",
        dimensions: 4,
        templateVersion,
      };
    },
  };
  return { provider, get calls() {
    return state.calls;
  } } as {
    provider: EmbeddingProvider;
    calls: number;
  };
}

async function withTempDir(
  run: (dir: string) => Promise<void>
): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "semantic-books-embed-cli-"));
  try {
    await run(dir);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

describe("embed CLI", () => {
  test("builds from a snapshot with a fake provider and is a no-op on rerun", async () => {
    await withTempDir(async (dir) => {
      const snapshotPath = join(dir, "books.json");
      const dbPath = join(dir, "lancedb");
      await writeFile(
        snapshotPath,
        JSON.stringify([
          makeWork("work-1", "Reliable Software"),
          makeWork("work-2", "Garden Guide"),
        ]),
        "utf8"
      );
      const fake = makeFakeProvider();
      const outputs: string[] = [];

      const first = await runEmbedCli(
        [
          "--snapshot",
          snapshotPath,
          "--db-path",
          dbPath,
          "--batch-size",
          "2",
        ],
        { provider: fake.provider, stdout: (text) => outputs.push(text) }
      );

      expect(first.embedded).toBe(2);
      expect(first.rowsWritten).toBe(2);
      expect(fake.calls).toBe(1);
      expect(JSON.parse(outputs[0]!)).toMatchObject({
        embedded: 2,
        snapshotPath,
        dbPath,
        modelId: "fake-embedding-8b",
        dimensions: 4,
      });

      const second = await runEmbedCli(
        ["--snapshot", snapshotPath, "--db-path", dbPath],
        { provider: fake.provider, stdout: (text) => outputs.push(text) }
      );

      expect(second.embedded).toBe(0);
      expect(second.skipped).toBe(2);
      expect(second.rowsWritten).toBe(0);
      expect(fake.calls).toBe(1);
      expect(JSON.parse(outputs[1]!)).toMatchObject({
        embedded: 0,
        skipped: 2,
        rowsWritten: 0,
      });

      const repository = await BookRepository.openExisting({ dbPath });
      expect(await repository?.countRows()).toBe(2);
      repository?.close();
    });
  });

  test("fails clearly when OPENCODE_API_KEY is missing without creating an index", async () => {
    await withTempDir(async (dir) => {
      const snapshotPath = join(dir, "books.json");
      const dbPath = join(dir, "lancedb");
      await writeFile(
        snapshotPath,
        JSON.stringify([makeWork("work-1", "Reliable Software")]),
        "utf8"
      );
      const previousKey = process.env.OPENCODE_API_KEY;
      delete process.env.OPENCODE_API_KEY;
      try {
        await expect(
          runEmbedCli(["--snapshot", snapshotPath, "--db-path", dbPath], {
            stdout: () => {},
          })
        ).rejects.toThrow("OPENCODE_API_KEY");
        expect(await BookRepository.openExisting({ dbPath })).toBeNull();
      } finally {
        if (previousKey === undefined) {
          delete process.env.OPENCODE_API_KEY;
        } else {
          process.env.OPENCODE_API_KEY = previousKey;
        }
      }
    });
  });
});
