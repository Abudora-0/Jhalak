import { convertFileSrc, invoke } from '@tauri-apps/api/core';
import { open } from '@tauri-apps/plugin-dialog';

export type Kind = 'video' | 'image' | 'pdf';
export interface OpenFile { path: string; name: string; kind: Kind }
export interface Folder { paths: string[]; index: number }

export const extensions: Record<Kind, string[]> = {
  video: ['mkv', 'mp4', 'webm', 'avi', 'mov', 'm4v', 'wmv', 'flv', 'mpg', 'mpeg', 'ts', 'mts', 'm2ts', '3gp', 'ogv'],
  image: ['jpg', 'jpeg', 'jfif', 'png', 'gif', 'webp', 'avif', 'bmp', 'ico', 'svg', 'tif', 'tiff', 'heic', 'heif'],
  pdf: ['pdf'],
};

export const nameOf = (path: string) => path.slice(path.lastIndexOf('\\') + 1);
export const folderOf = (path: string) => path.slice(0, path.lastIndexOf('\\'));
export const extOf = (path: string) => nameOf(path).split('.').pop()!.toLowerCase();
export const stemOf = (path: string) => nameOf(path).replace(/\.[^.]*$/, '');

export const currentFile = () => invoke<OpenFile | null>('current_file');
/** Files of the same kind in the same folder, in Explorer order. */
export const siblings = (path: string) => invoke<Folder>('siblings', { path });
/** Opens each file in its own window. Returns the ones Jhalak cannot show. */
export const openFiles = (paths: string[]) => invoke<string[]>('open_files', { paths });
/** Tells the app which file this window shows after moving to another one. */
export const nowShowing = (path: string) => invoke<void>('now_showing', { path });
/** Shows this window's file in Explorer. */
export const showInFolder = () => invoke<void>('show_in_folder');
export const fileExists = (path: string) => invoke<boolean>('file_exists', { path });
/** False when the file was gone already. */
export const deleteFile = (path: string) => invoke<boolean>('delete_file', { path });

export const fileUrl = (path: string) => convertFileSrc(path);
/** Like `fileUrl`, for images. The page cannot read these types, so Windows does. */
export const pictureUrl = (path: string) => (['tif', 'tiff', 'heic', 'heif'].includes(extOf(path)) ? convertFileSrc(path, 'picture') : fileUrl(path));
export const thumbUrl = (path: string) => convertFileSrc(path, 'thumb');

export async function pickFiles(): Promise<string[]> {
  const all = Object.values(extensions).flat();
  const picked = await open({
    multiple: true,
    filters: [{ name: 'Video, images and PDF', extensions: all }],
  });
  return picked ?? [];
}

export function readableSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = bytes / 1024;
  let i = 0;
  while (v >= 1000 && i < units.length - 1) { v /= 1024; i++; }
  return `${v < 10 ? v.toFixed(1) : Math.round(v)} ${units[i]}`;
}
