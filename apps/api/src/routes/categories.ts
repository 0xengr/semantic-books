import { Hono } from "hono";
import {
  CategoriesResponseSchema,
  type Category,
} from "@semantic-books/schemas";
import { handleRouteError } from "../errors";
import type { ApiContextResolver } from "./books";

export const CATEGORY_TAXONOMY = [
  { slug: "technology", label: "Technology" },
  { slug: "science", label: "Science" },
  { slug: "mathematics", label: "Mathematics" },
  { slug: "fiction", label: "Fiction" },
  { slug: "fantasy", label: "Fantasy" },
  { slug: "mystery", label: "Mystery" },
  { slug: "history", label: "History" },
  { slug: "philosophy", label: "Philosophy" },
  { slug: "psychology", label: "Psychology" },
  { slug: "business", label: "Business" },
  { slug: "economics", label: "Economics" },
  { slug: "biography", label: "Biography" },
  { slug: "self-improvement", label: "Self-improvement" },
  { slug: "literature", label: "Literature" },
  { slug: "poetry", label: "Poetry" },
] as const;

export function createCategoriesRoutes(
  resolveContext: ApiContextResolver
): Hono {
  const routes = new Hono();

  routes.get("/", async (c) => {
    try {
      const context = await resolveContext();
      const rows = await context.repository.query();
      const counts = new Map<string, number>();

      for (const row of rows) {
        const slugs = new Set(
          row.categories
            .map((category) => category.trim().toLowerCase())
            .filter((category) => category !== "")
        );
        for (const slug of slugs) {
          counts.set(slug, (counts.get(slug) ?? 0) + 1);
        }
      }

      const knownSlugs = new Set<string>(
        CATEGORY_TAXONOMY.map((category) => category.slug)
      );
      const categories: Category[] = CATEGORY_TAXONOMY.map((category) => ({
        slug: category.slug,
        label: category.label,
        count: counts.get(category.slug) ?? 0,
      }));

      const extraSlugs = [...counts.keys()]
        .filter((slug) => !knownSlugs.has(slug))
        .sort((left, right) => left.localeCompare(right));
      for (const slug of extraSlugs) {
        categories.push({
          slug,
          label: formatCategoryLabel(slug),
          count: counts.get(slug) ?? 0,
        });
      }

      return c.json(CategoriesResponseSchema.parse({ categories }));
    } catch (error) {
      return handleRouteError(c, error);
    }
  });

  return routes;
}

function formatCategoryLabel(slug: string): string {
  return slug
    .split(/[-_\s]+/)
    .filter((part) => part !== "")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}
