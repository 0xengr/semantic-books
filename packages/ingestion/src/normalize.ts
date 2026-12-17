import { normalizeTermKey } from "./taxonomy";

export interface NormalizedIsbn {
  isbn10?: string;
  isbn13?: string;
}

export function normalizeText(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

export function cleanDescription(raw: unknown): string {
  const text = extractDescriptionText(raw);
  if (text === "") {
    return "";
  }

  const withoutMarkup = text
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<(script|style)\b[^>]*>[\s\S]*$/gi, " ")
    .replace(/<[^>]*>/g, " ");

  return decodeHtmlEntities(withoutMarkup).replace(/\s+/g, " ").trim();
}

export function normalizeSubjects(
  values: readonly string[] | null | undefined
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  for (const value of values ?? []) {
    const cleaned = normalizeText(value);
    if (cleaned === "") {
      continue;
    }
    const key = cleaned.toLowerCase();
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}

export function deriveKeywords(
  subjects: readonly string[],
  sourceKeywords: readonly string[] = []
): string[] {
  const result: string[] = [];
  const seen = new Set<string>();

  const addTerms = (raw: string): void => {
    const segments = raw.split(/\s+--\s+|\s*\/\s*|\s*;\s*/);
    for (const segment of segments) {
      const normalized = normalizeTermKey(segment);
      if (normalized === "" || seen.has(normalized)) {
        continue;
      }
      seen.add(normalized);
      result.push(normalized);
    }
  };

  for (const subject of subjects) {
    addTerms(subject);
  }
  for (const keyword of sourceKeywords) {
    addTerms(keyword);
  }

  return result;
}

export function isbn10To13(isbn10: string): string | undefined {
  const normalized = cleanIsbn(isbn10);
  if (!isValidIsbn10(normalized)) {
    return undefined;
  }
  const firstTwelve = `978${normalized.slice(0, 9)}`;
  let sum = 0;
  for (let index = 0; index < 12; index += 1) {
    const digit = Number(firstTwelve[index]);
    sum += digit * (index % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return `${firstTwelve}${checkDigit}`;
}

export function isbn13To10(isbn13: string): string | undefined {
  const normalized = cleanIsbn(isbn13);
  if (!isValidIsbn13(normalized) || !normalized.startsWith("978")) {
    return undefined;
  }
  const firstNine = normalized.slice(3, 12);
  let sum = 0;
  for (let index = 0; index < 9; index += 1) {
    const digit = Number(firstNine[index]);
    sum += digit * (10 - index);
  }
  const remainder = (11 - (sum % 11)) % 11;
  const checkDigit = remainder === 10 ? "X" : String(remainder);
  return `${firstNine}${checkDigit}`;
}

export function normalizeIsbn(raw: string): NormalizedIsbn {
  const normalized = cleanIsbn(raw);
  if (isValidIsbn13(normalized)) {
    const result: NormalizedIsbn = { isbn13: normalized };
    const isbn10 = isbn13To10(normalized);
    if (isbn10 !== undefined) {
      result.isbn10 = isbn10;
    }
    return result;
  }
  if (isValidIsbn10(normalized)) {
    const isbn13 = isbn10To13(normalized);
    const result: NormalizedIsbn = { isbn10: normalized };
    if (isbn13 !== undefined) {
      result.isbn13 = isbn13;
    }
    return result;
  }
  return {};
}

export function normalizeIsbnList(rawValues: readonly string[]): {
  isbn10: string[];
  isbn13: string[];
} {
  const isbn10: string[] = [];
  const isbn13: string[] = [];
  const seen10 = new Set<string>();
  const seen13 = new Set<string>();

  for (const raw of rawValues) {
    const normalized = normalizeIsbn(raw);
    if (normalized.isbn10 !== undefined && !seen10.has(normalized.isbn10)) {
      seen10.add(normalized.isbn10);
      isbn10.push(normalized.isbn10);
    }
    if (normalized.isbn13 !== undefined && !seen13.has(normalized.isbn13)) {
      seen13.add(normalized.isbn13);
      isbn13.push(normalized.isbn13);
    }
  }

  return { isbn10, isbn13 };
}

function extractDescriptionText(raw: unknown): string {
  if (typeof raw === "string") {
    return raw;
  }
  if (
    typeof raw === "object" &&
    raw !== null &&
    "value" in raw &&
    typeof (raw as { value?: unknown }).value === "string"
  ) {
    return (raw as { value: string }).value;
  }
  return "";
}

function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    switch (lower) {
      case "nbsp":
        return " ";
      case "amp":
        return "&";
      case "lt":
        return "<";
      case "gt":
        return ">";
      case "quot":
        return '"';
      case "apos":
        return "'";
      case "hellip":
        return "...";
      case "mdash":
        return "\u2014";
      case "ndash":
        return "\u2013";
      case "lsquo":
        return "\u2018";
      case "rsquo":
        return "\u2019";
      case "ldquo":
        return "\u201c";
      case "rdquo":
        return "\u201d";
      default:
        break;
    }

    if (lower.startsWith("#x")) {
      const codePoint = Number.parseInt(lower.slice(2), 16);
      return safeCodePointToString(codePoint) ?? match;
    }
    if (lower.startsWith("#")) {
      const codePoint = Number.parseInt(lower.slice(1), 10);
      return safeCodePointToString(codePoint) ?? match;
    }
    return match;
  });
}

function safeCodePointToString(codePoint: number): string | undefined {
  if (
    !Number.isFinite(codePoint) ||
    codePoint <= 0 ||
    codePoint > 0x10ffff
  ) {
    return undefined;
  }
  try {
    return String.fromCodePoint(codePoint);
  } catch {
    return undefined;
  }
}

function cleanIsbn(raw: string): string {
  return raw.replace(/[\s-]/g, "").toUpperCase();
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
