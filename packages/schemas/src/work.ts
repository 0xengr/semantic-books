import { z } from "zod";

const NonEmptyStringSchema = z.string().trim().min(1);

export const SourceNameSchema = z.enum(["open_library", "google_books"]);
export type SourceName = z.infer<typeof SourceNameSchema>;

export const EditionSchema = z.object({
  editionId: NonEmptyStringSchema,
  title: NonEmptyStringSchema.optional(),
  isbn10: z.array(NonEmptyStringSchema),
  isbn13: z.array(NonEmptyStringSchema),
  publisher: NonEmptyStringSchema.optional(),
  publishedDate: NonEmptyStringSchema.optional(),
  coverUrl: NonEmptyStringSchema.optional(),
  source: SourceNameSchema,
  sourceUrl: NonEmptyStringSchema.optional(),
});
export type Edition = z.infer<typeof EditionSchema>;

export const ProvenanceSchema = z.object({
  source: SourceNameSchema,
  sourceId: NonEmptyStringSchema,
  sourceUrl: NonEmptyStringSchema.optional(),
  fields: z.array(NonEmptyStringSchema),
  license: NonEmptyStringSchema.optional(),
  attribution: NonEmptyStringSchema.optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const WorkIdentifiersSchema = z.object({
  openLibraryWorkId: NonEmptyStringSchema.optional(),
  googleBooksId: NonEmptyStringSchema.optional(),
  internetArchiveId: NonEmptyStringSchema.optional(),
});
export type WorkIdentifiers = z.infer<typeof WorkIdentifiersSchema>;

export const WorkSchema = z.object({
  id: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  subtitle: NonEmptyStringSchema.optional(),
  authors: z.array(NonEmptyStringSchema).min(1),
  description: NonEmptyStringSchema,
  categories: z.array(NonEmptyStringSchema).max(3),
  subjects: z.array(NonEmptyStringSchema),
  keywords: z.array(NonEmptyStringSchema),
  publisher: NonEmptyStringSchema.optional(),
  publishedDate: NonEmptyStringSchema.optional(),
  publishedYear: z.number().int().min(1).max(9999).optional(),
  isbn10: z.array(NonEmptyStringSchema),
  isbn13: z.array(NonEmptyStringSchema),
  language: NonEmptyStringSchema,
  coverUrl: NonEmptyStringSchema.optional(),
  rating: z.number().min(0).max(5).optional(),
  ratingsCount: z.number().int().min(0).optional(),
  editions: z.array(EditionSchema),
  identifiers: WorkIdentifiersSchema,
  provenance: z.array(ProvenanceSchema),
  source: NonEmptyStringSchema,
  sourceUrl: NonEmptyStringSchema.optional(),
  license: NonEmptyStringSchema.optional(),
  attribution: NonEmptyStringSchema.optional(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type Work = z.infer<typeof WorkSchema>;

export const BookSummarySchema = z.object({
  id: NonEmptyStringSchema,
  title: NonEmptyStringSchema,
  authors: z.array(NonEmptyStringSchema).min(1),
  description: NonEmptyStringSchema,
  categories: z.array(NonEmptyStringSchema).max(3),
  coverUrl: NonEmptyStringSchema.optional(),
  rating: z.number().min(0).max(5).optional(),
  ratingsCount: z.number().int().min(0).optional(),
  publishedYear: z.number().int().min(1).max(9999).optional(),
});
export type BookSummary = z.infer<typeof BookSummarySchema>;
