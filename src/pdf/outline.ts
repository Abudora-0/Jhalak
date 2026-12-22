import type { PDFDocumentProxy } from 'pdfjs-dist';

/** One line of the contents. `parent` is a position in the list, or -1. */
export interface Entry { title: string; depth: number; parent: number; children: boolean; closed: boolean; dest: string | unknown[] | null; url: string | null }
/** A place in the file. `top` is in points from the bottom, as PDF counts. */
export interface Target { page: number; left: number | null; top: number | null }

interface Item { title: string; dest: string | unknown[] | null; url: string | null; count?: number; items: Item[] }

export function flatten(items: Item[], depth = 0, parent = -1, out: Entry[] = []): Entry[] {
  for (const { title, dest, url, count, items: inner } of items) {
    const at = out.length;
    // A negative count is how a file says that an entry starts closed
    out.push({ title: title.trim() || 'Untitled', depth, parent, children: inner.length > 0, closed: (count ?? 0) < 0, dest, url });
    flatten(inner, depth + 1, at, out);
  }
  return out;
}

/** Positions of the entries whose parents are all open. */
export function openEntries(entries: Entry[], closed: ReadonlySet<number>): number[] {
  const hidden = new Set<number>();
  return entries.flatMap((e, i) => {
    if (e.parent >= 0 && (hidden.has(e.parent) || closed.has(e.parent))) { hidden.add(i); return []; }
    return [i];
  });
}

/** The entry that covers `page`: the last of those that start closest before it. */
export function entryAt(starts: (number | undefined)[], page: number): number {
  let best = -1;
  starts.forEach((start, i) => {
    if (start !== undefined && start >= 0 && start <= page && (best < 0 || start >= starts[best]!)) best = i;
  });
  return best;
}

export async function findTarget(doc: PDFDocumentProxy, dest: string | unknown[] | null): Promise<Target | null> {
  const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest;
  if (!target?.length) return null;
  const [ref, kind, ...at] = target as [unknown, { name?: string } | undefined, ...unknown[]];
  const page = typeof ref === 'number' ? ref : await doc.getPageIndex(ref as Parameters<typeof doc.getPageIndex>[0]);
  const number = (v: unknown) => (typeof v === 'number' ? v : null);
  if (kind?.name === 'XYZ') return { page, left: number(at[0]), top: number(at[1]) };
  if (kind?.name === 'FitH' || kind?.name === 'FitBH') return { page, left: null, top: number(at[0]) };
  return { page, left: null, top: null };
}

export async function readOutline(doc: PDFDocumentProxy): Promise<Entry[]> {
  return flatten(((await doc.getOutline()) ?? []) as unknown as Item[]);
}
