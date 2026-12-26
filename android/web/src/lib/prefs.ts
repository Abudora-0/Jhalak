// What the user chose, kept on the phone

export type Sort = 'newest' | 'name' | 'size';
export const sortOrder = () => (localStorage.getItem('sort') ?? 'newest') as Sort;
export const setSortOrder = (sort: Sort) => localStorage.setItem('sort', sort);

export const asGrid = () => localStorage.getItem('view') !== 'list';
export const setGrid = (on: boolean) => localStorage.setItem('view', on ? 'grid' : 'list');

export interface Pin { name: string; path: string }
export const pins = () => JSON.parse(localStorage.getItem('pins') ?? '[]') as Pin[];

/** Pins or unpins a folder. True when it is pinned now. */
export function togglePin(path: string): boolean {
  const kept = pins();
  const next = kept.filter((p) => p.path !== path);
  const added = next.length === kept.length;
  if (added) next.push({ path, name: path.slice(path.lastIndexOf('/') + 1) });
  localStorage.setItem('pins', JSON.stringify(next));
  return added;
}
