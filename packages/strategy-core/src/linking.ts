export interface LinkCandidate {
  id: string;
  title: string;
  rules?: string;
  endDate: string;
  family?: string;
}

export interface LinkScore {
  a: string;
  b: string;
  score: number;
  reasons: string[];
}

const tokenize = (text: string): string[] =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 2);

const vectorize = (tokens: string[]): Map<string, number> => {
  const counts = new Map<string, number>();
  for (const token of tokens) {
    counts.set(token, (counts.get(token) ?? 0) + 1);
  }
  return counts;
};

const cosine = (a: Map<string, number>, b: Map<string, number>): number => {
  const allKeys = new Set([...a.keys(), ...b.keys()]);
  let dot = 0;
  let magA = 0;
  let magB = 0;

  for (const key of allKeys) {
    const av = a.get(key) ?? 0;
    const bv = b.get(key) ?? 0;
    dot += av * bv;
    magA += av ** 2;
    magB += bv ** 2;
  }

  if (magA === 0 || magB === 0) {
    return 0;
  }
  return dot / (Math.sqrt(magA) * Math.sqrt(magB));
};

const dateDistanceDays = (a: string, b: string): number => {
  const ms = Math.abs(new Date(a).getTime() - new Date(b).getTime());
  return ms / (1000 * 60 * 60 * 24);
};

export function scoreLinkedCandidates(candidates: LinkCandidate[]): LinkScore[] {
  const links: LinkScore[] = [];

  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const a = candidates[i];
      const b = candidates[j];
      const reasons: string[] = [];
      let score = 0;

      const tokensA = tokenize(`${a.title} ${a.rules ?? ""}`);
      const tokensB = tokenize(`${b.title} ${b.rules ?? ""}`);
      const similarity = cosine(vectorize(tokensA), vectorize(tokensB));
      score += similarity * 0.6;
      if (similarity > 0.35) {
        reasons.push("text_similarity");
      }

      if (a.family && b.family && a.family === b.family) {
        score += 0.3;
        reasons.push("same_family");
      }

      const days = dateDistanceDays(a.endDate, b.endDate);
      if (days <= 14) {
        score += 0.1;
        reasons.push("close_end_date");
      }

      links.push({ a: a.id, b: b.id, score, reasons });
    }
  }

  return links.sort((lhs, rhs) => rhs.score - lhs.score);
}
