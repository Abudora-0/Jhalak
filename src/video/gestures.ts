export type Drag = 'seek' | 'brightness' | 'volume';

/** What a drag on the picture is for, or null while it could still be a click. */
export function dragFor(dx: number, dy: number, startX: number, width: number): Drag | null {
  if (Math.hypot(dx, dy) < 12) return null;
  if (Math.abs(dx) > Math.abs(dy)) return 'seek';
  return startX < width / 2 ? 'brightness' : 'volume';
}

/** Dragging across the whole window moves two minutes, or all of a shorter video. */
export const dragSeconds = (dx: number, width: number, duration: number) => (dx / width) * Math.min(duration, 120);

/** The third of the window a tap landed in. */
export const third = (x: number, width: number) => (x < width / 3 ? 'left' : x > (width * 2) / 3 ? 'right' : 'middle');
