import { recent } from '../lib/recent.ts';
import { resumeAt } from './format.ts';

const times = recent<number>('resume');

export const recall = (path: string) => times.get(path) ?? 0;
export function remember(path: string, time: number, duration: number) {
  const at = resumeAt(time, duration);
  times.set(path, at === null ? null : Math.round(at * 10) / 10);
}
