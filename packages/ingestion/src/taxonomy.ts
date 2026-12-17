export const CATEGORY_TAXONOMY = [
  {
    slug: "technology",
    label: "Technology",
    aliases: [
      "computer science",
      "computers",
      "computer",
      "software",
      "software engineering",
      "programming",
      "computer programming",
      "information technology",
      "internet",
      "web development",
      "artificial intelligence",
      "machine learning",
      "data science",
      "engineering",
      "electronics",
      "robotics",
      "databases",
      "database",
      "operating systems",
      "cybersecurity",
      "computer security",
      "networking",
      "computer networks",
      "automation",
    ],
  },
  {
    slug: "science",
    label: "Science",
    aliases: [
      "sciences",
      "physics",
      "chemistry",
      "biology",
      "astronomy",
      "astrophysics",
      "cosmology",
      "earth sciences",
      "geology",
      "ecology",
      "environmental science",
      "life sciences",
      "natural history",
      "neuroscience",
      "genetics",
      "evolution",
      "scientific",
      "anatomy",
      "physiology",
      "botany",
      "zoology",
      "microbiology",
      "biochemistry",
      "quantum theory",
      "relativity",
    ],
  },
  {
    slug: "mathematics",
    label: "Mathematics",
    aliases: [
      "math",
      "maths",
      "mathematical",
      "algebra",
      "calculus",
      "geometry",
      "statistics",
      "probability",
      "number theory",
      "trigonometry",
      "differential equations",
      "topology",
      "matrices",
      "linear algebra",
      "combinatorics",
      "logic, symbolic and mathematical",
      "set theory",
      "applied mathematics",
    ],
  },
  {
    slug: "fiction",
    label: "Fiction",
    aliases: [
      "novels",
      "novel",
      "general fiction",
      "science fiction",
      "sci fi",
      "speculative fiction",
      "historical fiction",
      "young adult fiction",
      "juvenile fiction",
      "comics and graphic novels",
      "graphic novels",
      "short fiction",
    ],
  },
  {
    slug: "fantasy",
    label: "Fantasy",
    aliases: [
      "fantasy",
      "fairy tales",
      "fairies",
      "folklore",
      "mythology",
      "myth",
      "myths",
      "magic",
      "epic fantasy",
      "urban fantasy",
      "paranormal fiction",
      "sword and sorcery",
      "mythical",
    ],
  },
  {
    slug: "mystery",
    label: "Mystery",
    aliases: [
      "mysteries",
      "mystery fiction",
      "detective",
      "detectives",
      "detective fiction",
      "detective and mystery stories",
      "detective stories",
      "crime",
      "crime fiction",
      "thriller",
      "thrillers",
      "suspense",
      "murder",
      "murder mystery",
      "private investigators",
      "police procedural",
      "espionage",
      "spy stories",
      "spy fiction",
      "noir fiction",
    ],
  },
  {
    slug: "history",
    label: "History",
    aliases: [
      "world history",
      "ancient history",
      "medieval history",
      "modern history",
      "american history",
      "european history",
      "british history",
      "historical",
      "civilization",
      "civilizations",
      "historiography",
      "archaeology",
      "archeology",
    ],
  },
  {
    slug: "philosophy",
    label: "Philosophy",
    aliases: [
      "philosophies",
      "ethics",
      "metaphysics",
      "epistemology",
      "political philosophy",
      "aesthetics",
      "existentialism",
      "stoicism",
      "pragmatism",
      "philosophy of mind",
      "philosophy of science",
      "ancient philosophy",
      "modern philosophy",
      "logic",
      "rationalism",
      "empiricism",
      "nihilism",
      "phenomenology",
      "utilitarianism",
    ],
  },
  {
    slug: "psychology",
    label: "Psychology",
    aliases: [
      "psychologies",
      "psychoanalysis",
      "psychotherapy",
      "psychiatry",
      "cognitive science",
      "cognitive psychology",
      "behavioral psychology",
      "behaviorism",
      "mental health",
      "human behavior",
      "social psychology",
      "developmental psychology",
      "clinical psychology",
      "emotions",
      "personality",
    ],
  },
  {
    slug: "business",
    label: "Business",
    aliases: [
      "businesses",
      "business and economics",
      "management",
      "marketing",
      "entrepreneurship",
      "leadership",
      "finance",
      "accounting",
      "sales",
      "business communication",
      "personal finance",
      "investments",
      "investment",
      "corporate",
      "commerce",
      "e-commerce",
      "small business",
      "organizational behavior",
      "project management",
    ],
  },
  {
    slug: "economics",
    label: "Economics",
    aliases: [
      "economic",
      "economy",
      "macroeconomics",
      "microeconomics",
      "political economy",
      "international economics",
      "economic history",
      "economic development",
      "economic policy",
    ],
  },
  {
    slug: "biography",
    label: "Biography",
    aliases: [
      "biographies",
      "autobiography",
      "autobiographies",
      "memoir",
      "memoirs",
      "biographical",
      "biography and autobiography",
      "autobiography and memoir",
      "life stories",
    ],
  },
  {
    slug: "self-improvement",
    label: "Self-improvement",
    aliases: [
      "self improvement",
      "self help",
      "personal development",
      "personal growth",
      "motivation",
      "motivational",
      "success",
      "habits",
      "productivity",
      "time management",
      "mindfulness",
      "happiness",
      "conduct of life",
      "life skills",
      "self actualization",
      "personal transformation",
      "self realization",
    ],
  },
  {
    slug: "literature",
    label: "Literature",
    aliases: [
      "literary",
      "literary criticism",
      "literary collections",
      "literary essays",
      "literary studies",
      "world literature",
      "english literature",
      "american literature",
      "classics",
      "classic literature",
      "essays",
      "short stories",
      "drama",
      "plays",
      "criticism",
      "comparative literature",
      "history and criticism",
      "rhetoric",
      "creative writing",
    ],
  },
  {
    slug: "poetry",
    label: "Poetry",
    aliases: [
      "poems",
      "poem",
      "poets",
      "poet",
      "verse",
      "poetic",
      "sonnets",
      "poetry collections",
      "english poetry",
      "american poetry",
    ],
  },
] as const;

