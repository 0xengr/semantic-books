import { isDeepStrictEqual } from "node:util";
import {
  DOCUMENT_TEMPLATE_VERSION,
  QUERY_TEMPLATE_VERSION,
  computeEmbeddingInputHash,
  embedDocumentsInBatches,
  renderDocument,
  type BatchEmbeddingOptions,
  type EmbeddingProvider,
} from "@semantic-books/embeddings";
import type { Work } from "@semantic-books/schemas";
import { BookRepository } from "./repository";
import { createBookRow, type BookRow } from "./schema";

export interface BuildIndexOptions {
  dbPath: string;
  works: Work[];
  provider: EmbeddingProvider;
  batchSize?: number;
  documentTemplateVersion?: string;
  queryTemplateVersion?: string;
  now?: () => Date;
  onBatch?: BatchEmbeddingOptions["onBatch"];
}

export interface BuildIndexResult {
  totalWorks: number;
  embedded: number;
  skipped: number;
  metadataUpdated: number;
  rowsWritten: number;
  deletedRows: number;
  modelId: string;
  dimensions: number;
  documentTemplateVersion: string;
  queryTemplateVersion: string;
}

interface PendingWork {
  work: Work;
  normalizedTitle: string;
  renderedInput: string;
  inputHash: string;
}

const STORED_WORK_FIELDS = [
  "id",
  "title",
  "normalizedTitle",
  "subtitle",
  "authors",
  "description",
  "categories",
  "subjects",
  "keywords",
  "publisher",
  "publishedDate",
  "publishedYear",
  "isbn10",
  "isbn13",
  "language",
  "coverUrl",
  "rating",
  "ratingsCount",
  "editionsJson",
  "identifiersJson",
  "provenanceJson",
  "source",
  "sourceUrl",
  "license",
  "attribution",
  "createdAt",
  "updatedAt",
  "searchText",
  "embeddingQueryVersion",
] as const satisfies readonly (keyof BookRow)[];

export function normalizeTitleForIndex(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export async function buildIndex(
  options: BuildIndexOptions
): Promise<BuildIndexResult> {
  const { dbPath, works, provider } = options;
  const documentTemplateVersion =
    options.documentTemplateVersion ?? DOCUMENT_TEMPLATE_VERSION;
  const queryTemplateVersion =
    options.queryTemplateVersion ?? QUERY_TEMPLATE_VERSION;

  const existingRepository = await BookRepository.openExisting({
    dbPath,
    dimensions: provider.dimensions,
  });
  let existingRows: BookRow[] = [];
  if (existingRepository) {
    try {
      existingRows = await existingRepository.query();
    } finally {
      existingRepository.close();
    }
  }
  const existingById = new Map(existingRows.map((row) => [row.id, row]));

  const pending: PendingWork[] = [];
  const rowsToWrite: BookRow[] = [];
  let skipped = 0;

  for (const work of works) {
    const normalizedTitle = normalizeTitleForIndex(work.title);
    const renderedInput = renderDocument(work);
    const inputHash = computeEmbeddingInputHash({
      modelId: provider.modelId,
      templateVersion: documentTemplateVersion,
      renderedInput,
    });
    const existing = existingById.get(work.id);

    if (
      existing &&
      isEmbeddingUpToDate(
        existing,
        inputHash,
        provider,
        documentTemplateVersion
      )
    ) {
      skipped += 1;
      const preservedRow = createBookRow({
        work,
        normalizedTitle,
        embedding: existing.embedding,
        embeddingMetadata: {
          embeddingModel: existing.embeddingModel,
          embeddingDimension: existing.embeddingDimension,
          embeddingInputVersion: existing.embeddingInputVersion,
          embeddingQueryVersion: queryTemplateVersion,
          embeddingInputHash: existing.embeddingInputHash,
          embeddedAt: existing.embeddedAt,
        },
      });
      if (!sameStoredContent(existing, preservedRow)) {
        rowsToWrite.push(preservedRow);
      }
      continue;
    }

    pending.push({
      work,
      normalizedTitle,
      renderedInput,
      inputHash,
    });
  }

  let embedded = 0;
  if (pending.length > 0) {
    const results = await embedDocumentsInBatches(
      provider,
      pending.map((item) => item.renderedInput),
      documentTemplateVersion,
      {
        ...(options.batchSize !== undefined
          ? { batchSize: options.batchSize }
          : {}),
        ...(options.onBatch !== undefined ? { onBatch: options.onBatch } : {}),
      }
    );
    const embeddedAt = (options.now ?? (() => new Date()))().toISOString();

    for (let index = 0; index < pending.length; index += 1) {
      const item = pending[index]!;
      const result = results[index]!;
      rowsToWrite.push(
        createBookRow({
          work: item.work,
          normalizedTitle: item.normalizedTitle,
          embedding: result.embedding,
          embeddingMetadata: {
            embeddingModel: result.modelId,
            embeddingDimension: result.dimensions,
            embeddingInputVersion: result.templateVersion,
            embeddingQueryVersion: queryTemplateVersion,
            embeddingInputHash: item.inputHash,
            embeddedAt,
          },
        })
      );
      embedded += 1;
    }
  }

  const snapshotIds = new Set(works.map((work) => work.id));
  const staleIds = existingRows
    .filter((row) => !snapshotIds.has(row.id))
    .map((row) => row.id);

  const repository = await BookRepository.open({
    dbPath,
    dimensions: provider.dimensions,
  });
  try {
    if (staleIds.length > 0) {
      await repository.deleteByIds(staleIds);
    }
    if (rowsToWrite.length > 0) {
      await repository.upsert(rowsToWrite);
    }
    if (rowsToWrite.length > 0 || staleIds.length > 0) {
      await repository.refreshFtsIndex();
    } else {
      await repository.ensureFtsIndex();
    }
  } finally {
    repository.close();
  }

  return {
    totalWorks: works.length,
    embedded,
    skipped,
    metadataUpdated: rowsToWrite.length - embedded,
    rowsWritten: rowsToWrite.length,
    deletedRows: staleIds.length,
    modelId: provider.modelId,
    dimensions: provider.dimensions,
    documentTemplateVersion,
    queryTemplateVersion,
  };
}

function isEmbeddingUpToDate(
  row: BookRow,
  inputHash: string,
  provider: EmbeddingProvider,
  documentTemplateVersion: string
): boolean {
  return (
    row.embeddingInputHash === inputHash &&
    row.embeddingModel === provider.modelId &&
    row.embeddingDimension === provider.dimensions &&
    row.embeddingInputVersion === documentTemplateVersion &&
    row.embedding.length === provider.dimensions
  );
}

function sameStoredContent(existing: BookRow, desired: BookRow): boolean {
  return STORED_WORK_FIELDS.every((field) =>
    isDeepStrictEqual(existing[field], desired[field])
  );
}
