import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { validateCatalogSnapshot } from "../packages/ingestion/src/snapshot-validation";

async function main(): Promise<void> {
  const catalogDir = resolve(process.argv[2] ?? "data/catalog");
  const booksJson = await readFile(resolve(catalogDir, "books.json"), "utf8");
  const manifestJson = await readFile(
    resolve(catalogDir, "manifest.json"),
    "utf8"
  );
  const report = validateCatalogSnapshot({ booksJson, manifestJson });
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  if (!report.ok) {
    process.exitCode = 1;
  }
}

await main();
