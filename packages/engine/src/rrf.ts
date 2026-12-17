export const RRF_K = 60;

export interface RrfCandidate {
  id: string;
}

export interface FusedRrfEntry<
  TSemantic extends RrfCandidate,
  TLexical extends RrfCandidate = TSemantic,
> {
  id: string;
  semantic: TSemantic | null;
  lexical: TLexical | null;
  semanticRank: number | null;
  lexicalRank: number | null;
  score: number;
}

export interface ReciprocalRankFusionOptions {
  k?: number;
}

export function reciprocalRankFusion<
  TSemantic extends RrfCandidate,
  TLexical extends RrfCandidate = TSemantic,
>(
  semantic: readonly TSemantic[],
  lexical: readonly TLexical[],
  options: ReciprocalRankFusionOptions = {}
): FusedRrfEntry<TSemantic, TLexical>[] {
  const k = options.k ?? RRF_K;
  if (!Number.isFinite(k) || k <= 0) {
    throw new Error("RRF k must be a positive finite number");
  }

  const entries = new Map<string, FusedRrfEntry<TSemantic, TLexical>>();

  const ensureEntry = (id: string): FusedRrfEntry<TSemantic, TLexical> => {
    const existing = entries.get(id);
    if (existing !== undefined) {
      return existing;
    }
    const entry: FusedRrfEntry<TSemantic, TLexical> = {
      id,
      semantic: null,
      lexical: null,
      semanticRank: null,
      lexicalRank: null,
      score: 0,
    };
    entries.set(id, entry);
    return entry;
  };

  semantic.forEach((item, index) => {
    const entry = ensureEntry(item.id);
    if (entry.semanticRank !== null) {
      return;
    }
    const rank = index + 1;
    entry.semantic = item;
    entry.semanticRank = rank;
    entry.score += 1 / (k + rank);
  });

  lexical.forEach((item, index) => {
    const entry = ensureEntry(item.id);
    if (entry.lexicalRank !== null) {
      return;
    }
    const rank = index + 1;
    entry.lexical = item;
    entry.lexicalRank = rank;
    entry.score += 1 / (k + rank);
  });

  return [...entries.values()].sort(
    (left, right) => right.score - left.score || left.id.localeCompare(right.id)
  );
}
