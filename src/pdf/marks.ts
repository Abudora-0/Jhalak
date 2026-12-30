/**
 * Everything the user adds to a page, in PDF page space: points, y going up, before any page rotation.
 * Zooming and rotating the view therefore never touches the marks.
 */
export type Mark = Highlight | Text | Ink | Sign;

export interface Highlight { id: string; type: 'highlight'; quads: number[][]; color: string }
export interface Ink { id: string; type: 'ink'; paths: number[][]; width: number; color: string }

/** A box placed on the page. (x, y) is its top left corner as the user sees it. */
interface Placed { id: string; x: number; y: number; angle: number }
export interface Text extends Placed {
  type: 'text';
  text: string;
  size: number;
  color: string;
  /** Hides the printed words this text stands in for. The corners stay put when the text is moved. */
  cover?: { quad: number[]; color: string };
}
export interface Sign extends Placed {
  type: 'sign';
  w: number;
  h: number;
  color: string;
  /** Pen strokes with both axes from 0 to 1, or a picture. */
  paths?: number[][];
  image?: string;
}

/** One page of the document being built. `source` says which opened file it comes from. */
export interface PageRef { id: string; source: number; index: number; turn: number; marks: Mark[] }

export const LINE = 1.25;
export const ASCENT = 0.95;
export const STROKE = 0.012; // signature pen width, as a share of its box width

/** Maps a point in a placed box (u right, v down) to page space. */
export function place(m: Placed, u: number, v: number): [number, number] {
  const a = (m.angle * Math.PI) / 180;
  const [cos, sin] = [Math.cos(a), Math.sin(a)];
  return [m.x + u * cos + v * sin, m.y + u * sin - v * cos];
}

export const textLines = (m: Text) => m.text.split('\n');

/** [left, bottom, right, top] of a mark. Text needs its widest line measured by the caller. */
export function bounds(m: Mark, textWidth = 0): [number, number, number, number] {
  let points: number[];
  let pad = 0;
  if (m.type === 'highlight') points = m.quads.flat();
  else if (m.type === 'ink') { points = m.paths.flat(); pad = m.width; }
  else {
    const [w, h] = m.type === 'text' ? [textWidth, textLines(m).length * m.size * LINE] : [m.w, m.h];
    points = [place(m, 0, 0), place(m, w, 0), place(m, 0, h), place(m, w, h)].flat();
    if (m.type === 'text' && m.cover) points.push(...m.cover.quad);
    pad = m.type === 'sign' ? m.w * STROKE : 0;
  }
  let [l, b, r, t] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < points.length; i += 2) {
    l = Math.min(l, points[i]); r = Math.max(r, points[i]);
    b = Math.min(b, points[i + 1]); t = Math.max(t, points[i + 1]);
  }
  return [l - pad, b - pad, r + pad, t + pad];
}

export function moved<M extends Mark>(m: M, dx: number, dy: number): M {
  const shift = (list: number[]) => list.map((v, i) => v + (i % 2 ? dy : dx));
  if (m.type === 'highlight') return { ...m, quads: m.quads.map(shift) };
  if (m.type === 'ink') return { ...m, paths: m.paths.map(shift) };
  return { ...m, x: m.x + dx, y: m.y + dy };
}

/** Takes the page with `id` and puts it before position `to` of the current list. */
export function reorder<T extends { id: string }>(list: T[], id: string, to: number): T[] {
  const from = list.findIndex((p) => p.id === id);
  if (from < 0) return list;
  const rest = list.filter((p) => p.id !== id);
  rest.splice(to > from ? to - 1 : to, 0, list[from]);
  return rest;
}
