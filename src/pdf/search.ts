export interface Piece { item: number; from: number; to: number }
/** Text of one page with a way back from a position to the text item it came from. */
export interface PageText { text: string; starts: number[]; lengths: number[] }

export function indexPage(items: { str: string; hasEOL?: boolean }[]): PageText {
  let text = '';
  const starts: number[] = [];
  const lengths: number[] = [];
  for (const { str, hasEOL } of items) {
    starts.push(text.length);
    lengths.push(str.length);
    text += str;
    if (hasEOL && !/\s$/.test(text)) text += ' ';
  }
  return { text, starts, lengths };
}

/** Every match as the pieces of text items it covers. */
export function findIn(page: PageText, query: string): Piece[][] {
  const words = query.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const pattern = new RegExp(words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('\\s+'), 'giu');
  const found: Piece[][] = [];
  for (const m of page.text.matchAll(pattern)) {
    const end = m.index + m[0].length;
    const pieces: Piece[] = [];
    for (let i = 0; i < page.starts.length; i++) {
      const from = Math.max(m.index, page.starts[i]);
      const to = Math.min(end, page.starts[i] + page.lengths[i]);
      if (to > from) pieces.push({ item: i, from: from - page.starts[i], to: to - page.starts[i] });
    }
    if (pieces.length) found.push(pieces);
  }
  return found;
}
