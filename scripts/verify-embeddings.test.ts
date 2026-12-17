import { describe, expect, test } from "bun:test";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { EmbeddingProvider } from "../packages/embeddings/src/index";
import type { Work } from "../packages/schemas/src/index";
import { runEmbedCli } from "./embed";
import { verifyEmbeddings } from "./verify-embeddings";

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

function makeFakeProvider(): EmbeddingProvider {
  return {
    modelId: "fake-embedding-8b",
    dimensions: 4,
    async embedDocuments(texts: string[], templateVersion: string) {
      return texts.map((text) => ({
        embedding: text.includes("Reliable") ? [3, 4, 0, 0] : [4, 3, 0, 0],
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
}

describe("verifyEmbeddings", () => {
  test("passes all checks against a fixture index and manifest", async () => {
    const dir = await mkdtemp(join(tmpdir(), "semantic-books-verify-"));
    try {
      const snapshotPath = join(dir, "books.json");
      const dbPath = join(dir, "lancedb");
      const manifestPath = join(dir, "embedding-manifest.json");
      await writeFile(
        snapshotPath,
        JSON.stringify([
          makeWork("work-1", "Reliable Software"),
          makeWork("work-2", "Garden Guide"),
        ]),
        "utf8"
      );
      await runEmbedCli(
        ["--snapshot", snapshotPath, "--db-path", dbPath],
        { provider: makeFakeProvider(), stdout: () => {} }
      );

      const report = await verifyEmbeddings({
        dbPath,
        manifestPath,
        snapshotPath,
      });

      expect(report.ok).toBe(true);
      expect(report.failures).toEqual([]);
      expect(report.checks.manifestMatchesIndex).toBe(true);
      expect(report.checks.snapshotCoverage).toBe(true);
      expect(report.checks.metadataConsistent).toBe(true);
      expect(report.checks.vectorsNormalized).toBe(true);
      expect(report.checks.identicalVectorSimilarity).toBe(true);
      expect(report.checks.similarityOrdering).toBe(true);
      expect(report.checks.similarityRange).toBe(true);
      expect(report.checks.fullTextSearch).toBe(true);
      expect(report.summary.storedRows).toBe(2);
      expect(report.summary.embeddedWorks).toBe(2);
      expect(report.summary.selfQuery.topId).toBe("work-1");
      expect(report.summary.selfQuery.topSimilarity).toBeCloseTo(1, 4);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