export type CategorySlug = (typeof CATEGORY_TAXONOMY)[number]["slug"];

export const CATEGORY_SLUGS: CategorySlug[] = CATEGORY_TAXONOMY.map(
  (category) => category.slug
);

export const CATEGORY_LABELS = Object.fromEntries(
  CATEGORY_TAXONOMY.map((category) => [category.slug, category.label])
) as Record<CategorySlug, string>;

export interface CategoryMappingInput {
  categories?: readonly string[];
  subjects?: readonly string[];
}

const TAXONOMY_ORDER = new Map<CategorySlug, number>(
  CATEGORY_SLUGS.map((slug, index) => [slug, index])
);

export function normalizeTermKey(value: string): string {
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

const EXACT_TERM_MAP = buildExactTermMap();

const PHRASE_ENTRIES = [...EXACT_TERM_MAP.entries()]
  .map(([phrase, slugs]) => ({ phrase, slugs }))
  .sort((left, right) => {
    if (right.phrase.length !== left.phrase.length) {
      return right.phrase.length - left.phrase.length;
    }
    const leftOrder = TAXONOMY_ORDER.get(left.slugs[0]!) ?? 999;
    const rightOrder = TAXONOMY_ORDER.get(right.slugs[0]!) ?? 999;
    if (leftOrder !== rightOrder) {
      return leftOrder - rightOrder;
    }
    return left.phrase.localeCompare(right.phrase);
  });

export function mapCategoryTerm(term: string): CategorySlug[] {
  const normalized = normalizeTermKey(term);
  if (normalized === "") {
    return [];
  }

  const exact = EXACT_TERM_MAP.get(normalized);
  if (exact) {
    return exact.slice(0, 3);
  }

  const occupied: Array<{ start: number; end: number }> = [];
  const matches: Array<{ start: number; end: number; slugs: CategorySlug[] }> =
    [];

  for (const entry of PHRASE_ENTRIES) {
    let searchFrom = 0;
    while (searchFrom <= normalized.length - entry.phrase.length) {
      const start = normalized.indexOf(entry.phrase, searchFrom);
      if (start === -1) {
        break;
      }
      const end = start + entry.phrase.length;
      const hasLeftBoundary = start === 0 || normalized[start - 1] === " ";
      const hasRightBoundary =
        end === normalized.length || normalized[end] === " ";
      const overlaps = occupied.some(
        (span) => start < span.end && end > span.start
      );

      if (hasLeftBoundary && hasRightBoundary && !overlaps) {
        occupied.push({ start, end });
        matches.push({ start, end, slugs: entry.slugs });
        searchFrom = end;
      } else {
        searchFrom = start + 1;
      }
    }
  }

  matches.sort((left, right) => left.start - right.start);
  const result: CategorySlug[] = [];
  for (const match of matches) {
    for (const slug of match.slugs) {
      if (!result.includes(slug)) {
        result.push(slug);
      }
      if (result.length === 3) {
        return result;
      }
    }
  }
  return result;
}

export function mapCategories(input: CategoryMappingInput): CategorySlug[] {
  const result: CategorySlug[] = [];
  const addTerm = (term: string): boolean => {
    for (const segment of term.split(/[\/;|,]+/)) {
      for (const slug of mapCategoryTerm(segment)) {
        if (!result.includes(slug)) {
          result.push(slug);
        }
        if (result.length === 3) {
          return true;
        }
      }
    }
    return false;
  };

  for (const term of input.categories ?? []) {
    if (addTerm(term)) {
      return result;
    }
  }
  for (const term of input.subjects ?? []) {
    if (addTerm(term)) {
      return result;
    }
  }
  return result;
}

function buildExactTermMap(): Map<string, CategorySlug[]> {
  const map = new Map<string, CategorySlug[]>();
  const add = (term: string, slugs: readonly CategorySlug[]): void => {
    const key = normalizeTermKey(term);
    if (key === "") {
      return;
    }
    const existing = map.get(key) ?? [];
    for (const slug of slugs) {
      if (!existing.includes(slug)) {
        existing.push(slug);
      }
    }
    existing.sort(
      (left, right) =>
        (TAXONOMY_ORDER.get(left) ?? 999) - (TAXONOMY_ORDER.get(right) ?? 999)
    );
    map.set(key, existing);
  };

  for (const category of CATEGORY_TAXONOMY) {
    const slug = category.slug as CategorySlug;
    add(category.slug, [slug]);
    add(category.label, [slug]);
    for (const alias of category.aliases) {
      add(alias, [slug]);
    }
  }

  map.set("business and economics", ["business", "economics"]);
  map.set("biography and autobiography", ["biography"]);
  return map;
}
