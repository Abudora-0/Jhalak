// The Android side (MainActivity.kt)

export type Kind = 'pdf' | 'word' | 'doc' | 'sheet' | 'slides' | 'ppt' | 'markdown' | 'text' | 'image' | 'video' | 'other';
/** An open file. `path` is null when another app handed it over without one. */
export interface Doc { id: string; name: string; kind: Kind; size: number; path: string | null }
export interface Entry { name: string; path: string; dir: boolean; size: number; modified: number; kind: Kind | 'folder' }
export interface Root { name: string; path: string }
export interface Recent { key: string; name: string; kind: Kind }
export interface Boot { access: boolean; doc?: Doc; error?: string }
export interface Saved { saved?: boolean; pending?: boolean; doc?: Doc; error?: string }

interface Native {
  boot(): string;
  hasAccess(): boolean;
  requestAccess(): void;
  roots(): string;
  list(path: string): string;
  recents(): string;
  clearRecents(): void;
  openPath(path: string): string;
  openRecent(key: string): string;
  pick(): void;
  siblings(id: string): string;
  save(id: string, text: string, overwrite: boolean): string;
  setBars(light: boolean): void;
  close(): void;
}

const native = (window as unknown as { Native: Native }).Native;
type Opened = Doc | { error: string } | null;

export const boot = () => JSON.parse(native.boot()) as Boot;
export const hasAccess = () => native.hasAccess();
export const requestAccess = () => native.requestAccess();
export const roots = () => JSON.parse(native.roots()) as Root[];
export const list = (path: string) => JSON.parse(native.list(path)) as Entry[] | null;
export const recents = () => JSON.parse(native.recents()) as Recent[];
export const clearRecents = () => native.clearRecents();
export const openPath = (path: string) => JSON.parse(native.openPath(path)) as Opened;
export const openRecent = (key: string) => JSON.parse(native.openRecent(key)) as Opened;
export const pick = () => native.pick();
export const siblings = (id: string) => JSON.parse(native.siblings(id)) as { docs: Doc[]; index: number };
export const save = (id: string, text: string, overwrite: boolean) => JSON.parse(native.save(id, text, overwrite)) as Saved;
export const setBars = (light: boolean) => native.setBars(light);
export const close = () => native.close();

export const docUrl = (doc: Doc) => `/doc/${doc.id}`;

export async function bytesOf(doc: Doc): Promise<ArrayBuffer> {
  const response = await fetch(docUrl(doc));
  if (!response.ok) throw new Error('The file cannot be read.');
  return response.arrayBuffer();
}
