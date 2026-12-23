export interface Box { left: number; top: number; right: number; bottom: number }

const swap = ({ left, top, right, bottom }: Box): Box => ({ left: top, top: left, right: bottom, bottom: right });

/** Joins the many boxes of a text selection into one box per run of text on a line. */
export function mergeBoxes(boxes: Box[]): Box[] {
  // Text on a turned page runs up or down the screen, so its boxes are taller than wide
  const wide = boxes.reduce((sum, b) => sum + b.right - b.left, 0);
  const tall = boxes.reduce((sum, b) => sum + b.bottom - b.top, 0);
  return tall > wide ? mergeLines(boxes.map(swap)).map(swap) : mergeLines(boxes);
}

function mergeLines(boxes: Box[]): Box[] {
  const sorted = boxes
    // DOMRect values are getters, which a spread would leave behind
    .map(({ left, top, right, bottom }) => ({ left, top, right, bottom }))
    .filter((b) => b.right - b.left > 0.5 && b.bottom - b.top > 0.5)
    .sort((a, b) => a.top - b.top || a.left - b.left);
  const lines: Box[][] = [];
  for (const box of sorted) {
    const line = lines.find((l) => {
      const overlap = Math.min(l[0].bottom, box.bottom) - Math.max(l[0].top, box.top);
      return overlap > 0.6 * Math.min(l[0].bottom - l[0].top, box.bottom - box.top);
    });
    if (line) line.push(box);
    else lines.push([box]);
  }
  return lines.flatMap((line) => {
    line.sort((a, b) => a.left - b.left);
    const out: Box[] = [];
    for (const b of line) {
      const last = out[out.length - 1];
      // Word gaps are bridged, column gaps are not
      if (last && b.left - last.right < (b.bottom - b.top) * 0.8) {
        last.right = Math.max(last.right, b.right);
        last.top = Math.min(last.top, b.top);
        last.bottom = Math.max(last.bottom, b.bottom);
      } else out.push(b);
    }
    return out;
  });
}
