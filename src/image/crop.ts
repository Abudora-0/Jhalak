export interface Rect { x: number; y: number; w: number; h: number }
export type Corner = 'nw' | 'ne' | 'sw' | 'se';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Largest centred rectangle of the given width to height ratio. */
export function centred(w: number, h: number, ratio: number | null): Rect {
  if (!ratio) return { x: 0, y: 0, w, h };
  const cw = Math.min(w, h * ratio);
  const ch = cw / ratio;
  return { x: (w - cw) / 2, y: (h - ch) / 2, w: cw, h: ch };
}

export function move(r: Rect, dx: number, dy: number, w: number, h: number): Rect {
  return { ...r, x: clamp(r.x + dx, 0, w - r.w), y: clamp(r.y + dy, 0, h - r.h) };
}

/** Drags one corner to a point. The opposite corner stays where it is. */
export function resize(r: Rect, corner: Corner, px: number, py: number, w: number, h: number, ratio: number | null): Rect {
  const left = corner.endsWith('w');
  const top = corner.startsWith('n');
  const ax = left ? r.x + r.w : r.x;
  const ay = top ? r.y + r.h : r.y;
  const maxW = left ? ax : w - ax;
  const maxH = top ? ay : h - ay;
  const min = Math.min(16, maxW, maxH);

  let cw = clamp(left ? ax - px : px - ax, min, maxW);
  let ch = clamp(top ? ay - py : py - ay, min, maxH);
  if (ratio) {
    cw = Math.min(Math.max(cw, ch * ratio), maxW, maxH * ratio);
    ch = cw / ratio;
  }
  return { x: left ? ax - cw : ax, y: top ? ay - ch : ay, w: cw, h: ch };
}

/** Whole pixels, always inside the image. */
export function toPixels(r: Rect, w: number, h: number): Rect {
  const x = clamp(Math.round(r.x), 0, w - 1);
  const y = clamp(Math.round(r.y), 0, h - 1);
  return { x, y, w: clamp(Math.round(r.w), 1, w - x), h: clamp(Math.round(r.h), 1, h - y) };
}
