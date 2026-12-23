/** Reads "3-5, 8" as page positions, in the order they were typed. Null when it makes no sense. */
export function parsePages(text: string, count: number): number[] | null {
  const found = new Set<number>();
  for (const part of text.replace(/\s*-\s*/g, '-').split(/[,;\s]+/).filter(Boolean)) {
    const [, from, to = from] = part.match(/^(\d+)(?:-(\d+))?$/) ?? [];
    if (!from) return null;
    const [a, b] = [Number(from), Number(to)];
    if (Math.min(a, b) < 1 || Math.max(a, b) > count) return null;
    for (let n = a; a <= b ? n <= b : n >= b; n += a <= b ? 1 : -1) found.add(n - 1);
  }
  return found.size ? [...found] : null;
}
