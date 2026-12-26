export type Page = [width: number, height: number];
export type Mode = 'strip' | 'page' | 'double';
export type Fit = 'page' | 'width' | 'height';

export interface View {
  mode: Mode;
  fit: Fit;
  zoom: number;
  rtl: boolean;
  gap: number;
  paper: 'black' | 'grey' | 'white';
  light: number;
  cover: boolean;
  speed: number;
}

// Right to left to start with, as manga is read. Strips are not affected
export const defaultView: View = { mode: 'page', fit: 'page', zoom: 1, rtl: true, gap: 0, paper: 'black', light: 100, cover: true, speed: 90 };

/** Webtoons, manhwa and manhua are cut into long strips, far taller than a printed page. */
export function looksLikeStrip(pages: Page[]): boolean {
  const shapes = pages.map(([w, h]) => h / w).sort((a, b) => a - b);
  return shapes[Math.floor(shapes.length / 2)] > 2;
}

/** How a series was last read, fitted to what this book looks like. */
export function viewFor(pages: Page[], own?: View, series?: View): View {
  if (own) return { ...defaultView, ...own };
  const view = { ...defaultView, ...series };
  if (looksLikeStrip(pages)) view.mode = 'strip';
  else if (view.mode === 'strip') view.mode = 'page';
  return view;
}

/** Pages shown together in two page mode. The cover and wide scans stand alone. */
export function spreads(pages: Page[], coverAlone: boolean): number[][] {
  const wide = (i: number) => pages[i][0] > pages[i][1];
  const groups: number[][] = [];
  for (let i = 0; i < pages.length; i++) {
    const alone = (coverAlone && i === 0) || wide(i) || i + 1 >= pages.length || wide(i + 1);
    groups.push(alone ? [i] : [i, ++i]);
  }
  return groups;
}

export const spreadOf = (groups: number[][], page: number) => Math.max(0, groups.findIndex((g) => g.includes(page)));

/** The top of every page in a strip of this width, with the end of the last one added. */
export function offsets(pages: Page[], width: number, gap: number): number[] {
  const tops = [0];
  for (const [w, h] of pages) tops.push(tops[tops.length - 1] + Math.round((width * h) / w) + gap);
  return tops;
}

/** The page at this height of the strip. */
export function pageAt(tops: number[], y: number): number {
  let low = 0;
  let high = Math.max(0, tops.length - 2);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (tops[middle] <= y) low = middle;
    else high = middle - 1;
  }
  return low;
}
