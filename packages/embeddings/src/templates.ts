import type { Work } from "@semantic-books/schemas";

export const DOCUMENT_TEMPLATE_VERSION = "doc-v1" as const;
export const QUERY_TEMPLATE_VERSION = "query-v1" as const;

export const DESCRIPTION_CHAR_CAP = 6000;

export const QUERY_INSTRUCTION =
  "Given a web search query, retrieve relevant passages that answer the query";

export type DocumentTemplateInput = Pick<
  Work,
  | "title"
  | "subtitle"
  | "authors"
  | "categories"
  | "subjects"
  | "keywords"
  | "description"
>;

export function normalizeTemplateText(
  value: string | null | undefined
): string {
  if (typeof value !== "string") {
    return "";
  }
  return value.replace(/\s+/g, " ").trim();
}

function normalizeList(values: readonly string[] | undefined): string {
  return (values ?? [])
    .map((value) => normalizeTemplateText(value))
    .filter((value) => value !== "")
    .join(", ");
}

function capCharacters(value: string, maxCharacters: number): string {
  if (value.length <= maxCharacters) {
    return value;
  }
  let capped = value.slice(0, maxCharacters);
  const lastCode = capped.charCodeAt(capped.length - 1);
  if (lastCode >= 0xd800 && lastCode <= 0xdbff) {
    capped = capped.slice(0, -1);
  }
  return capped.trimEnd();
}

export function renderDocument(input: DocumentTemplateInput): string {
  const lines: string[] = [];
  const append = (label: string, value: string): void => {
    const normalized = normalizeTemplateText(value);
    if (normalized !== "") {
      lines.push(`${label}: ${normalized}`);
    }
  };

  append("Title", input.title);
  append("Subtitle", input.subtitle ?? "");
  append("Authors", normalizeList(input.authors));
  append("Categories", normalizeList(input.categories));
  append("Subjects", normalizeList(input.subjects));
  append("Keywords", normalizeList(input.keywords));

  const description = capCharacters(
    normalizeTemplateText(input.description),
    DESCRIPTION_CHAR_CAP
  );
  if (description !== "") {
    lines.push(`Description: ${description}`);
  }

  return lines.join("\n");
}

export function renderQuery(query: string): string {
  const normalized = normalizeTemplateText(query);
  if (normalized === "") {
    throw new Error("Query text must not be empty");
  }
  return `Instruct: ${QUERY_INSTRUCTION}\nQuery: ${normalized}`;
}

export const DOCUMENT_TEMPLATE = {
  version: DOCUMENT_TEMPLATE_VERSION,
  descriptionCharCap: DESCRIPTION_CHAR_CAP,
  fields: [
    "title",
    "subtitle",
    "authors",
    "categories",
    "subjects",
    "keywords",
    "description",
  ] as const,
  render: renderDocument,
} as const;

export const QUERY_TEMPLATE = {
  version: QUERY_TEMPLATE_VERSION,
  instruction: QUERY_INSTRUCTION,
  render: renderQuery,
} as const;
