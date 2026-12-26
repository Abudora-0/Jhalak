import type { Kind } from './file';
import { recent } from './recent';

export interface Entry { kind: Kind; opened: number; at?: number; of?: number }

const store = recent<Entry>('library');

export const remembering = () => localStorage.getItem('forget') !== 'yes';
export function setRemembering(on: boolean) {
  if (on) localStorage.removeItem('forget');
  else {
    localStorage.setItem('forget', 'yes');
    store.clear();
  }
}

export function opened(path: string, kind: Kind) {
  if (remembering()) store.set(path, { ...store.get(path), kind, opened: Date.now() });
}

/** How far into the file the reader got: seconds of a video, or a page. */
export function reached(path: string, at: number, of: number) {
  const entry = store.get(path);
  if (entry) store.set(path, { ...entry, at, of });
}

export const forget = (path: string) => store.set(path, null);
export const forgetAll = () => store.clear();
export const entries = () => store.all().sort(([, a], [, b]) => b.opened - a.opened);
