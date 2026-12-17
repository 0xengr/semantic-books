import { describe, expect, test } from "bun:test";
import type { Edition, Work } from "@semantic-books/schemas";
import { dedupeWorks } from "./dedupe";
import {
  createFallbackWorkId,
  createOpenLibraryWorkId,
  createWorkId,
  normalizeAuthorKey,
  normalizeOpenLibraryWorkId,
  normalizeTitleKey,
} from "./ids";
import type { NormalizedWorkDraft } from "./normalize";

describe("deterministic work IDs", () => {
  test("builds Open Library work IDs from raw, path, and URL forms", () => {
    expect(createOpenLibraryWorkId("OL123W")).toBe("ol-OL123W");
    expect(createOpenLibraryWorkId("/works/OL123W")).toBe("ol-OL123W");
    expect(
      createOpenLibraryWorkId("https://openlibrary.org/works/OL123W.json")
    ).toBe("ol-OL123W");
    expect(normalizeOpenLibraryWorkId("/works/OL123W.json")).toBe("OL123W");
    expect(normalizeOpenLibraryWorkId("not-a-work")).toBeUndefined();
    expect(() => createOpenLibraryWorkId("not-a-work")).toThrow();
  });

  test("uses the Open Library ID when present, otherwise a deterministic hash fallback", () => {
    expect(
      createWorkId({
        openLibraryWorkId: "/works/OL123W",
        title: "Any Title",
        authors: ["Any Author"],
      })
    ).toBe("ol-OL123W");

    const fallback = createWorkId({
      title: "  The   Hobbit! ",
      authors: ["J.R.R. Tolkien", "Second Author"],
    });
    expect(fallback).toMatch(/^work-[0-9a-f]{16}$/);
    expect(fallback).toBe(
      createFallbackWorkId("The Hobbit!", "J.R.R. Tolkien")
    );
  });

  test("normalizes title and first author keys so hash fallback IDs are stable", () => {
    expect(normalizeTitleKey("The Hobbit: There & Back!")).toBe(
      "the hobbit there and back"
    );
    expect(normalizeAuthorKey("  J.R.R.   Tolkien ")).toBe("j r r tolkien");

    const first = createFallbackWorkId(
      "The Hobbit: There & Back!",
      "J.R.R. Tolkien"
    );
    const second = createFallbackWorkId(
      "the hobbit there and back",
      "j r r tolkien"
    );
    expect(second).toBe(first);
    expect(createFallbackWorkId("The Hobbit", "J.R.R. Tolkien")).not.toBe(
      first
    );
    expect(createFallbackWorkId("The Hobbit", "Another Author")).not.toBe(
      first
    );
  });
});
