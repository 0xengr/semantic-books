export interface TitleQuery {
  kind: "title";
  normalizedTitle: string;
}

export interface IsbnQuery {
  kind: "isbn";
  isbn10?: string;
  isbn13?: string;
  candidates: string[];
}

export type NormalizedExactQuery = TitleQuery | IsbnQuery;

export function normalizeTitle(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

export function normalizeExactQuery(rawQuery: string): NormalizedExactQuery | null {
  const trimmed = rawQuery.trim();
  if (trimmed === "") {
    return null;
  }

  const isbn = normalizeIsbnQuery(trimmed);
  if (isbn !== null) {
    return isbn;
  }

  return {
    kind: "title",
    normalizedTitle: normalizeTitle(trimmed),
  };
}

export function normalizeIsbnQuery(raw: string): IsbnQuery | null {
  const cleaned = raw.replace(/[\s-]/g, "").toUpperCase();

  if (isValidIsbn13(cleaned)) {
    const isbn10 = isbn13To10(cleaned);
    return {
      kind: "isbn",
      isbn13: cleaned,
      ...(isbn10 !== undefined ? { isbn10 } : {}),
      candidates: isbn10 !== undefined ? [cleaned, isbn10] : [cleaned],
    };
  }

  if (isValidIsbn10(cleaned)) {
    const isbn13 = isbn10To13(cleaned);
    return {
      kind: "isbn",
      isbn10: cleaned,
      ...(isbn13 !== undefined ? { isbn13 } : {}),
      candidates: isbn13 !== undefined ? [cleaned, isbn13] : [cleaned],
    };
  }

  return null;
}

function isbn10To13(isbn10: string): string | undefined {
  if (!isValidIsbn10(isbn10)) {
    return undefined;
  }
  const firstTwelve = `978${isbn10.slice(0, 9)}`;
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    const digit = Number(firstTwelve[index]);
    sum += digit * (index % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${firstTwelve}${checkDigit}`;
}

function isbn13To10(isbn13: string): string | undefined {
  if (!isValidIsbn13(isbn13) || !isbn13.startsWith("978")) {
    return undefined;
  }
  const firstNine = isbn13.slice(3, 12);
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    const digit = Number(firstNine[index]);
    sum += digit * (10 - index);
  }
  const remainder = (11 - (sum % 11)) % 11;
  const checkDigit = remainder === 10 ? "X" : String(remainder);
  return `${firstNine}${checkDigit}`;
}

function isValidIsbn10(isbn: string): boolean {
  if (!/^\d{9}[\dX]$/.test(isbn)) {
    return false;
  }
  let sum = 0;
  for (let index = 0; index < 10; index += 1) {
    const character = isbn[index]!;
    const digit = character === "X" ? 10 : Number(character);
    sum += (10 - index) * digit;
  }
  return sum % 11 === 0;
}

function isValidIsbn13(isbn: string): boolean {
  if (!/^\d{13}$/.test(isbn)) {
    return false;
  }
  let sum = 0;
  for (let index = 0; index < 13; index += 1) {
    const digit = Number(isbn[index]);
    sum += digit * (index % 2 === 0 ? 1 : 3);
  }
  return sum % 10 === 0;
}
