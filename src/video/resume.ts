import { resumeAt } from './format.ts';

const KEY = 'resume';
const KEEP = 200;
type Entry = [path: string, time: number];

function read(): Entry[] {
  try { return JSON.parse(localStorage.getItem(KEY) ?? '[]'); } catch { return []; }
}
export const recall = (path: string) => read().find(([p]) => p === path)?.[1] ?? 0;
export function remember(path: string, time: number, duration: number) {
  const list = read().filter(([p]) => p !== path);
  const at = resumeAt(time, duration);
  if (at !== null) list.unshift([path, Math.round(at * 10) / 10]);
  localStorage.setItem(KEY, JSON.stringify(list.slice(0, KEEP)));
}
