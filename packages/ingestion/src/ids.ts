import { createHash } from "node:crypto";

/**
 * Work IDs are deterministic:
 * - Open Library records use "ol-" + normalized Open Library work ID
 *   (for example, "ol-OL123W").
 * - Records without an Open Library work ID use "work-" + the first 16
 *   lowercase hex characters of SHA-256 over normalized title + first author.
 */
export const OPEN_LIBRARY_WORK_ID_PREFIX = "ol-";
export const FALLBACK_WORK_ID_PREFIX = "work-";
export const FALLBACK_WORK_ID_HASH_LENGTH = 16;

export interface WorkIdInput {
  openLibraryWorkId?: string;
  title: string;
  authors: readonly string[];
}

export function normalizeOpenLibraryWorkId(
  value: string
): string | undefined {
  const match = value.trim().match(/(OL\d+W)(?:\.json)?$/i);
  return match?.[1]?.toUpperCase();
}

export function createOpenLibraryWorkId(openLibraryWorkId: string): string {
  const normalized = normalizeOpenLibraryWorkId(openLibraryWorkId);
  if (normalized === undefined) {
    throw new Error(`Invalid Open Library work ID: ${openLibraryWorkId}`);
  }
  return `${OPEN_LIBRARY_WORK_ID_PREFIX}${normalized}`;
}

export function normalizeTitleKey(value: string): string {
  return normalizeMatchText(value);
}

export function normalizeAuthorKey(value: string): string {
  return normalizeMatchText(value);
}

export function createFallbackWorkId(
  title: string,
  firstAuthor: string
): string {
  const payload = `${normalizeTitleKey(title)}\n${normalizeAuthorKey(firstAuthor)}`;
  const hash = createHash("sha256").update(payload).digest("hex");
  return `${FALLBACK_WORK_ID_PREFIX}${hash.slice(
    0,
    FALLBACK_WORK_ID_HASH_LENGTH
  )}`;
}

export function createWorkId(input: WorkIdInput): string {
  if (input.openLibraryWorkId !== undefined) {
    const normalized = normalizeOpenLibraryWorkId(input.openLibraryWorkId);
    if (normalized !== undefined) {
      return `${OPEN_LIBRARY_WORK_ID_PREFIX}${normalized}`;
    }
  }
  return createFallbackWorkId(input.title, input.authors[0] ?? "");
}

function normalizeMatchText(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['\u2019]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}
